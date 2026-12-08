import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src-tauri' / 'src'))
from voice_phoneme_timing import phoneme_time_map


def row(source, generated, confidence=0.9):
    def span(mid):
        return {'start': mid - .01, 'end': mid + .01, 'confidence': confidence}
    return {'source': span(source), 'generated': span(generated)}


def test_map_preserves_boundaries_and_limits_stretch():
    result = phoneme_time_map([row(.3, .45), row(.8, 1.0), row(1.6, 1.5)], 2.)
    assert result['input'][0] == result['output'][0] == 0
    assert result['input'][-1] == result['output'][-1] == 2
    ratios = [(b-a)/(d-c) for a,b,c,d in zip(result['output'], result['output'][1:], result['input'], result['input'][1:])]
    assert all(.799999 <= value <= 1.250001 for value in ratios)
    assert abs(result['output'][1] - .3) < abs(result['input'][1] - .3)


def test_weak_or_bad_anchors_do_not_create_a_map():
    assert phoneme_time_map([row(.3, .4, .1), row(.8, .9, .1), {}], 2.) is None


def test_map_fits_source_duration_without_unbounded_stretch():
    result = phoneme_time_map([row(.3, .45), row(.8, 1.0), row(1.6, 1.5)], 2.1, target_duration=2.)
    assert result['output'][-1] == 2.
    assert phoneme_time_map([row(.3, .45), row(.8, 1.0)], 4., target_duration=2.) is None
