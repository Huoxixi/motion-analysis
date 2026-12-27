"""Read-only comparison of selected personal records against the parallel-depth goal."""

from collections import Counter
from math import isfinite
import re
from statistics import median

from .squat_ground import REFERENCE, parallel_depth_state
from .squat_feedback import GOAL_ID, tempo_feedback, validate_goal
from .squat_practice_evaluation import VERSION


def finite(value):
    return type(value) in (int, float) and isfinite(value)

def sampling_signature(report):
    config = report['config']
    hz = config.get('analysis_hz')
    sampling = (report.get('result_lifecycle') or {}).get('sampling') or {}
    if finite(hz) and hz > 0:
        return (hz, config.get('analysis_mode') or 'full', sampling.get('method'), sampling.get('detail_hz'))
    fps = config.get('source_fps')
    if not finite(fps) or fps < 1:
        return None
    # Match the history reader's legacy cadence check on the original sample clock.
    interval = 1 / min(fps,30)
    times = [s.get('source_seconds') for s in report['samples']]
    matches = sum(finite(a) and finite(b) and abs(b-a-interval)<max(.001,interval*.02)
                  for a,b in zip(times,times[1:]))
    if matches >= max(2,(len(times)-1)*.75):
        return (min(fps,30), 'full', None, None)
    return None

def tempo_state_for_window(window, goal, clocks):
    if not goal or not window.get('id') or window.get('body_side') not in ('right','left'):
        return 'unknown'
    chains = window.get('knee_chains') or {}
    for side in ('left','right'):
        chain = chains.get(side) or {}
        start,peak,duration = (chain.get(k) for k in ('start','peak','descent_seconds'))
        if not all(finite(v) for v in (start,peak,duration)) or duration<=0 or abs(peak-start-duration)>=.00001:
            return 'unknown'
        if any((window['track_id'],t) not in clocks for t in (start,peak)):
            return 'unknown'
    cues = tempo_feedback([window],goal)['suggestions']
    if not cues:
        return 'unknown'
    return {'near_selected_goal':'met','target_boundary':'boundary'}.get(cues[0]['decision'],'outside')


