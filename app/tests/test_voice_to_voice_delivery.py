"""Conservative SenseVoice guidance for instruction-capable Qwen voices."""
import importlib.util
import pathlib
import sys
import unittest

WORKER = pathlib.Path(__file__).resolve().parents[1] / 'src-tauri' / 'src'
sys.path.insert(0, str(WORKER))
spec = importlib.util.spec_from_file_location('voice_to_voice_runner', WORKER / 'voice_to_voice_runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class DeliveryGuidanceTests(unittest.TestCase):
    def test_delivery_matches_edited_phrase_by_time(self):
        phrase = runner.phrases_from_words([{'word':'hello', 'start':2.1, 'end':2.9}], 4)[0]
        observations = [{'start':0, 'end':1, 'emotion':'SAD'}, {'start':2, 'end':3, 'emotion':'HAPPY'}]
        self.assertEqual(runner.observation_for_phrase(phrase, observations)['emotion'], 'HAPPY')
        self.assertEqual(runner.observation_for_phrase(phrase, observations[:1]), {})

    def test_unknown_emotion_does_not_invent_a_label(self):
        self.assertEqual(runner.delivery_instruction({'emotion': None}, [], ''), '')

    def test_supported_emotion_and_user_instruction(self):
        self.assertEqual(runner.delivery_instruction({'emotion': 'HAPPY'}, [], '  Speak clearly.  '), 'Speak in a happy tone. Speak clearly.')

    def test_relative_energy_only_when_comparable(self):
        analysis = [{'rms': 1.0}, {'rms': 1.0}, {'rms': 0.3}]
        self.assertEqual(runner.delivery_instruction(analysis[-1], analysis, ''), 'Speak softly.')
        self.assertEqual(runner.delivery_instruction({'rms': 0.3}, [{'rms': 0.3}], ''), '')


if __name__ == '__main__':
    unittest.main()
