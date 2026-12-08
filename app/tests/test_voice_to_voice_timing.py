import importlib.util
from pathlib import Path
import sys
import unittest

path = Path(__file__).resolve().parents[1] / 'src-tauri' / 'src' / 'voice_to_voice_timing.py'
spec = importlib.util.spec_from_file_location('voice_to_voice_timing', path)
timing = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = timing
spec.loader.exec_module(timing)


class VoiceToVoiceTimingTests(unittest.TestCase):
    def test_splits_on_pause_and_keeps_real_timing(self):
        words = [{'start': 0.0, 'end': .4, 'word': ' Hello'}, {'start': .4, 'end': .8, 'word': ' there,'}, {'start': 1.3, 'end': 1.8, 'word': ' friend.'}]
        got = timing.phrases_from_words(words, 2.0)
        self.assertEqual([(x.start, x.end, x.text) for x in got], [(0., .8, 'Hello there,'), (1.3, 1.8, 'friend.')])

    def test_chooses_nearest_take_and_flags_extreme_changes(self):
        result = timing.choose_fit([2.0, 1.05, 1.4], 1.0)
        self.assertEqual(result['index'], 1)
        self.assertTrue(result['fits'])
        self.assertFalse(timing.choose_fit([2.0], 1.0)['fits'])

    def test_rejects_invalid_timestamps(self):
        with self.assertRaises(ValueError):
            timing.phrases_from_words([{'start': 1.0, 'end': .5, 'word': 'bad'}], 2.0)
        with self.assertRaises(ValueError):
            timing.phrases_from_words([{'start': 0, 'end': float('nan'), 'word': 'bad'}], 2.0)


if __name__ == '__main__':
    unittest.main()
