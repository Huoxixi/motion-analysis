"""Describe bilateral projection cycles on a continuous frontal squat observation."""
from dataclasses import dataclass
import math
from statistics import median


VERSION = 'front-bilateral-projection-cycles-v1'
MIN_DURATION = .4
MAX_DURATION = 15.0
MIN_STANDING_THIGH_TO_SHANK = .65
MIN_LEG_DROP = .15
MIN_SUPPORTING_DROP = .10
MAX_END_HEIGHT_DIFFERENCE = .12
MAX_STANCE_WIDTH_CHANGE = .23
MIN_DROP_RELATIVE_TO_SHOULDERS = .12
MAX_BOUNDARY_GAP = .2
MAX_BOUNDARY_EXTENSION_SECONDS = 1.5
PLATEAU_FRACTION = .08


@dataclass(frozen=True)
class FrontLegs:
    heights: tuple
    thigh_to_shank: tuple
    stance_width: float
    shoulder_width: float

    @property
    def height(self):
        return sum(self.heights) / 2


def _geometry(row, *, uncertain_projection=False):
    native = row.get('native_evidence')
    track = row.get('track_id')
    if not isinstance(native, dict):
        return None
    if uncertain_projection:
        if (row.get('view') is not None or row.get('reason') != 'view_uncertain' or
                native.get('version') != 'squat-native-observation-v1'):
            return None
    elif row.get('reason') or row.get('view') != 'front':
        return None
    if (type(track) is not int or track <= 0 or type(native.get('track_id')) is not int
            or native['track_id'] != track or native.get('reason')
            or not all(type(d) in (int, float) and math.isfinite(d) and d > 0
                       for d in (native.get('width'), native.get('height')))):
        return None
    points = native.get('kpts_xy', [])
    flags = native.get('joint_eligibility', [])
    joints = (5, 6, 11, 12, 13, 14, 15, 16)
    if not all(isinstance(items, (tuple, list)) and len(items) >= 17 for items in (points, flags)):
        return None
    if any(flags[i] is not True or not isinstance(points[i], (list, tuple)) or len(points[i]) != 2
           or not all(type(v) in (int, float) and math.isfinite(v) and 0 < v < 1 for v in points[i])
           for i in joints):
        return None
    aspect = native['width'] / native['height']
    shoulder_width = math.hypot((points[5][0] - points[6][0]) * aspect, points[5][1] - points[6][1])
    if shoulder_width * native['height'] <= 1:
        return None
    heights, extensions = [], []
    for side in (0, 1):
        hip, knee, ankle = (points[i + side][1] for i in (11, 13, 15))
        if ankle <= knee or ankle <= hip:
            return None
        heights.append(ankle - hip)
        extensions.append((knee - hip) / (ankle - knee))
    return FrontLegs(tuple(heights), tuple(extensions),
                     abs(points[15][0] - points[16][0]) * aspect, shoulder_width)


def _is_bilateral_return(sequence, low):
    first, last = sequence[0], sequence[-1]
    if min(*first.thigh_to_shank, *last.thigh_to_shank) < MIN_STANDING_THIGH_TO_SHANK:
        return False
    standing = [min(a, b) for a, b in zip(first.heights, last.heights)]
    for side, height in enumerate(standing):
        start_height, end_height = first.heights[side], last.heights[side]
        if abs(start_height - end_height) > MAX_END_HEIGHT_DIFFERENCE * height:
            return False
        if height - low.heights[side] < MIN_LEG_DROP * height:
            return False
        # Uniform camera magnification changes shoulder width and leg height together.
        relative_height = min(start_height / first.shoulder_width, end_height / last.shoulder_width)
        if low.heights[side] / low.shoulder_width > (1 - MIN_DROP_RELATIVE_TO_SHOULDERS) * relative_height:
            return False
    supporting = sum(all(height - pose.heights[i] >= MIN_SUPPORTING_DROP * height
                         for i, height in enumerate(standing)) for pose in sequence)
    widths = [s.stance_width for s in sequence]
    return supporting >= 2 and max(widths) - min(widths) <= MAX_STANCE_WIDTH_CHANGE * sum(standing) / 2


