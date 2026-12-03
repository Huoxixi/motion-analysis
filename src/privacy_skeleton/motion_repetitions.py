"""Find pulldown candidates and separately report bilateral projected arm returns."""
from bisect import bisect_right
from collections import Counter
from math import isfinite
from statistics import median

REACH = 'wrist_torso_height_pct'
FLEXION = 'elbow_flexion_deg'
PULLDOWN_RULES = {
    'turn_prominence': 8., 'minimum_travel': 12., 'minimum_elbow_change': 13.,
    'minimum_phase_seconds': .18, 'maximum_rep_seconds': 12.,
    'return_tolerance': 10., 'full_top_height': 72., 'full_bottom_height': 37.,
    'full_travel': 42., 'full_top_flexion_max': 55., 'full_bottom_flexion_min': 63.,
}


def _reading(sample, side):
    value = sample.get('side_measurements', {}).get(side, {})
    metrics = value.get('metrics', {})
    if value.get('reason') or value.get('track_id') != sample['track_id']:
        return None
    reach, flexion = metrics.get(REACH), metrics.get(FLEXION)
    if all(isinstance(n, (int, float)) and isfinite(n) for n in (reach, flexion)):
        return reach, flexion
    return None


def _blocks(samples, maximum_gap, *, side=None, bilateral=False):
    current = []
    sides = ('left', 'right') if bilateral else (side,) if side else ()
    for row in samples:
        view, reason = row.get('view'), row.get('reason')
        measurable = (reason is None and view in ('side', 'front')
                      or bilateral and view is None and reason == 'view_uncertain')
        owner = row.get('track_id')
        owner_known = type(owner) is int and owner > 0 if bilateral else owner is not None
        valid = (measurable and owner_known
                 and all(_reading(row, anatomical_side) is not None for anatomical_side in sides))
        if current:
            previous = current[-1]
            if (not valid or row['track_id'] != previous['track_id'] or row['view'] != previous['view']
                    or not 0 < row['source_seconds'] - previous['source_seconds'] <= maximum_gap):
                yield current
                current = []
        if valid:
            current.append(row)
    if current:
        yield current


def _turns(values):
    """Hysteresis on the wrist signal. Index 0 and the last index remain observed."""
    prominence = PULLDOWN_RULES['turn_prominence']
    top = first_top = 0
    low = None
    descent = False
    for i, value in enumerate(values[1:], 1):
        if descent:
            if value < values[low]:
                low = i
            elif value - values[low] >= prominence:
                first_top = top = i
                descent = False
        elif value > values[top]:
            first_top = top = i
        elif values[top] == value:
            top = i
        elif values[top] - value >= prominence:
            if low is not None:
                yield start, low, first_top, False
            start, low, descent = top, i, True
    if low is not None:
        yield start, low, len(values)-1 if descent else first_top, descent


def _pulldown_events(samples, side, segment):
    raw = [_reading(row, side) for row in samples]
    # Smooth only the turning-point signal, using neighboring qualified frames.
    # Output times and measurements always come from actual samples.
    times = [row['source_seconds'] for row in samples]
    wrist = [median(raw[j][0] for j in range(max(0, i-2), min(len(raw), i+3))
                    if abs(times[j]-times[i]) <= .075) for i in range(len(raw))]
    p = PULLDOWN_RULES
    for start, bottom, end, still_descending in _turns(wrist):
        a, b, c = times[start], times[bottom], times[end]
        top_h, top_e = raw[start]
        low_h, low_e = raw[bottom]
        end_h, end_e = raw[end]
        travel, recovery = top_h-low_h, end_h-low_h
        elbow_change = low_e-top_e
        if (b-a < p['minimum_phase_seconds'] or c-a > p['maximum_rep_seconds']
                or travel < p['minimum_travel'] or elbow_change < p['minimum_elbow_change']):
            continue
        returned = (not still_descending and c-b >= p['minimum_phase_seconds']
                    and recovery >= max(p['minimum_travel'], .68*travel, travel-p['return_tolerance'])
                    and low_e-end_e >= p['minimum_elbow_change'])
        overhead = min(top_h, end_h) >= p['full_top_height'] and max(top_e, end_e) <= p['full_top_flexion_max']
        long_travel = travel >= p['full_travel'] and recovery >= p['full_travel']
        full_range = overhead and long_travel and low_h <= p['full_bottom_height'] and low_e >= p['full_bottom_flexion_min']
        # An initial frame already inside a short descent cannot establish its start.
        missing_boundary = 'return' if not returned else 'start' if start == 0 and not full_range else None
        status = 'incomplete' if missing_boundary else 'full' if full_range else 'short'
        yield {'kind': 'lat_pulldown_rep_candidate', 'status': status, 'start': a, 'peak': b, 'end': c,
               'pull_seconds': round(b-a, 3) if missing_boundary != 'start' else None,
               'return_seconds': round(c-b, 3) if returned else None, 'missing_boundary': missing_boundary,
               'wrist_travel_pct': round(travel, 1), 'return_travel_pct': round(recovery, 1),
               'elbow_flexion_change_deg': round(elbow_change, 1), 'side': side, 'view': samples[start]['view'],
               'track_id': samples[start]['track_id'], 'segment': segment,
               'start_frame_id': samples[start]['frame_id'], 'peak_frame_id': samples[bottom]['frame_id'],
               'end_frame_id': samples[end]['frame_id'], 'quality_verified': False}


