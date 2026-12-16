import importlib.util
from pathlib import Path
import shutil
import unittest
from unittest.mock import Mock

try:
    import numpy as np
    import scipy.optimize
except ImportError:
    np = None

path = Path(__file__).resolve().parents[1] / "src-tauri" / "src" / "dub_audio_runner.py"
spec = importlib.util.spec_from_file_location("dub_audio_runner", path)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
ffmpeg = shutil.which("ffmpeg")


class VoiceDeviceTests(unittest.TestCase):
    def test_device_fallback(self):
        torch = Mock()
        loader = Mock()
        torch.cuda.is_available.return_value = True
        worker.load_voice_model(loader, "model", torch)
        self.assertEqual(loader.call_args.kwargs["device_map"], "cuda:0")
        torch.cuda.init.side_effect = RuntimeError("No CUDA GPUs are available")
        worker.load_voice_model(loader, "model", torch)
        self.assertEqual(loader.call_args.kwargs["device_map"], "cpu")
        self.assertEqual(loader.call_args.kwargs["dtype"], torch.float32)
        torch.cuda.is_available.return_value = False
        worker.load_voice_model(loader, "model", torch)
        self.assertEqual(loader.call_args.kwargs["device_map"], "cpu")

    def test_model_errors_are_not_retried(self):
        loader = Mock(side_effect=RuntimeError("Invalid checkpoint"))
        with self.assertRaisesRegex(RuntimeError, "Invalid checkpoint"):
            worker.load_voice_model(loader, "model", Mock())
        loader.assert_called_once()


@unittest.skipUnless(np is not None and ffmpeg, "requires NumPy, SciPy and FFmpeg")
class DubAudioTimingTests(unittest.TestCase):
    def tone(self, seconds):
        time = np.arange(round(seconds * worker.RATE)) / worker.RATE
        return (0.25 * np.sin(2 * np.pi * 220 * time)).astype(np.float32)

    def test_long_takes_keep_speaker_gap_and_extend_export(self):
        cues = [
            {"start": 0.1, "end": 0.65, "speaker": "one"},
            {"start": 1.05, "end": 1.55, "speaker": "two"},
        ]
        placements, frames = worker.plan_natural_clips(cues, [self.tone(1.7), self.tone(.55)], 1.65, ffmpeg)
        (start, first, speed), (next_start, second, short_speed) = placements
        self.assertEqual(next_start - start - len(first), round(.4 * worker.RATE))
        self.assertEqual(short_speed, 1)
        self.assertGreater(len(first), 1.5 * worker.RATE)
        self.assertLessEqual(speed, 1.06)
        self.assertGreater(frames, 1.65 * worker.RATE)
        self.assertGreaterEqual(frames - next_start - len(second), round(.1 * worker.RATE))

    def test_natural_take_that_fits_does_not_change_tempo(self):
        cue = {"start": .15, "end": 1.95, "speaker": "one"}
        [(start, samples, speed)], frames = worker.plan_natural_clips([cue], [self.tone(1.5)], 2, ffmpeg)
        self.assertEqual(start, round(.15 * worker.RATE))
        self.assertEqual(len(samples), round(1.5 * worker.RATE))
        self.assertLessEqual(frames, 2 * worker.RATE)
        self.assertEqual(speed, 1)


@unittest.skipUnless(np is not None, "requires NumPy and SciPy")
class HybridTimingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location("dub_hybrid_timing", path.with_name("dub_hybrid_timing.py"))
        cls.timing = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.timing)

    def test_schedule_places_complete_takes_and_preserves_a_handoff(self):
        cues = [
            {"start": .1, "end": 1.4, "speaker": "one"},
            {"start": 1.75, "end": 2.45, "speaker": "two"},
        ]
        starts = self.timing.schedule(cues, [1.65, 1], 3.2)
        self.assertAlmostEqual(starts[0], .1, places=4)
        self.assertGreaterEqual(starts[1] - (starts[0]+1.65), .35-1/worker.RATE)
        self.assertLessEqual(starts[1]+1, 3.2+1/worker.RATE)

    def test_pacing_allocates_same_speaker_space_without_moving_handoffs(self):
        cues = [
            {"start": 0, "end": 2, "speaker": "one", "translation": "Uno dos tres cuatro cinco seis siete ocho."},
            {"start": 2.7, "end": 3.2, "speaker": "one", "translation": "Claro."},
            {"start": 3.55, "end": 4.1, "speaker": "two", "translation": "Exacto."},
        ]
        starts = [0,2.7,3.55]
        lengths = [2,.5,.5]
        _,gains = self.timing.pacing_budget(cues, starts, lengths, 4.2)
        self.assertGreater(gains[0], .2)
        updated,_ = self.timing.pacing_budget(cues, starts, lengths, 4.2, {0:gains[0]})
        self.assertEqual(updated[2],starts[2])
        self.assertGreaterEqual(updated[1]-(lengths[0]+gains[0]), .25-1/worker.RATE)

    def test_pacing_cannot_move_a_line_earlier_than_the_sync_limit(self):
        cues = [
            {"start": 0, "end": 1.5, "speaker": "one", "translation": "Bien."},
            {"start": 4.2, "end": 5.2, "speaker": "one", "translation": "Uno dos tres cuatro cinco seis siete ocho."},
            {"start": 6.05, "end": 6.45, "speaker": "one", "translation": "Sí."},
        ]
        starts = [0,3.0,4.52]
        lengths = [2.4,1.35,.8]
        _,gains = self.timing.pacing_budget(cues, starts, lengths, 7)
        self.assertEqual(gains[1],0)

    def test_sync_retry_targets_only_earlier_speakers_short_replies(self):
        cues = [
            {"start": 0, "end": 1.2, "speaker": "one", "translation": "Estoy de acuerdo contigo."},
            {"start": 1.35, "end": 2.6, "speaker": "one", "translation": "Bien, ahora lo entiendo."},
            {"start": 2.8, "end": 4.1, "speaker": "two", "translation": "Puede ser una buena idea."},
        ]
        starts, lengths = [0,1.9,3.85],[1.75,1.75,1.7]
        late, targets = self.timing.sync_candidates(cues, starts, lengths, {0,1,2})
        self.assertEqual(late,2)
        self.assertEqual(set(targets),{0,1})
        improved = self.timing.accept_sync(cues,starts,lengths,[1.45,1.5,1.7],6,late,targets)
        self.assertIsNotNone(improved)
        self.assertLess(improved[late], starts[late]-.1)
        self.assertGreaterEqual(improved[2]-(improved[1]+1.5), .2-1/worker.RATE)


if __name__ == "__main__":
    unittest.main()