def front_departure(rows):
    """Return the last observed standing sample before sustained bilateral descent.

    A quiet prefix must precede the change. Never move the low point, fill gaps
    or shorten a continuous slow descent merely because it starts near the top.
    """
    heights = [row['values']['hip_height_image'] for row in rows]
    peak = heights.index(min(heights))
    if peak < 5:
        return 0
    times = [row['source_seconds'] for row in rows]
    drop = heights[0] - heights[peak]
    band = PLATEAU_FRACTION * drop
    if band <= 0:
        return 0
    exit_index = next((i for i in range(1,peak) if heights[0]-heights[i] > band), None)
    if not exit_index or exit_index < 4 or times[exit_index-1] - times[0] < .25:
        return 0
    top = heights[:exit_index]
    half = len(top)//2
    if abs(median(top[:half]) - median(top[-half:])) > .4*band:
        return 0
    level = median(top)
    last = max(i for i in range(exit_index) if heights[i] >= level - band/2)
    if times[last]-times[0] < .25:
        return 0
    # Require follow-through, not an isolated dip, turn or missing leg.
    after = [i for i in range(exit_index,peak+1) if times[i]-times[exit_index] <= .4]
    if len(after) < 2 or any(heights[i] >= level-band/2 for i in after):
        return 0
    states = [_geometry(row) for row in rows[:after[-1]+1]]
    if any(s is None for s in states) or min(states[last].thigh_to_shank) < MIN_STANDING_THIGH_TO_SHANK:
        return 0
    if not all(states[last].heights[k]-states[after[-1]].heights[k] >= band for k in (0,1)):
        return 0
    return last


def front_return(window, block, next_start):
    """Prefer the first stable return to standing to the coarse excursion gate."""
    if not window['complete_candidate']:
        return
    high = next(r for r in block if r['source_seconds'] == window['start'])
    level = high['values']['hip_height_image']
    band = PLATEAU_FRACTION * (level-window['hip_height_image'])
    tail = [row for row in block if window['end'] <= row['source_seconds']
            <= min(window['end']+.6, next_start)]
    if len(tail) < 3 or tail[0]['values']['hip_height_image'] >= level-band:
        return
    initial = _geometry(high)
    if not initial:
        return
    previous = tail[0]['values']['hip_height_image']
    for i, row in enumerate(tail):
        pose = _geometry(row)
        if not pose or pose.height < previous - band:
            return
        previous = max(previous, pose.height)
        if (i and pose.height >= level-band and i+1 < len(tail)
                and min(pose.thigh_to_shank) >= MIN_STANDING_THIGH_TO_SHANK
                and abs(pose.stance_width-initial.stance_width) <= MAX_STANCE_WIDTH_CHANGE*level):
            follow = _geometry(tail[i+1])
            if follow and follow.height >= level-band and abs(follow.height-pose.height) <= band:
                window['return_gate'] = window['end']
                window['end'] = row['source_seconds']
                window['end_frame_id'] = row['frame_id']
                return