def summarize_record(payload, side):
    report = payload['report']
    assessment = report.get('squat_assessment') or {}
    practice = assessment.get('practice_evaluation') or {}
    samples = {s['frame_id']: s for s in report.get('samples', [])}
    results = practice.get('results', [])
    evaluations = {e.get('frame_id'): e for e in results}
    counts = Counter(e.get('frame_id') for e in results)
    tolerance = REFERENCE['parallel_tolerance_deg']
    states = Counter()
    details, distances, owners, seen = [], [], set(), set()
    observations = {key: [] for key in ('knee_internal_deg', 'toe_at_low', 'descent_seconds', 'ascent_seconds')}
    selected_goal = assessment.get('coaching_goal') or {}
    tempo_goal = None
    if selected_goal.get('id') == GOAL_ID and selected_goal.get('selected_by') in ('user','owner_confirmation_20261115'):
        tempo_goal = validate_goal({k:selected_goal[k] for k in ('id','selected_by')})
    tempo_states = Counter()
    clocks = {(s.get('track_id'),s.get('source_seconds')) for s in samples.values()
              if s.get('view')=='side' and not s.get('reason')}
    duplicate = False
    for window in assessment.get('low_windows', []):
        if window.get('view') != 'side':
            continue
        frame, time, owner = (window.get(k) for k in ('anchor_frame_id','anchor_seconds','track_id'))
        if frame in seen:
            duplicate = True
            continue
        seen.add(frame)
        sample, evaluation = samples.get(frame, {}), evaluations.get(frame, {})
        depth = next((t for t in evaluation.get('topics', []) if t.get('id') == 'depth'), {})
        values = depth.get('values') or {}
        value, band = values.get('thigh_ground_deg'), values.get('sensitivity')
        owners.add(owner if type(owner) is int and owner > 0 else None)
        state = 'unknown'
        reason = None
        tempo_state = 'unknown'
        same_rep = (practice.get('version') == VERSION and type(owner) is int and owner > 0 and finite(time)
                and counts[frame] == 1 and window.get('id') == evaluation.get('window_id')
                and sample.get('track_id') == owner and sample.get('view') == evaluation.get('view') == 'side'
                and not sample.get('reason') and evaluation.get('time') == sample.get('source_seconds') == time
                and evaluation.get('reference_leg') == side and evaluation.get('complete_observed') is True)
        if same_rep:
            tempo_state = tempo_state_for_window(window,tempo_goal,clocks)
            angle = (evaluation.get('angle') or {}).get('internal_value')
            if finite(angle) and 0 <= angle <= 180:
                observations['knee_internal_deg'].append(angle)
            for topic in evaluation.get('topics', []):
                stamp = samples.get(topic.get('frame_id'), {})
                if (stamp.get('track_id') != owner or stamp.get('reason') or stamp.get('view') != 'side'
                        or not finite(topic.get('time')) or stamp.get('source_seconds') != topic['time']):
                    continue
                tv = topic.get('values') or {}
                if topic.get('id') == 'toe_travel' and finite(tv.get('at_low')):
                    observations['toe_at_low'].append(tv['at_low'])
                if topic.get('id') == 'tempo':
                    for key, phase in (('descent_seconds','下蹲'),('ascent_seconds','起身')):
                        duration = (tv.get(phase) or {}).get('seconds')
                        if finite(duration) and 0 <= duration <= 300:
                            observations[key].append(duration)
        if (same_rep and depth.get('time') == time and depth.get('frame_id') == frame
                and (evaluation.get('ground') or {}).get('status') == 'confirmed'):
            state = parallel_depth_state(value, band)
            if state == 'outside':
                lo, hi = band
                distances.append((min(abs(lo), abs(hi)) - tolerance, max(abs(lo), abs(hi)) - tolerance))
        if state == 'unknown':
            if practice.get('version') != VERSION or not evaluation:
                reason = '缺少当前口径的低位复核'
            elif evaluation.get('reference_leg') != side:
                reason = '这遍所测的腿与选定侧别不一致'
            elif evaluation.get('complete_observed') is not True:
                reason = '下蹲或回站的边界不完整'
            elif not same_rep or depth.get('time') != time or depth.get('frame_id') != frame:
                reason = '低位读数与原片时刻或人物未对齐'
            elif (evaluation.get('ground') or {}).get('status') != 'confirmed':
                reason = '低位地面方向未确认'
            else:
                reason = '缺少同帧的大腿倾角或取点扰动范围'
        states[state] += 1
        tempo_states[tempo_state] += 1
        details.append(dict(frame_id=frame, time=time, state=state,
                            reason=reason, tempo_state=tempo_state if tempo_goal else None,
                            angle=value if state != 'unknown' else None,
                            sensitivity=band if state != 'unknown' else None))
    total = len(details)
    readable = states['met'] + states['outside']
    metrics = (report.get('metric_definitions') or {}).get('knee_flexion_deg') or {}
    signature = (report.get('analysis_version'), practice.get('version'), metrics.get('definition'),
                 metrics.get('unit'), sampling_signature(report))
    source = (payload.get('source_identity') or {}).get('sha256')
    reason = None
    if duplicate or len(owners)>1 or None in owners:
        reason = '片段人物或重复计次需复核'
    elif readable < 2:
        reason = '所选侧少于两次可判断的完整低位'
    elif not all(signature):
        reason = '缺少可核对的指标版本或采样时钟'
    elif not isinstance(source,str) or not re.fullmatch(r'[0-9a-f]{64}',source):
        reason = '原片身份无法核对'
    return dict(total=total, readable=readable, met=states['met'], outside=states['outside'],
                boundary=states['boundary'], missing=states['unknown'], details=details,
                source=source, signature=signature, comparable=reason is None, eligibility_reason=reason,
                observations={k: dict(count=len(v), median=median(v) if v else None) for k,v in observations.items()},
                tempo_goal=dict(total=total,met=tempo_states['met'],readable=tempo_states['met']+tempo_states['outside'],
                               boundary=tempo_states['boundary'],missing=tempo_states['unknown']) if tempo_goal else None,
                other_goal=bool(selected_goal),
                gap=[median(v[0] for v in distances), median(v[1] for v in distances)]
                    if total and len(distances) == total else None)


