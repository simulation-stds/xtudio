import importlib.util, unittest, math
from pathlib import Path

worker = (
    Path(__file__).resolve().parents[1] / "src-tauri/src/audio_generation_runner.py"
)
spec = importlib.util.spec_from_file_location("audio_generation_worker", worker)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class WorkerContract(unittest.TestCase):
    def test_valid_tested_defaults(self):
        self.assertEqual(
            module.validate(
                {"prompt": "Hello world.", "language": "English", "speaker": "Ryan"},
                "qwen_06",
            ),
            "preset",
        )
        self.assertEqual(
            module.validate(
                {"prompt": "Rain on a window", "duration": 5, "variations": 1},
                "stable_audio",
            ),
            "effects",
        )

    def test_rejects_bad_effects_duration_and_seed(self):
        for duration in [float("nan"), float("inf"), 0, 12]:
            with self.assertRaises(ValueError):
                module.validate(
                    {"prompt": "Rain", "duration": duration}, "stable_audio"
                )
        for seed in [-1, 2**32, 1.5]:
            with self.assertRaises(ValueError):
                module.validate({"prompt": "Rain", "seed": seed}, "stable_audio")

    def test_required_matching_voice_capabilities(self):
        with self.assertRaises(ValueError):
            module.validate({"prompt": "Hello", "instruction": "Whisper"}, "qwen_06")
        with self.assertRaises(ValueError):
            module.validate({"prompt": "Hello"}, "qwen_clone_06")
        with self.assertRaises(ValueError):
            module.validate({"prompt": "Hello"}, "qwen_design")

    def test_speech_chunks_preserve_text_and_bound_memory(self):
        for text in ["Hello world. " * 90, "你好世界。" * 70, "abcdefghij" * 50]:
            chunks = module.speech_chunks(text.strip())
            self.assertTrue(all(0 < len(chunk) <= 80 for chunk in chunks))
            self.assertEqual("".join("".join(chunks).split()), "".join(text.split()))


if __name__ == "__main__":
    unittest.main()
