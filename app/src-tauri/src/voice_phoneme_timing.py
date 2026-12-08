"""Conservative time-map construction for phoneme-aligned speech.

Input timestamps are estimates produced independently for source and generated
speech. Low-scoring anchors are discarded; the returned map never reverses
and limits local speed changes. This module does not load models or media.
"""

import math


def phoneme_time_map(rows, duration, *, target_duration=None, threshold=0.3, spacing=0.16,
                     min_ratio=0.8, max_ratio=1.25, smoothing=0.035,
                     max_anchors=300):
    """Return monotonic input/output seconds, or None when evidence is weak.

    This is based on the podcast/vlog experiment. Scores are heuristic model
    posteriors, not calibrated probabilities of correct timing.
    """
    import numpy as np
    from scipy.optimize import Bounds, LinearConstraint, minimize

    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('Duration must be positive and finite.')
    target_duration = duration if target_duration is None else float(target_duration)
    if not math.isfinite(target_duration) or target_duration <= 0:
        raise ValueError('Target duration must be positive and finite.')
    if not (0 < min_ratio <= 1 <= max_ratio and spacing > 0 and max_anchors > 1):
        raise ValueError('Invalid alignment constraints.')
    overall_ratio = target_duration / duration
    if not min_ratio <= overall_ratio <= max_ratio:
        return None
    bins = {}
    for row in rows:
        try:
            src, gen = row['source'], row['generated']
            confidence = min(float(src['confidence']), float(gen['confidence']))
            before = (float(gen['start']) + float(gen['end'])) / 2
            target = (float(src['start']) + float(src['end'])) / 2
        except (KeyError, TypeError, ValueError):
            continue
        if not all(map(math.isfinite, (confidence, before, target))):
            continue
        if confidence < threshold or not (0.12 < before < duration - 0.12 and 0.05 < target < target_duration - 0.05):
            continue
        bucket = int(before / spacing)
        point = (before, target, confidence)
        if bucket not in bins or bins[bucket][2] < confidence:
            bins[bucket] = point
    points = []
    for point in sorted(bins.values()):
        if points and point[0] - points[-1][0] < 0.1:
            if point[2] > points[-1][2]:
                points[-1] = point
        else:
            points.append(point)
    if len(points) < 2:
        return None
    # Bound optimizer memory/time for longer media while retaining coverage.
    if len(points) > max_anchors:
        indexes = np.linspace(0, len(points) - 1, max_anchors, dtype=int)
        points = [points[index] for index in indexes]
    before = np.array([0.] + [p[0] for p in points] + [duration])
    target = np.array([0.] + [p[1] for p in points] + [target_duration])
    weights = np.array([0.] + [p[2] for p in points] + [0.])
    delta = np.diff(before)
    matrix = np.zeros((len(delta), len(before)))
    indices = np.arange(len(delta))
    matrix[indices, indices], matrix[indices, indices + 1] = -1, 1

    def objective(values):
        residual = values - target
        adjustment = matrix @ values - delta
        return np.dot(weights, residual ** 2) + smoothing * np.sum(adjustment ** 2 / delta)

    def gradient(values):
        return 2 * weights * (values - target) + 2 * smoothing * (matrix.T @ ((matrix @ values - delta) / delta))

    lower = np.full(len(before), -np.inf)
    upper = np.full(len(before), np.inf)
    lower[0] = upper[0] = 0
    lower[-1] = upper[-1] = target_duration
    result = minimize(objective, before * overall_ratio, jac=gradient, method='SLSQP',
                      bounds=Bounds(lower, upper),
                      constraints=[LinearConstraint(matrix, min_ratio * delta, max_ratio * delta)],
                      options={'maxiter': 1000, 'ftol': 1e-10})
    if not result.success or not np.isfinite(result.x).all():
        return None
    ratios = np.diff(result.x) / delta
    if np.min(ratios) < min_ratio - 1e-6 or np.max(ratios) > max_ratio + 1e-6:
        return None
    return {'input': before.tolist(), 'output': result.x.tolist(), 'anchors': len(points)}
