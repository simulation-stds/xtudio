"""Fit hybrid speech without accelerating a take or clipping a word."""
import math
import re

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import lil_matrix

RATE = 24000


def text(cue):
    return cue.get("speech") or cue["translation"]


def word_count(cue):
    return len(re.findall(r"[^\W_]+(?:[.'’-][^\W_]+)*", text(cue)))


def handoffs(cues):
    return [left["speaker"] != right["speaker"] for left, right in zip(cues, cues[1:])]


def source_pauses(cues):
    return [max(0, right["start"] - left["end"]) for left, right in zip(cues, cues[1:])]


def actual_pauses(starts, lengths):
    return [max(0, b - a - length) for a, b, length in zip(starts, starts[1:], lengths)]


def solve(rows, limits, bounds, costs):
    matrix = lil_matrix((len(rows), len(bounds)))
    for i, row in enumerate(rows):
        for j, value in row.items():
            matrix[i, j] = value
    result = linprog(costs, A_ub=matrix.tocsr(), b_ub=limits, bounds=bounds, method="highs")
    return result.x if result.success else None


def schedule(cues, lengths, duration, pauses=None, old=None, window=None):
    """Minimize the worst start error, then minimize ordinary start movement."""
    n = len(cues)
    wanted = [cue["start"] for cue in cues]
    switches = handoffs(cues)
    if pauses is None:
        pauses = [gap if cut else min(gap, .120) for gap, cut in zip(source_pauses(cues), switches)]
    pauses = [math.ceil(gap * RATE - 1e-6) / RATE for gap in pauses]
    lead = 1.2
    starts = [(max(0, start - lead), None) for start in wanted]
    starts[0] = (wanted[0], wanted[0])
    if window is not None:
        starts = [(old[i], old[i]) if i not in window else bound for i, bound in enumerate(starts)]
    # Allow overflow only if the protected gaps and whole clips cannot fit.
    end = starts[0][0] + lengths[0]
    for i in range(1, n):
        end = max(starts[i][0], end + pauses[i-1]) + lengths[i]
    tail = max(0, duration - cues[-1]["end"])
    limit = max(duration, end + tail) if old is None else max(duration, old[-1] + lengths[-1] + tail)
    rows = []
    caps = []
    for i, start in enumerate(wanted):
        rows.extend([{i: 1, n+i: -1}, {i: -1, n+i: -1}, {n+i: 1, 2*n: -1}])
        caps.extend([start, -start, 0])
        if i+1 < n:
            rows.append({i: 1, i+1: -1})
            caps.append(-lengths[i] - pauses[i])
    rows.append({n-1: 1})
    caps.append(limit - min(tail, max(0, limit-end)) - lengths[-1])
    bounds = starts + [(0, None)] * (n+1)
    worst = solve(rows, caps, bounds, [0] * (2*n) + [1])
    if worst is None:
        return None
    bounds[-1] = (0, worst[-1] + 1 / RATE)
    settled = solve(rows, caps, bounds, [0]*n + [2 if i and switches[i-1] else 1 for i in range(n)] + [0])
    layout = settled if settled is not None else worst
    points = []
    cursor = 0
    for i, t in enumerate(layout[:n]):
        if i:
            cursor += round(pauses[i-1] * RATE)
        start = max(round(t * RATE), cursor)
        points.append(start / RATE)
        cursor = start + round(lengths[i] * RATE)
    return points


def pacing_budget(cues, starts, lengths, duration, fixed=None):
    """Share local silence between dense lines while keeping speaker handoffs."""
    counts = [word_count(c) for c in cues]
    rates = [count / seconds for count, seconds in zip(counts, lengths)]
    selected = ({i: min(.62, count / 3.4 - lengths[i]) for i, count in enumerate(counts)
                 if count >= 6 and rates[i] >= 3.5} if fixed is None else fixed)
    if not selected:
        return starts, {}
    n = len(cues)
    switches = handoffs(cues)
    gaps = actual_pauses(starts, lengths)
    keep = [gap if cut else min(gap, .25) for gap, cut in zip(gaps, switches)]
    slots = {i: n+j for j, i in enumerate(selected)}
    rows = []
    caps = []
    for i in range(n):
        row = {i: 1}
        if i in slots:
            row[slots[i]] = 1
        if i+1 < n:
            row[i+1] = -1
            caps.append(gaps[i] - keep[i])
        else:
            caps.append(max(0, duration - starts[i] - lengths[i]))
        rows.append(row)
    bounds = [(-min(.57, t, max(0, t-(cues[i]["start"]-1.2))), 0)
              if i and not switches[i-1] else (0, 0) for i, t in enumerate(starts)]
    bounds.extend((gain, gain) if fixed is not None else (0, gain) for gain in selected.values())
    costs = [-.12]*n + [0 if fixed is not None else -(1+max(0, rates[i]-3.5)) for i in selected]
    plan = solve(rows, caps, bounds, costs)
    if plan is None:
        return starts, None
    offsets = np.asarray(starts) + plan[:n]
    return offsets.tolist(), dict(zip(selected, plan[n:]))


def sync_candidates(cues, starts, lengths, short_cues):
    """Look for oversized short replies before a later speaker's late entrance."""
    lag = [actual - cue["start"] for cue, actual in zip(cues, starts)]
    late = max(range(len(cues)), key=lag.__getitem__)
    if lag[late] < .9:
        return late, {}
    same_turn = late
    while same_turn and cues[same_turn-1]["speaker"] == cues[late]["speaker"]:
        same_turn -= 1
    if not same_turn:
        return late, {}
    candidates = {}
    previous_speaker = cues[same_turn-1]["speaker"]
    for i in range(same_turn-1, max(-1, same_turn-5), -1):
        if cues[i]["speaker"] != previous_speaker:
            break
        slot = cues[i]["end"] - cues[i]["start"]
        if i in short_cues and lengths[i] >= slot + .48:
            # Leave room to deliver every word, including unusually dense replies.
            seconds = max(slot + .18, word_count(cues[i]) / 2.65, lengths[i] - .65)
            if seconds + .13 < lengths[i]:
                candidates[i] = seconds
    return late, candidates


def accept_sync(cues, starts, lengths, revised_lengths, duration, late, changed):
    if not changed:
        return None
    gaps = actual_pauses(starts, lengths)
    switches = handoffs(cues)
    protected = cues[late]["speaker"]
    pauses = [g if switch or cues[i]["speaker"] == protected else min(g, max(.12, g-.45))
              for i, (g, switch) in enumerate(zip(gaps, switches))]
    window = range(max(1, min(changed)-8), min(len(cues), late+6))
    result = schedule(cues, revised_lengths, duration, pauses, starts, window)
    if result is None:
        return None
    old = [t-c["start"] for t,c in zip(starts,cues)]
    new = [t-c["start"] for t,c in zip(result,cues)]
    if (new[late] > old[late]-.10 or max(map(abs,new)) > max(map(abs,old))+.03 or
            sum(map(abs,new)) > sum(map(abs,old))+.06):
        return None
    return result
