import contextlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

source = Path(__file__).resolve().parents[1] / 'src-tauri/src/audio_generation_session.py'
spec = importlib.util.spec_from_file_location('audio_generation_session', source)
session = importlib.util.module_from_spec(spec)
spec.loader.exec_module(session)


class PersistentWorkerContract(unittest.TestCase):
    def run_session(self, requests, fail_first=False):
        loaded, used = [], []
        class Model:
            @staticmethod
            def from_pretrained(*args, **kwargs):
                value = object()
                loaded.append(value)
                return value
        def generate(root, variant, request, output):
            used.append(Model.from_pretrained(str(root / 'models')))
            if fail_first and len(used) == 1:
                raise ValueError('test failure')
            print(json.dumps({'files': [{'file': 'take-1.wav', 'seed': request['seed']}]}))
        fake = types.ModuleType('qwen_tts')
        fake.Qwen3TTSModel = Model
        output = io.StringIO()
        lines = '\n'.join(json.dumps(r) for r in requests) + '\n'
        with patch.dict(sys.modules, {'qwen_tts': fake}), patch.object(session.runpy, 'run_path', return_value={'generate': generate}), patch.object(sys, 'stdin', io.StringIO(lines)), contextlib.redirect_stdout(output):
            session.serve(Path('/verified/runtime'), 'qwen_clone_06')
        replies = [json.loads(line[len(session.MARKER):]) for line in output.getvalue().splitlines() if line.startswith(session.MARKER)]
        return loaded, used, replies

    def test_retains_loaded_model_and_correlates_multiple_requests(self):
        messages = [{'id': str(n), 'request': {'seed': n}, 'output': f'/tmp/result-{n}'} for n in range(2)]
        loaded, used, replies = self.run_session(messages)
        self.assertEqual(len(loaded), 1)
        self.assertIs(used[0], used[1])
        self.assertEqual(replies, [{'id': '0', 'ok': True}, {'id': '1', 'ok': True}])

    def test_full_sample_budget_does_not_leak_into_later_generation(self):
        budgets = []
        class Model:
            @classmethod
            def from_pretrained(cls, *args, **kwargs):
                return cls()
            def generate_custom_voice(self, **kwargs):
                budgets.append(kwargs["max_new_tokens"])
        def generate(root, variant, request, output):
            Model.from_pretrained().generate_custom_voice(max_new_tokens=256)
        fake = types.ModuleType("qwen_tts")
        fake.Qwen3TTSModel = Model
        messages = [{"id": "sample", "request": {"maxNewTokens": 1024}, "output": "/tmp/sample"},
                    {"id": "normal", "request": {}, "output": "/tmp/normal"}]
        lines = "\n".join(json.dumps(message) for message in messages) + "\n"
        with patch.dict(sys.modules, {"qwen_tts": fake}), patch.object(session.runpy, "run_path", return_value={"generate": generate}), patch.object(sys, "stdin", io.StringIO(lines)), contextlib.redirect_stdout(io.StringIO()):
            session.serve(Path("/verified/runtime"), "qwen_06")
        self.assertEqual(budgets, [1024, 256])

    def test_reports_correlated_inference_failure(self):
        _, _, replies = self.run_session([{'id': 'failure', 'request': {'seed': 42}, 'output': '/tmp/result'}], fail_first=True)
        self.assertEqual(replies, [{'id': 'failure', 'ok': False, 'error': 'ValueError: test failure'}])


if __name__ == '__main__':
    unittest.main()
