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


if __name__ == "__main__":
    unittest.main()