def _outer_high(observations, states, anchor, peak, next_peak, direction):
    """Find an observed bilateral high outside a view-clipped core; never add a cycle."""
    standing = states[anchor]
    time = observations[anchor]['source_seconds']
    track = observations[anchor]['track_id']
    excursion = standing.height - states[peak].height
    time_limit = min(MAX_BOUNDARY_EXTENSION_SECONDS, abs(time - observations[peak]['source_seconds']))
    reversal = max(.02, .15 * excursion)
    highest = anchor
    indices = list(range(peak + direction, anchor + direction, direction))
    index = anchor + direction
    while 0 <= index < len(states) and index != next_peak:
        row, pose = observations[index], states[index]
        source_time = row.get('source_seconds')
        if (pose is None or row.get('track_id') != track or type(source_time) not in (int, float)
                or not 0 < (source_time - observations[index-direction]['source_seconds']) * direction <= MAX_BOUNDARY_GAP
                or abs(source_time - time) > time_limit
                or abs(pose.stance_width - standing.stance_width) > MAX_STANCE_WIDTH_CHANGE * standing.height
                or abs(pose.shoulder_width - standing.shoulder_width) > MAX_STANCE_WIDTH_CHANGE * standing.shoulder_width
                or states[highest].height - pose.height > reversal):
            break
        indices.append(index)
        if pose.height > states[highest].height:
            highest = index
        index += direction

    if not any(observations[i].get('view') is None for i in indices):
        return None
    top = max(indices, key=lambda i: states[i].height)
    band = PLATEAU_FRACTION * (states[top].height - states[peak].height)

    def near_top(i):
        return all(high - current <= band for high, current in zip(states[top].heights, states[i].heights))

    left = right = indices.index(top)
    while left > 0 and near_top(indices[left - 1]):
        left -= 1
    while right + 1 < len(indices) and near_top(indices[right + 1]):
        right += 1
    first, last = sorted((indices[left], indices[right]))
    if first == last or (direction < 0 and first <= anchor <= last):
        return None
    midpoint = (observations[first]['source_seconds'] + observations[last]['source_seconds']) / 2
    ref = min(range(first, last + 1), key=lambda i: (abs(observations[i]['source_seconds'] - midpoint), abs(i-anchor)))
    if ((ref - anchor) * direction <= 0 or min(states[ref].thigh_to_shank) < MIN_STANDING_THIGH_TO_SHANK
            or not any(observations[i].get('view') is None for i in range(min(ref, anchor), max(ref, anchor) + 1))):
        return None
    return {'source_seconds': observations[ref]['source_seconds'], 'frame_id': observations[ref]['frame_id'],
            'first_seconds': observations[first]['source_seconds'], 'first_frame_id': observations[first]['frame_id'],
            'last_seconds': observations[last]['source_seconds'], 'last_frame_id': observations[last]['frame_id']}


def front_projection_cycles(observations, find_low_windows):
    """Run the existing low-window finder on the stricter bilateral evidence chain."""
    qualified, states = [], []
    by_time = {}
    for index, row in enumerate(observations):
        geometry = _geometry(row)
        states.append(geometry)
        if geometry is None:
            qualified.append({**row, 'reason': 'incomplete_frontal_chain', 'values': {}})
        else:
            qualified.append(row)
            by_time[row['source_seconds']] = index
    events, anchors = [], []
    for window in find_low_windows(qualified, []):
        start, peak, end = window['start'], window['anchor_seconds'], window['end']
        if (not window['complete_candidate'] or not start < peak < end
                or not MIN_DURATION <= end - start <= MAX_DURATION):
            continue
        a, mid, b = (by_time[t] for t in (start, peak, end))
        if not _is_bilateral_return(states[a:b + 1], states[mid]):
            continue
        anchors.append((a, mid, b))
        events.append({
            'kind': 'front_bilateral_squat_cycle_candidate', 'view': 'front', 'body_side': None,
            'track_id': window['track_id'], 'start': start, 'peak': peak, 'end': end,
            'start_frame_id': observations[a]['frame_id'], 'peak_frame_id': observations[mid]['frame_id'],
            'end_frame_id': observations[b]['frame_id'], 'descent_seconds': round(peak - start, 3),
            'ascent_seconds': round(end - peak, 3), 'quality_verified': False,
        })
    if events and any(r.get('reason') == 'view_uncertain' for r in observations):
        projected = [s if s is not None else _geometry(r, uncertain_projection=True)
                     for r, s in zip(observations, states)]
        for j, ((a, mid, b), event) in enumerate(zip(anchors, events)):
            previous_peak = anchors[j - 1][1] if j else None
            following_peak = anchors[j + 1][1] if j + 1 < len(anchors) else None
            bounds = {}
            for name, anchor, neighbor, direction in [('start', a, previous_peak, -1), ('end', b, following_peak, 1)]:
                bound = _outer_high(observations, projected, anchor, mid, neighbor, direction)
                if bound is not None:
                    bounds[name] = bound
            if bounds:
                event['projection_boundaries'] = bounds
    return {
        'version': VERSION, 'events': events, 'eligible_front_samples': len(by_time),
        'front_samples': sum(r.get('view') == 'front' for r in observations),
        'status': 'observed_candidates' if events else 'insufficient_cycle_evidence',
        'scope': '已选自重深蹲时，记录正面双腿投影下降后回到接近起始高度、双脚间距较稳定的往返。未确认完整往返时保留为空。',
        'quality_verified': False,
    }
