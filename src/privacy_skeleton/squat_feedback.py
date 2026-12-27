"""Reconcile source-timed evidence and an explicitly selected practice goal.

No posture standard or cross-side coordinate fusion. Knee values remain the
original per-side values; a height return alone cannot prove a whole rep.
"""
import math

VERSION = 'squat-evidence-reconciliation-v1'
GOAL_VERSION = 'squat-controlled-descent-goal-v1'
GOAL_ID = 'controlled_descent_2s'
TEMPO_REFERENCE = 'REF-SQUAT-TEMPO-001'


def validate_goal(goal):
    if goal is None:
        return None
    if (not isinstance(goal, dict) or set(goal)-{'id', 'selected_by'} or
            goal.get('id') != GOAL_ID or
            goal.get('selected_by') not in ('user', 'owner_confirmation_20261115')):
        raise ValueError('invalid_squat_practice_goal')
    return {'id': GOAL_ID, 'target_seconds': 2., 'version': GOAL_VERSION,
            'selected_by': goal['selected_by'], 'meaning': 'optional_practice_goal_not_a_correctness_cutoff'}


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _chain(samples, side, window, lower, upper, thresholds):
    values = []
    for sample in samples:
        if (sample.get('view') != 'side' or sample.get('reason') or
                sample.get('track_id') != window['track_id'] or
                not lower <= sample['source_seconds'] <= upper):
            continue
        measure = sample.get('side_measurements', {}).get(side)
        if measure is None and sample.get('body_side') == side:
            measure = sample
        if measure is None or measure.get('reason'):
            continue
        flexion = measure.get('metrics', {}).get('knee_flexion_deg')
        if _number(flexion):
            values.append((sample['source_seconds'], flexion, sample['frame_id']))
    local = [v for v in values if window['start']-1e-6 <= v[0] <= window['end']+1e-6]
    if not local:
        return {'side': side, 'status': 'knee_observation_unavailable', 'start': None, 'peak': None, 'end': None}
    peak = max(local, key=lambda x: x[1])
    starts = [v for v in values if v[0] <= peak[0] and v[1] <= thresholds['extended']]
    ends = [v for v in values if v[0] >= peak[0] and v[1] <= thresholds['extended']]
    start = starts[-1] if starts else None
    end = ends[0] if ends else None
    # Never cross a missing interval merely because standing is seen elsewhere.
    def continuous(a, b):
        selected = [s for s in samples if a <= s['source_seconds'] <= b]
        if not selected:
            return False
        previous = None
        for sample in selected:
            m = sample.get('side_measurements', {}).get(side)
            if m is None and sample.get('body_side') == side:
                m = sample
            if (sample.get('reason') or sample.get('view') != 'side' or sample.get('track_id') != window['track_id'] or
                    not m or m.get('reason') or not _number(m.get('metrics', {}).get('knee_flexion_deg')) or
                    previous is not None and sample['source_seconds']-previous > .2+1e-9):
                return False
            previous = sample['source_seconds']
        return True
    if start is not None and not continuous(start[0], peak[0]): start = None
    if end is not None and not continuous(peak[0], end[0]): end = None
    excursion = peak[1]-min(start[1], end[1]) if start and end else None
    duration = end[0]-start[0] if start and end else None
    cycle = bool(start and end and peak[1] >= thresholds['bent'] and
        excursion >= thresholds['excursion'] and thresholds['min_seconds'] <= duration <= thresholds['max_seconds'])
    status = ('cycle_candidate' if cycle else 'start_not_observed' if not start and end else
              'end_not_observed' if start and not end else 'both_boundaries_unconfirmed' if not start and not end else
              'cycle_hypothesis_not_met')
    return {'side': side, 'status': status, 'start': start[0] if start else None,
            'peak': peak[0], 'end': end[0] if end else None,
            'peak_flexion_deg': peak[1], 'first_qualified_seconds': values[0][0],
            'first_qualified_flexion_deg': values[0][1],
            'descent_seconds': round(peak[0]-start[0], 6) if start else None,
            'complete_cycle_candidate': cycle, 'quality_verified': False}


