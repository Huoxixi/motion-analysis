"""Source-timed squat evidence and selected practice-goal comparisons.

Separate derived observations leave legacy metrics/events/coordinates intact.
All temporal parameters are development hypotheses, not technique standards.
"""
from copy import deepcopy
import math

from .feet import qualified_foot
from .squat_feedback import reconcile_windows, tempo_feedback, validate_goal
from .squat_foot_feedback import foot_feedback, knowledge_catalog
from .squat_user_review import user_review
from .squat_depth_goal import depth_goal_feedback, LIBRARY as ANGLE_LIBRARY
from .squat_practice_evaluation import evaluate_practice
from .motion_front_cycles import front_projection_cycles, front_departure, front_return
from .squat_coaching_feedback import SOURCES as COACHING_SOURCES

VERSION = 'squat-evidence-assessment-v8'
OBSERVATION_VERSION = 'squat-native-observation-v1'
PARAMETERS = {'max_gap_seconds': .2, 'min_hip_excursion_image_height': .04,
              'low_band_image_height': .015, 'return_band_image_height': .02,
              'hold_max_speed_image_height_per_second': .06,
              'hold_min_seconds': .3, 'hold_min_samples': 3}
REFERENCES = {
    'REF-SQUAT-TEMPO-001': {'title': 'ACE：以受控慢速自重动作练习动作技能', 'url': 'https://www.acefitness.org/continuing-education/certified/september-2026/9193/body-weight-training-by-design-programming-for-every-fitness-goal/', 'version': 'Pete McCall; Certified September 2026; Movement Training/table; checked 2026-11-15; no universal 2-second cutoff'},
    'REF-VALUE-005': {'title': 'Kinovea：相机、平面与尺度测量条件', 'url': 'https://kinovea.readthedocs.io/en/latest/measurement/guidelines.html', 'version': '2025.1; Camera/Scene setup; checked 2026-11-15'},
    'REF-SQUAT-COACH-001': {'title': 'ACE：自重深蹲教学', 'url': 'https://www.acefitness.org/resources/everyone/exercise-library/135/bodyweight-squat/', 'version': 'Steps 1–6; checked 2026-11-15'},
    'REF-SQUAT-COACH-002': {'title': 'ACE：体型、站距与脚位的适用边界', 'url': 'https://www.acefitness.org/resources/pros/expert-articles/7356/how-to-squat-properly-body-type-breakdown-anatomy-considerations/', 'version': 'Matthew Cain; 2019-08-14; checked 2026-11-15'},
    'REF-MOTION-001': {'title': 'Lorenzetti等：站距及脚位研究（含勘误）', 'url': 'https://link.springer.com/article/10.1186/s13102-018-0103-7', 'correction_url': 'https://link.springer.com/article/10.1186/s13102-020-0160-6', 'version': '2018 + 2020 correction; checked 2026-11-15'},
    'REF-MOTION-SQUAT-001': {'title': 'Graber等：躯干与下肢指标条件', 'url': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10518215/', 'version': '2023; metric context only; checked 2026-11-15'},
    'REF-MOTION-SQUAT-002': {'title': 'Lui等：腰椎／骨盆测量分节', 'url': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5982040/', 'version': '2018; section 2.3.1; checked 2026-11-15'},
}
DEFINITIONS = {
    'heel_hip_ratio': {'label': '足跟中心距／髋中心距', 'unit': '倍',
        'definition': '等尺度图像中双足跟中心连线长度除以双髋中心连线长度；只作投影关系，不是实际合适宽度或合格区间'},
    'heel_shoulder_ratio': {'label': '足跟中心距／肩中心距', 'unit': '倍',
        'definition': '图像等尺度下两足跟中心连线长度除以双肩中心连线长度；不是厘米或适宜范围'},
    'left_foot_axis_deg': {'label': '左标记脚轴投影方向', 'unit': '度',
        'definition': '足跟至大／小脚趾中点，相对图像向下的有符号角；不是地面外展角或第二趾轴'},
    'right_foot_axis_deg': {'label': '右标记脚轴投影方向', 'unit': '度',
        'definition': '足跟至大／小脚趾中点，相对图像向下的有符号角；不是地面外展角或第二趾轴'},
    'hip_height_image': {'label': '髋中心高于踝中心的投影高度', 'unit': '画面高',
        'definition': '正面用双髋／双踝均值，侧面仅用原选侧髋／踝；差值除以画面高；不依赖足趾可测性'},
    'left_thigh_signed_deg': {'label': '左标记大腿相对画面水平', 'unit': '度',
        'definition': 'atan2(髋y－膝y, abs(髋x－膝x))；正值表示髋中心投影低于膝中心，不等于真实深度'},
    'right_thigh_signed_deg': {'label': '右标记大腿相对画面水平', 'unit': '度',
        'definition': 'atan2(髋y－膝y, abs(髋x－膝x))；正值表示髋中心投影低于膝中心，不等于真实深度'},
}


def capture_observation(rows, detected, width, height, owner):
    """Retain only current selected subject numerical evidence, never RGB."""
    out = {'version': OBSERVATION_VERSION, 'width': width, 'height': height,
           'reason': None, 'track_id': None, 'visibility_certified': False}
    if detected != 1 or len(rows) != 1:
        out['reason'] = 'no_unique_subject'
        return out
    row = rows[0]
    track = row.get('track_id')
    if row.get('observed') is not True or type(track) is not int or track <= 0 or (owner is not None and track != owner):
        out['reason'] = 'no_current_owned_observation'
        return out
    out.update(track_id=track, kpts_xy=deepcopy(row.get('kpts_xy', [])),
               joint_eligibility=deepcopy(row.get('joint_eligibility', [])),
               feet=deepcopy(row.get('feet', {})))
    return out


def _finite(v):
    return type(v) in (int, float) and math.isfinite(v)


def measure_observation(observation, view, side):
    values, missing = {}, {}
    out = {'values': values, 'unavailable': missing}
    if not isinstance(observation, dict) or observation.get('version') != OBSERVATION_VERSION:
        out['reason'] = 'native_observation_not_saved'
        return out
    if observation.get('reason'):
        out['reason'] = observation['reason']
        return out
    w, h = observation.get('width'), observation.get('height')
    if not all(_finite(v) and v > 0 for v in (w, h)):
        out['reason'] = 'invalid_image_dimensions'
        return out
    if view not in ('front', 'side'):
        out['reason'] = 'view_not_assigned'
        return out
    xy, flags = observation.get('kpts_xy', []), observation.get('joint_eligibility', [])

    def body(index):
        if index >= len(xy) or index >= len(flags) or flags[index] is not True:
            return None
        p = xy[index]
        return (p[0]*w, p[1]*h) if isinstance(p, list) and len(p) == 2 and all(_finite(v) and 0 < v < 1 for v in p) else None

    def foot(label, index):
        f = observation.get('feet', {}).get(label)
        geometry = qualified_foot(f, 1, 1)
        if geometry is None or not geometry[1][index]:
            return None
        # qualification mask only: never consume qualified_foot's rounded pixels.
        p = f['kpts_xy'][index]
        return p[0]*w, p[1]*h

    def put(key, value, reason='missing_or_unqualified_joint'):
        if value is None:
            missing[key] = reason
        else:
            values[key] = round(value, 6)

    heels = [foot(label, 3) for label in ('left', 'right')]
    hips = [body(i) for i in (11, 12)]
    ankles = [body(i) for i in (15, 16)]
    if view == 'front':
        shoulders = [body(i) for i in (5, 6)]
        denom = math.dist(*shoulders) if all(p is not None for p in shoulders) else 0
        put('heel_shoulder_ratio', math.dist(*heels)/denom if all(p is not None for p in heels) and denom > 1 else None)
        hip_width = math.dist(*hips) if all(p is not None for p in hips) else 0
        put('heel_hip_ratio', math.dist(*heels)/hip_width if all(p is not None for p in heels) and hip_width > 1 else None)
        for label in ('left', 'right'):
            heel, big, small = [foot(label, i) for i in (3, 1, 2)]
            value = None
            if all(p is not None for p in (heel, big, small)):
                dx, dy = (big[0]+small[0])/2-heel[0], (big[1]+small[1])/2-heel[1]
                if math.hypot(dx, dy) > 1:
                    value = math.degrees(math.atan2(dx, dy))
            put(label+'_foot_axis_deg', value)
        put('hip_height_image', (sum(p[1] for p in ankles)-sum(p[1] for p in hips))/(2*h)
            if all(p is not None for p in ankles+hips) else None)
    else:
        index = {'left': 0, 'right': 1}.get(side)
        put('hip_height_image', (ankles[index][1]-hips[index][1])/h
            if index is not None and ankles[index] is not None and hips[index] is not None else None,
            'selected_side_or_hip_ankle_unavailable')
        for label, hip, knee in (('left', body(11), body(13)), ('right', body(12), body(14))):
            value = None
            if hip is not None and knee is not None and math.dist(hip, knee) > 1:
                value = math.degrees(math.atan2(hip[1]-knee[1], abs(hip[0]-knee[0])))
            put(label+'_thigh_signed_deg', value)
    out['reason'] = None
    return out


def _blocks(observations):
    blocks, current = [], []
    for item in observations:
        valid = not item.get('reason') and _finite(item['values'].get('hip_height_image'))
        changed = current and (item['source_seconds']-current[-1]['source_seconds'] <= 0 or
            item['source_seconds']-current[-1]['source_seconds'] > PARAMETERS['max_gap_seconds'] or
            any(item.get(k) != current[-1].get(k) for k in ('view', 'body_side', 'track_id')))
        if not valid or changed:
            if current:
                blocks.append(current)
            current = []
        if valid:
            current.append(item)
    if current:
        blocks.append(current)
    return blocks


def _excursions(block):
    """Pelvis image-height candidates for front view; not legacy rep counts."""
    if len(block) < 3:
        return []
    start = low = block[0]
    windows = []
    for item in block[1:]:
        height = item['values']['hip_height_image']
        if height < low['values']['hip_height_image']:
            low = item
        excursion = start['values']['hip_height_image']-low['values']['hip_height_image']
        if excursion >= PARAMETERS['min_hip_excursion_image_height'] and height >= start['values']['hip_height_image']-PARAMETERS['return_band_image_height']:
            windows.append((start['source_seconds'], item['source_seconds'], True))
            start = low = item
        elif height > start['values']['hip_height_image']:
            start = low = item
    if start['values']['hip_height_image']-low['values']['hip_height_image'] >= PARAMETERS['min_hip_excursion_image_height']:
        windows.append((start['source_seconds'], block[-1]['source_seconds'], False))
    return windows


def _window(subset, event, complete):
    low = min(subset, key=lambda x: x['values']['hip_height_image'])
    minimum = low['values']['hip_height_image']
    holds, run = [], []

    def flush():
        if len(run) >= PARAMETERS['hold_min_samples'] and run[-1]['source_seconds']-run[0]['source_seconds'] >= PARAMETERS['hold_min_seconds']-1e-9:
            holds.append({'start': run[0]['source_seconds'], 'end': run[-1]['source_seconds'],
                'observed_seconds': round(run[-1]['source_seconds']-run[0]['source_seconds'], 6),
                'sample_count': len(run), 'quality_verified': False})

    for item in subset:
        near = item['values']['hip_height_image'] <= minimum+PARAMETERS['low_band_image_height']
        if run:
            dt = item['source_seconds']-run[-1]['source_seconds']
            speed = abs(item['values']['hip_height_image']-run[-1]['values']['hip_height_image'])/dt
            if not near or speed > PARAMETERS['hold_max_speed_image_height_per_second']:
                flush(); run = []
        if near:
            run.append(item)
    flush()
    return {'view': low['view'], 'body_side': low.get('body_side'),
        'track_id': low['track_id'], 'start': subset[0]['source_seconds'],
        'end': subset[-1]['source_seconds'], 'anchor_seconds': low['source_seconds'],
        'anchor_frame_id': low['frame_id'], 'hip_height_image': minimum,
        'complete_candidate': complete, 'legacy_numeric_peak_seconds': event.get('peak') if event else None,
        'hold_candidates': holds, 'quality_verified': False,
        'interpretation': '髋踝投影高度的低位候选；停留为连续观测候选，不认证真实最低或姿势标准'}


def low_windows(observations, events, excluded_steps=()):
    windows = []
    for block in _blocks(observations):
        if block[0]['view'] == 'side':
            relevant = [e for e in events if e.get('kind') == 'squat_cycle_candidate' and
                        e['start'] >= block[0]['source_seconds']-1e-6 and e['end'] <= block[-1]['source_seconds']+1e-6]
            excluded_in_block = [e for e in excluded_steps if e['track_id'] == block[0]['track_id']
                                 and e['end'] >= block[0]['source_seconds'] and e['start'] <= block[-1]['source_seconds']]
            excursions = []
            for a, b, returned in _excursions(block):
                subset = [x for x in block if a <= x['source_seconds'] <= b]
                if len(subset) >= 3:
                    low = min(subset, key=lambda x: x['values']['hip_height_image'])['source_seconds']
                    excursions.append((a, b, returned, low))
            spans = []
            for event in relevant:
                start, end = event['start'], event['end']
                inside = [(a, b, returned) for a, b, returned, low in excursions
                          if returned and start < low < end]
                if len(inside) > 1:
                    spans.extend((max(a, start), min(b, end), returned, None, True)
                                 for a, b, returned in inside)
                else:
                    spans.append((start, end, True, event, False))
            spans.extend((a, b, returned, None, bool(relevant))
                         for a, b, returned, low in excursions
                         if not any(e['start'] <= low <= e['end'] for e in relevant))
            spans.sort(key=lambda span: span[0])
        else:
            spans = [(a, b, complete, None, False) for a, b, complete in _excursions(block)]
        for pos, (a, b, complete, event, height_partition) in enumerate(spans):
            subset = [x for x in block if a-1e-6 <= x['source_seconds'] <= b+1e-6]
            if len(subset) >= 3:
                window = _window(subset, event, complete)
                if window['view'] == 'front':
                    departure = front_departure(subset)
                    if departure:
                        window['standing_start'] = window['start']
                        window['start'] = subset[departure]['source_seconds']
                        window['start_frame_id'] = subset[departure]['frame_id']
                    next_start = spans[pos+1][0] if pos+1 < len(spans) else block[-1]['source_seconds']
                    front_return(window, block, next_start)
                if (block[0]['view'] == 'side' and not event and any(
                        e['start'] <= window['anchor_seconds'] <= e['end'] or
                        a <= e['peak'] <= b for e in excluded_in_block)):
                    continue
                window.update(observation_block_start=block[0]['source_seconds'],
                              observation_block_end=block[-1]['source_seconds'])
                if height_partition:
                    window['height_partition'] = True
                windows.append(window)
    for i, item in enumerate(windows):
        item['id'] = f'low-{i+1}'
    return windows


def _summary(observations, key, view):
    valid = [x for x in observations if x['view'] == view and not x.get('reason') and _finite(x['values'].get(key))]
    total = sum(x['view'] == view for x in observations)
    return {'count': len(valid), 'missing': total-len(valid),
            'min': min((x['values'][key] for x in valid), default=None),
            'max': max((x['values'][key] for x in valid), default=None)}


def assess_squat(report, *, native_observations=None, coaching_goal=None):
    """Derive a standalone assessment; do not mutate the original report."""
    if report.get('config', {}).get('task') != 'bodyweight_squat':
        return None
    observations = []
    for sample in report.get('samples', []):
        native = (native_observations or {}).get(sample['frame_id'], sample.get('squat_observation'))
        measured = measure_observation(native, sample.get('view'), sample.get('body_side'))
        if sample.get('reason'):
            measured = {'values': {}, 'unavailable': {}, 'reason': sample['reason']}
        observations.append({'frame_id': sample['frame_id'], 'source_seconds': sample['source_seconds'],
            'view': sample.get('view'), 'body_side': sample.get('body_side'),
            'track_id': sample.get('track_id'), **measured,
            'native_evidence': deepcopy(native)})
    windows = low_windows(observations, report.get('events', []), report.get('excluded_squat_events', []))
    reconciliation = reconcile_windows(report, windows)
    goal = validate_goal(coaching_goal)
    feedback = tempo_feedback(windows, goal)
    feet_feedback = foot_feedback(observations, windows)
    # Image facts do not establish a posture error. Keep historical trial rules
    # readable, but never publish their trial text as a correction.
    feet_feedback['observed_facts'] = [{k: deepcopy(c[k]) for k in (
        'rule_id', 'fact', 'evidence_frame_id', 'evidence_seconds', 'reference_ids')}
        for c in feet_feedback['recommendations']]
    feet_feedback['recommendations'] = []
    feet_feedback['status'] = 'facts_only_no_validated_correction'
    feet_feedback['next_observation'] = '保留本次脚位事实；尚未确认动作错误，不要求改变脚距或脚尖。'
    items = []

    def item(identifier, label, view, keys, limitation, references, next_text):
        stats = {key: _summary(observations, key, view) for key in keys}
        available = bool(stats) and any(s['count'] > 0 for s in stats.values())
        complete = bool(stats) and all(s['count'] > 0 for s in stats.values())
        focus = next((w['anchor_seconds'] for w in windows if w['view'] == view), None)
        candidates = [x for x in observations if x['view'] == view and not x.get('reason') and any(k in x['values'] for k in keys)]
        anchor = min(candidates, key=lambda x: abs(x['source_seconds']-focus)) if focus is not None and candidates else next(iter(candidates), None)
        items.append({'item_id': identifier, 'label': label, 'view': view,
            'decision': 'descriptive_only' if complete else 'partial_evidence' if available else 'insufficient_evidence',
            'fact_available': available, 'summary': stats,
            'evidence_seconds': anchor['source_seconds'] if anchor else None,
            'evidence_frame_id': anchor['frame_id'] if anchor else None,
            'observed_values': {k: anchor['values'].get(k) for k in keys} if anchor else {},
            'limitation': limitation, 'reference_ids': references,
            'reference_applicability': 'qualitative_context_only_not_a_validated_decision_rule',
            'suggestion': None, 'next_observation': next_text,
            'numeric_adjustment': None, 'quality_verified': False})

    item('SQ-FRONT-001', '双脚间距', 'front', ['heel_shoulder_ratio'],
         '这是投影比例；无适用且已验证的站距目标，不能判过宽／过窄或给厘米调整。',
         ['REF-SQUAT-COACH-001', 'REF-MOTION-001', 'REF-VALUE-005'],
         '若要比较站距，保持同一正面机位并让双足跟和双肩清楚入画；先确认本次观测。')
    item('SQ-FRONT-002', '左右脚尖方向', 'front', ['left_foot_axis_deg', 'right_foot_axis_deg'],
         '左右为模型标记。图像脚轴不是地面外展角；没有地面参照与独立验证，不建议旋转几度。',
         ['REF-SQUAT-COACH-001', 'REF-MOTION-001', 'REF-VALUE-005'],
         '回看两侧足跟和前足是否清楚；若要判断真实脚尖方向，还需相机／地面条件。')
    for cue in feet_feedback['recommendations']:
        identifier = 'SQ-FRONT-001' if cue['rule_id']=='SQ-FOOT-WIDTH-001' else 'SQ-FRONT-002'
        entry = next(x for x in items if x['item_id']==identifier)
        entry.update(decision='instruction_available',suggestion=cue['text'],
            reference_applicability='image_evidence_matched_instruction_not_pose_verdict',
            next_observation=cue['conditions'])
    item('SQ-SIDE-001', '下蹲深度', 'side', ['left_thigh_signed_deg', 'right_thigh_signed_deg'],
         '大腿相对画面水平只是双侧投影；未核实际同侧、机位和适用深度目标，不要求继续下蹲。',
         ['REF-SQUAT-COACH-001', 'REF-VALUE-005'],
         '先回看侧面低位及起身，确认髋膝中心和机位；不追求某个膝角数字。')
    # Existing trunk values are reported in the original per-side tables, never reinterpreted as lumbar shape.
    trunk = [s for s in report.get('samples', []) if s.get('view') == 'side' and not s.get('reason') and _finite(s.get('metrics', {}).get('trunk_tilt_deg'))]
    items.append({'item_id': 'SQ-SIDE-002', 'label': '躯干控制', 'view': 'side',
        'decision': 'descriptive_only' if trunk else 'insufficient_evidence',
        'fact_available': bool(trunk), 'evidence_seconds': trunk[0]['source_seconds'] if trunk else None,
        'observed_values': {}, 'summary': {}, 'reference_ids': ['REF-MOTION-SQUAT-001', 'REF-SQUAT-COACH-002'],
        'reference_applicability': 'no_validated_control_rule', 'suggestion': None, 'numeric_adjustment': None,
        'limitation': '原双侧表保留肩髋线倾角；前倾不等于腰弯，也不能据此判断控制是否合适。',
        'next_observation': '按原双侧曲线回看躯干变化，不以更竖直作为通用目标。', 'quality_verified': False})
    items.append({'item_id': 'SQ-SIDE-003', 'label': '腰背姿态', 'view': 'side',
        'decision': 'insufficient_evidence', 'fact_available': False, 'evidence_seconds': None,
        'observed_values': {}, 'summary': {}, 'reference_ids': ['REF-MOTION-SQUAT-002'],
        'reference_applicability': 'required_lumbar_observation_unavailable', 'suggestion': None,
        'numeric_adjustment': None, 'limitation': '当前骨架没有独立腰椎／骨盆姿态测量，不能判断腰背是否应挺直。',
        'next_observation': '该项保持待判断，不影响脚距、脚轴和阶段的已得描述。', 'quality_verified': False})
    phase = {'item_id': 'SQ-PHASE-001', 'label': '低位与实际停留', 'decision': 'descriptive_only' if windows else 'insufficient_evidence',
        'fact_available': bool(windows), 'evidence_seconds': windows[0]['anchor_seconds'] if windows else None,
        'limitation': '低位与停留均为待回看候选；数值峰、低位投影与停留各自记录，不强迫重合。',
        'reference_ids': ['REF-VALUE-005'], 'reference_applicability': 'engineering_temporal_hypothesis_only',
        'suggestion': None, 'numeric_adjustment': None, 'quality_verified': False}
    result = {'version': VERSION, 'status': 'descriptive_research', 'quality_verified': False,
        'original_inference': {'app_revision': report.get('app_revision'), 'analysis_version': report.get('analysis_version')},
        'coordinate_policy': 'original_current_observations_no_filling_freezing_smoothing_or_side_stitching',
        'parameters': deepcopy(PARAMETERS), 'definitions': deepcopy(DEFINITIONS),
        'references': {**deepcopy(REFERENCES),**knowledge_catalog()['sources']}, 'reference_status': 'instructional_context_no_universal_pose_prescription',
        'observations': observations, 'low_windows': windows, 'items': [phase]+items,
        'front_projection_cycles': front_projection_cycles(observations, low_windows),
        'reconciliation': reconciliation, 'coaching_goal': goal, 'goal_feedback': feedback,
        'goal_feedback_enabled': goal is not None,
        'foot_feedback': feet_feedback,
        'corrections': [],
        'correction_policy': 'validated_applicable_rule_and_verified_error_evidence_required',
        'automatic_correctness_enabled': False, 'numeric_prescriptions_enabled': False,
        'contains_source_pixels': False,
        'limits': ['原生坐标的模型资格不是实际可见性认证。', '未加载新权重或生成新姿态；新派生版本不改变原推理身份。']}

    result['depth_goal_feedback'] = depth_goal_feedback(report, windows)
    result['references'].update(deepcopy(ANGLE_LIBRARY['sources']))
    result['references'].update(deepcopy(COACHING_SOURCES))
    result['user_summary'] = user_review(report, result)
    result['practice_evaluation'] = evaluate_practice(report, result)
    return result