def more_often(first, second):
    return first['met'] * second['total'] > (second['met'] + second['total'] - second['readable']) * first['total']


def frequency_change(earlier, later):
    if more_often(later, earlier):
        return 'up'
    if more_often(earlier, later):
        return 'down'
    if all(g['readable'] == g['total'] for g in (earlier,later)):
        return 'same'
    return 'uncertain'

def secondary_goal_compatible(candidate, fixed):
    if not candidate['other_goal'] and not fixed['other_goal']:
        return True
    new,old = candidate['tempo_goal'],fixed['tempo_goal']
    return bool(new and old and min(new['readable'],old['readable'])>=2
                and new['met'] * old['total'] >= (old['met'] + old['total'] - old['readable']) * new['total'])


def compare_groups(groups, reference_id):
    """Unknown repetitions may meet the target. Only strictly separated bounds distinguish groups."""
    eligible = [g for g in groups if g['comparable']]
    reason = ''
    winner = None
    basis = None
    replacements, changes = [], []
    goal_note = ''
    if len(eligible) < 2:
        reason = '至少两组要有一致的测量条件、可核对的录像来源，并各有两次可判断的完整动作。请检查测量侧、动作起止和低位地面。'
    elif len({g['source'] for g in eligible}) != len(eligible):
        reason = '所选记录含同一原片，请选择来自不同训练的录像。'
    elif len({tuple(g['signature']) for g in eligible}) != 1:
        reason = '所选组的采样或指标定义不同，请分别回看原读数。'
    elif len(eligible) < len(groups):
        reason = '有训练组的测量条件或可判断次数不足，请展开逐组依据。'
    else:
        fixed = next((g for g in eligible if g['id'] == reference_id), None)
        for g in eligible:
            others = [other for other in eligible if other is not g]
            if all(more_often(g, other) for other in others):
                winner, basis = g['id'], 'frequency'
                break
            if g['gap'] and all(other['gap'] and g['gap'][1] < other['gap'][0] for other in others):
                winner, basis = g['id'], 'closer'
                break
        if not winner:
            reason = '按这次可判读的片段，各组并列或差异尚难分清。'
        if fixed:
            better = [g for g in eligible if more_often(g,fixed) and secondary_goal_compatible(g,fixed)]
            replacements = [g['id'] for g in better if not any(more_often(other,g) for other in better)]
            if any(more_often(g,fixed) and not secondary_goal_compatible(g,fixed) for g in eligible):
                goal_note = '部分组更常达到平行深度，但附加节奏目标不同、可判次数不足，或节奏达标表现尚未保持。这些组仅展示分项结果。'
        for earlier,later in zip(groups,groups[1:]):
            change = frequency_change(earlier,later) if earlier['saved'] != later['saved'] else 'same_time'
            changes.append(dict(earlier=earlier['id'],later=later['id'],change=change))
    public = [{k: g[k] for k in ('id','saved','total','readable','met','outside','boundary','missing','details','comparable','eligibility_reason','observations','tempo_goal')}
              for g in groups]
    return dict(groups=public, reference_id=reference_id, candidate=winner, basis=basis,
                offer_replacement=bool(replacements), replacement_ids=replacements, changes=changes,
                reason=reason, goal_note=goal_note)