def reconcile_windows(report, windows):
    samples = report.get('samples', [])
    parameters = report.get('engineering_segmentation', {})
    thresholds = {'extended': parameters.get('squat_extended_deg', 20),
        'bent': parameters.get('squat_bent_deg', 40),
        'excursion': parameters.get('squat_min_excursion_deg', 20),
        'min_seconds': parameters.get('squat_min_seconds', .4),
        'max_seconds': parameters.get('squat_max_seconds', 15)}
    for index, window in enumerate(windows):
        window['height_return_observed'] = window['complete_candidate']
        window['complete_candidate'] = False
        if window['view'] != 'side':
            window['completion_status'] = 'frontal_projection_only'
            window['completion_text'] = '正面投影片段；不按侧面膝角判据判断完整循环。'
            continue
        same = [w for w in windows if w['view'] == 'side' and w['track_id'] == window['track_id']]
        before = [w['anchor_seconds'] for w in same if w['anchor_seconds'] < window['anchor_seconds']]
        after = [w['anchor_seconds'] for w in same if w['anchor_seconds'] > window['anchor_seconds']]
        lower = max(before, default=window.get('observation_block_start', window['start']))
        upper = min(after, default=window.get('observation_block_end', window['end']))
        if window.get('height_partition'):
            lower, upper = max(lower, window['start']), min(upper, window['end'])
        chains = {side: _chain(samples, side, window, lower, upper, thresholds) for side in ('left', 'right')}
        for chain in chains.values():
            if chain.get('complete_cycle_candidate') and any(
                    e['track_id'] == window['track_id'] and e['start'] <= chain['peak'] <= e['end']
                    for e in report.get('excluded_squat_events', [])):
                chain.update(complete_cycle_candidate=False, status='observed_stepping')
        selected = chains.get(window.get('body_side'), {})
        window['height_window_start'] = window['start']
        window['height_window_end'] = window['end']
        if selected.get('end') is not None:
            window['end'] = max(window['end'], selected['end'])
        window['knee_chains'] = chains
        window['complete_candidate'] = bool(selected.get('complete_cycle_candidate'))
        window['completion_status'] = selected.get('status', 'selected_side_unavailable')
        text = {'observed_stepping': '这一段可见一脚支撑、另一脚迈出，髋部未明显下降，已排除迈步。',
            'cycle_candidate': '同一原选侧已观察到起始、下降和回站，形成完整循环候选。',
            'start_not_observed': '已观察到下蹲起身及回站；起始站立未确认，不计完整循环。',
            'end_not_observed': '已观察到下降；结束回站未确认，不计完整循环。',
            'both_boundaries_unconfirmed': '已观察到运动片段；起止站立均未确认。',
            'cycle_hypothesis_not_met': '有起止观测，但未满足原循环工程判据。'}
        window['completion_text'] = text.get(window['completion_status'], '原选侧缺少足够的膝角观测。')
        early_missing = [s for s in samples if s['source_seconds'] < selected.get('first_qualified_seconds', -1) and s.get('reason')]
        window['reconciliation'] = {'version': VERSION, 'same_selected_chain_required': True,
            'height_return_is_not_standing_confirmation': True,
            'early_missing_samples': len(early_missing), 'knee_thresholds_unchanged': thresholds,
            'side_boundary_disagreement': len({c['status'] for c in chains.values()}) > 1,
            'explanation': '起始观测缺失或两侧边界证据不同，不换侧凑完整次数；高度回升和完整循环分别记账。'}
    complete = sum(w['view'] == 'side' and w['complete_candidate'] for w in windows)
    return {'version': VERSION, 'legacy_knee_candidates_unchanged': report.get('candidate_cycles'),
        'side_motion_episodes': sum(w['view'] == 'side' for w in windows),
        'complete_selected_chain_candidates': complete,
        'complete_count_agrees_with_original': complete == report.get('candidate_cycles') if report.get('candidate_cycles') is not None else None,
        'frontal_projection_episodes': sum(w['view'] == 'front' for w in windows),
        'quality_verified': False}


