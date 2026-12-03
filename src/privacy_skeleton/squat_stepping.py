"""Exclude a side-view bodyweight squat only with continuous evidence of a step."""
import math
import statistics


def stepping_evidence(samples, event):
    active = event.get('body_side')
    if active not in ('left', 'right'):
        return None
    support = 'left' if active == 'right' else 'right'
    hip, knee, ankle = (0, 2, 4) if support == 'left' else (1, 3, 5)
    swing = 5 if support == 'left' else 4
    observations = []
    high_angles = []
    owner = None
    previous_time = None
    for sample in samples:
        if not event['start'] <= sample['source_seconds'] <= event['end']:
            continue
        native = sample.get('squat_observation') or {}
        flags = native.get('joint_eligibility') or []
        xy = native.get('kpts_xy') or []
        if (sample.get('reason') or sample.get('view') != 'side' or
                not sample.get('track_id') or owner is not None and owner != sample['track_id'] or
                native.get('reason') or native.get('track_id') != sample['track_id'] or
                previous_time is not None and not 0 < sample['source_seconds'] - previous_time <= .2 + 1e-9 or
                len(flags) != 17 or not all(v is True for v in flags[11:17]) or len(xy) != 17):
            return None
        owner = sample['track_id']
        previous_time = sample['source_seconds']
        sides = [sample.get('side_measurements', {}).get(side) or {} for side in (active, support)]
        if any(s.get('reason') or s.get('track_id') != owner for s in sides):
            return None
        angles = [s.get('metrics', {}).get('knee_flexion_deg') for s in sides]
        if any(not isinstance(v, (float, int)) or not math.isfinite(v) for v in angles):
            return None
        width, height = native.get('width'), native.get('height')
        if not all(isinstance(v, (float, int)) and math.isfinite(v) and v > 0 for v in (width, height)):
            return None
        if any(not isinstance(p, (list, tuple)) or len(p) != 2 or
               not all(isinstance(v, (float, int)) and 0 < v < 1 for v in p) for p in xy[11:17]):
            return None
        points = [(x * width, y * height) for x, y in xy[11:17]]
        if observations and points == observations[-1]:
            continue
        observations.append(points)
        if angles[0] >= .75 * event['peak_flexion_deg']:
            high_angles.append(angles[1])

    # Require two distinct observations of one flexed knee and the other extended.
    if len(observations) < 3 or len(high_angles) < 2 or max(high_angles) > 15:
        return None
    length = statistics.median(math.dist(p[hip], p[knee]) + math.dist(p[knee], p[ankle]) for p in observations)
    if length <= 0:
        return None
    travel = abs(observations[-1][swing][0] - observations[0][swing][0]) / length
    clearance = [p[ankle][1] - (p[0][1] + p[1][1]) / 2 for p in observations]
    hip_drop = (clearance[0] - min(clearance)) / length
    if travel < .30 or hip_drop > .10:
        return None
    support_feet = [p[ankle] for p in observations]
    span = max(math.dist(a, b) for i, a in enumerate(support_feet) for b in support_feet[:i]) / length
    if span > .10:
        return None
    return {'track_id': owner, 'support_side': support, 'observed_samples': len(observations),
            'high_flex_samples': len(high_angles), 'opposing_knee_max_at_peak_deg': max(high_angles),
            'leg_length_px': round(length, 2), 'support_ankle_span': round(span, 4),
            'swing_ankle_horizontal_shift': round(travel, 4), 'relative_hip_drop': round(hip_drop, 4)}


def separate_stepping(samples, events):
    retained, excluded = [], []
    frames = {s['source_seconds']: s['frame_id'] for s in samples}
    for event in events:
        evidence = stepping_evidence(samples, event)
        if evidence:
            excluded.append({**event, 'kind': 'excluded_squat_candidate', 'reason': 'observed_stepping',
                             'track_id': evidence['track_id'], 'evidence': evidence,
                             **{key + '_frame_id': frames[event[key]] for key in ('start', 'peak', 'end')}})
        else:
            retained.append(event)
    return retained, excluded