def _observed_arm_return(event, frames, side):
    """The corroborating arm must recover its own observed overhead starting position."""
    if event['status'] == 'full':
        return True
    if event['missing_boundary'] is not None or event['return_seconds'] is None:
        return False
    start, low, end = (_reading(frames[event[key]], side)
                       for key in ('start_frame_id', 'peak_frame_id', 'end_frame_id'))
    p = PULLDOWN_RULES
    return (start[0] >= p['full_top_height'] and end[0] >= start[0] - p['return_tolerance']
            and max(start[1], end[1]) <= p['full_top_flexion_max']
            and min(start[0], end[0]) - low[0] >= p['full_travel']
            and low[0] <= p['full_bottom_height'] and low[1] >= p['full_bottom_flexion_min'])


def _bilateral_returns(samples, maximum_gap):
    observations = []
    for segment, block in enumerate(_blocks(samples, maximum_gap, bilateral=True)):
        frames = {row['frame_id']: row for row in block}
        arms = {side: [e for e in _pulldown_events(block, side, segment) if _observed_arm_return(e, frames, side)]
                for side in ('left', 'right')}
        if not arms['left'] or not arms['right']:
            continue
        low_times = [row['source_seconds'] for row in block if all(
            arm[0] <= PULLDOWN_RULES['full_bottom_height'] and arm[1] >= PULLDOWN_RULES['full_bottom_flexion_min']
            for arm in (_reading(row, 'left'), _reading(row, 'right')))]
        pairs = []
        for i, left in enumerate(arms['left']):
            for j, right in enumerate(arms['right']):
                if left['status'] != 'full' and right['status'] != 'full':
                    continue
                first_low = bisect_right(low_times, max(left['start'], right['start']))
                if first_low < len(low_times) and low_times[first_low] < min(left['end'], right['end']):
                    pairs.append((i, j))
        left_matches = Counter(i for i, _ in pairs)
        right_matches = Counter(j for _, j in pairs)
        for i, j in pairs:
            if left_matches[i] != 1 or right_matches[j] != 1:
                continue
            left, right = arms['left'][i], arms['right'][j]
            reference = left if left['status'] == 'full' else right
            keys = ('start', 'peak', 'end', 'start_frame_id', 'peak_frame_id', 'end_frame_id')
            observations.append({'kind': 'bilateral_wrist_elbow_return', 'track_id': reference['track_id'],
                                 'view': block[0]['view'], 'reference_side': reference['side'],
                                 **{key: reference[key] for key in keys},
                                 'arms': {arm['side']: {key: arm[key] for key in keys} for arm in (left, right)},
                                 'quality_verified': False})
    return {'version': 'bilateral-wrist-elbow-returns-v1', 'events': observations, 'quality_verified': False}


def pulldown_review(samples, fps, side='auto'):
    maximum_gap = min(.2, 1.75/min(30, fps))
    events, usable = [], 0
    low_only = []
    observed_upper = False
    segment = 0
    for block in _blocks(samples, maximum_gap):
        sides = (side,) if side in ('left', 'right') else ('left', 'right')
        options = {s: list(_blocks(block, maximum_gap, side=s)) for s in sides}
        chosen = max(sides, key=lambda s: (max(map(len, options[s]), default=0), sum(map(len, options[s]))))
        for qualified in options[chosen]:
            segment += 1
            usable += len(qualified)
            above_low_zone = any(_reading(row, chosen)[0] > PULLDOWN_RULES['full_bottom_height'] for row in qualified)
            observed_upper |= above_low_zone
            for event in _pulldown_events(qualified, chosen, segment):
                if event['status'] == 'short' and not above_low_zone:
                    low_only.append({key: event[key] for key in ('start','peak','end','start_frame_id','peak_frame_id',
                                                                 'end_frame_id','side','track_id','view')})
                else:
                    events.append(event)
    full = sum(event['status'] == 'full' for event in events)
    short = sum(event['status'] == 'short' for event in events)
    incomplete = len(events)-full-short
    number = 0
    for event in events:
        if event['status'] != 'incomplete':
            number += 1
            event['number'] = number
    return {'version': 'pulldown-wrist-and-elbow-v1', 'observed_samples': usable,
            'full': full, 'short': short, 'incomplete': incomplete,
            'events': events, 'thresholds': PULLDOWN_RULES, 'form_quality_verified': False,
            'low_reach_only': bool(low_only) and not observed_upper, 'low_wrist_movements': low_only,
            'bilateral_wrist_elbow_returns': _bilateral_returns(samples, maximum_gap)}