def tempo_feedback(windows, goal):
    """Duration change relative to the user's goal, never a posture verdict."""
    if goal is None:
        return {'version': GOAL_VERSION, 'status': 'goal_not_selected', 'suggestions': []}
    suggestions, unavailable = [], []
    for window in windows:
        if window['view'] != 'side': continue
        chains = window.get('knee_chains', {})
        selected = chains.get(window.get('body_side'), {})
        durations = [c.get('descent_seconds') for c in chains.values()]
        if selected.get('start') is None or len(durations) != 2 or any(not _number(v) for v in durations):
            unavailable.append({'window_id': window['id'], 'reason': 'descent_start_not_confirmed_in_both_original_chains',
                'text': '下降起点证据不足，不能把已观察的半段当成完整下降来算该放慢多少。'})
            continue
        if any(h['start'] <= selected['peak'] <= h['end'] for h in window.get('hold_candidates', [])):
            unavailable.append({'window_id': window['id'], 'reason': 'numeric_peak_inside_low_hold_candidate',
                'text': '数值峰落在低位停留候选内；不能把停留时长算成下降来建议放慢，需先确认下降结束时刻。'})
            continue
        if abs(chains['left']['peak']-chains['right']['peak']) > .2+1e-9 or max(durations)-min(durations) > .2+1e-9:
            unavailable.append({'window_id': window['id'], 'reason': 'phase_timing_disagreement',
                'text': '两侧阶段时刻分歧超过当前工程门，先核对起点与低位，不输出调整量。'})
            continue
        low, high = min(durations), max(durations)
        target = goal['target_seconds']
        if high < target-.2:
            decision = 'try_slower_descent'
            text = (f'本次下降按两侧阶段观测约{low:.1f}–{high:.1f}秒，短于你选择的约{target:g}秒目标。'
                f'下次试着多用约{target-high:.1f}–{target-low:.1f}秒缓缓蹲下，数“一、二”，到最低点再站起。')
        elif low > target+.2:
            decision = 'no_need_to_slow_further'
            text = f'本次下降约{low:.1f}–{high:.1f}秒，已超过所选约{target:g}秒目标；这条目标不要求继续放慢，也不据此要求加快。'
        elif low <= target-.2 or high >= target+.2:
            decision = 'target_boundary'
            text = f'两侧下降用时 {low:.2f}–{high:.2f} 秒，触及所选节奏范围的边缘，先回看下降起点和转折。'
        else:
            decision = 'near_selected_goal'
            text = f'本次下降约{low:.1f}–{high:.1f}秒，与所选约{target:g}秒目标接近；下次先保持这个节奏。'
        suggestions.append({'rule_id': 'SQ-TEMPO-001', 'window_id': window['id'],
            'kind': 'selected_goal_adjustment', 'decision': decision, 'text': text,
            'start': selected['start'], 'end': selected['peak'],
            'observed_descent_seconds': {'min': low, 'max': high},
            'target_seconds': target, 'suggested_extra_seconds':
                {'min': round(target-high, 6), 'max': round(target-low, 6)} if decision == 'try_slower_descent' else None,
            'reference_ids': [TEMPO_REFERENCE], 'target_source': 'user_selected_practice_goal',
            'measurement_definition': 'Each original side: last observed extended candidate to its knee-flexion numeric peak; range is side-phase spread, not a confidence interval.',
            'limits': '时长依赖实验阶段判据；2秒为练习目标，不是统一合格线，不判断姿势错误或保证训练效果。',
            'posture_numeric_adjustment': None, 'independent_effectiveness_verified': False})
    return {'version': GOAL_VERSION, 'status': 'available' if suggestions else 'insufficient_phase_evidence',
            'goal': goal, 'all_repetitions': True, 'suggestions': suggestions, 'unavailable': unavailable,
            'tolerance_seconds': .2, 'tolerance_role': 'engineering_goal_feedback_band_not_clinical_error_bound'}
