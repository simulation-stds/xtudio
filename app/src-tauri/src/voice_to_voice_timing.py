"""Pure timing helpers for performance-guided voice generation.

Word timestamps are estimates.  These helpers preserve source boundaries and
never truncate generated speech to make a phrase fit.
"""

from dataclasses import dataclass
import math


@dataclass(frozen=True)
class Phrase:
    start: float
    end: float
    text: str


def phrases_from_words(words, duration, *, pause=0.35, max_words=24, max_seconds=12.0):
    """Split chronologically ordered Whisper words at pauses or punctuation."""
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("Source duration must be positive and finite.")
    if not math.isfinite(pause) or pause < 0 or max_words < 1 or max_seconds <= 0:
        raise ValueError("Invalid phrase segmentation settings.")
    result, current = [], []
    previous_end = 0.0

    def flush():
        if current:
            text = " ".join(item[2] for item in current).strip()
            result.append(Phrase(current[0][0], current[-1][1], text))
            current.clear()

    for word in words:
        start, end = float(word["start"]), float(word["end"])
        text = str(word.get("word", word.get("text", ""))).strip()
        if not math.isfinite(start) or not math.isfinite(end) or start < 0 or end < start or end > duration + 0.05:
            raise ValueError("Invalid word timestamp.")
        if start + 0.05 < previous_end:
            raise ValueError("Word timestamps must be chronological.")
        if not text:
            continue
        start, end = min(start, duration), min(end, duration)
        if current and (start - previous_end >= pause or len(current) >= max_words or end - current[0][0] > max_seconds or current[-1][2].endswith((".", "!", "?", "。", "！", "？"))):
            flush()
        current.append((start, end, text))
        previous_end = end
    flush()
    return result


def choose_fit(candidates, available, *, min_speed=0.8, max_speed=1.25):
    """Pick a valid take closest to its slot; report when it cannot fit safely.

    Speed is input duration / desired duration, matching FFmpeg's atempo.
    Caller must regenerate or ask the user when ``fits`` is false.
    """
    if not math.isfinite(available) or available <= 0 or not (0 < min_speed <= 1 <= max_speed):
        raise ValueError("Invalid timing slot or speed limits.")
    valid = [(index, float(value)) for index, value in enumerate(candidates) if math.isfinite(float(value)) and float(value) > 0]
    if not valid:
        raise ValueError("No valid generated takes.")
    index, length = min(valid, key=lambda x: abs(math.log(x[1] / available)))
    speed = length / available
    return {"index": index, "duration": length, "speed": speed, "fits": min_speed <= speed <= max_speed}
