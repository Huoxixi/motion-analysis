"""Automatic, source-conditioned foot setup cues; no universal pose cutoffs.

Image relations support a practice cue, not a centimeter/ground-angle verdict.
The model never certifies visibility, comfort, load or knee-to-second-toe tracking.
"""
from copy import deepcopy
import json
import math

from .paths import project_path
from .feet import qualified_foot

VERSION = 'squat-front-foot-feedback-v2'
MAX_GAP = .2
MIN_SAMPLES = 3
MIN_SECONDS = .2
_PATH = project_path('configs/squat-foot-knowledge.json')
if _PATH.stat().st_size > 65536:
    raise ValueError('foot_knowledge_too_large')
_KNOWLEDGE = json.loads(_PATH.read_text(encoding='utf-8'))


def knowledge_catalog():
    return deepcopy(_KNOWLEDGE)


def _foot_direction(item, side):
    native = item.get('native_evidence') or {}
    feet = native.get('feet', {})
    foot = feet.get(side)
    geometry = qualified_foot(foot, 1, 1)
    if geometry is None or not all(geometry[1][i] for i in (1, 2, 3)):
        return None
    points, flags = native.get('kpts_xy', []), native.get('joint_eligibility', [])
    if len(points) != 17 or len(flags) != 17 or not flags[11] or not flags[12]:
        return None
    if any(len(points[i])!=2 or any(type(v) not in (int,float) or not math.isfinite(v) or not 0<v<1 for v in points[i]) for i in (11,12)):
        return None
    hip_x = (points[11][0]+points[12][0])/2
    heel, big, small = [foot['kpts_xy'][i] for i in (3, 1, 2)]
    dx, dy = (big[0]+small[0])/2-heel[0], (big[1]+small[1])/2-heel[1]
    if (dy <= 0 or math.hypot(dx*native['width'], dy*native['height']) <= 1 or
            heel[0] == hip_x):
        return None
    # Image order, not a guessed anatomical side. Horizontal mirror invariant.
    outward = dx*(heel[0]-hip_x)
    return 'outward_image' if outward > 0 else 'inward_image' if outward < 0 else 'forward_image'


def _blocks(observations):
    blocks, current = [], []
    for item in observations:
        valid = item.get('view') == 'front' and not item.get('reason') and item.get('native_evidence') is not None
        changed = current and (item['source_seconds']<=current[-1]['source_seconds'] or
                               item['source_seconds']-current[-1]['source_seconds'] > MAX_GAP+1e-9 or
                               item.get('track_id') != current[-1].get('track_id'))
        if not valid or changed:
            if current: blocks.append(current)
            current = []
        if valid: current.append(item)
    if current: blocks.append(current)
    return blocks


def _supported(items):
    return (len(items) >= MIN_SAMPLES and items[-1]['source_seconds']-items[0]['source_seconds'] >= MIN_SECONDS-1e-9 and
            all(0<b['source_seconds']-a['source_seconds']<=MAX_GAP+1e-9 for a,b in zip(items,items[1:])))


def observed_heading(samples):
    """Per-window image directions; independent of the historical trial goal."""
    result={'outward_sides':[], 'inward_sides':[]}
    for side in ('left','right'):
        votes=[(s,_foot_direction({'native_evidence':s.get('squat_observation') or {}} ,side))
               for s in samples if s.get('view')=='front' and not s.get('reason')]
        valid=[(s,v) for s,v in votes if v is not None]
        if len({s.get('track_id') for s,_ in valid})!=1 or not _supported([s for s,_ in valid]):
            continue
        labels={v for _,v in valid}
        for key,status in [('outward_sides','outward_image'),('inward_sides','inward_image')]:
            if labels=={status}:result[key].append(side)
    return result


def foot_feedback(observations, windows):
    result = {'version': VERSION, 'knowledge_version': _KNOWLEDGE['version'],
        'mode': 'automatic_qualitative_instruction_not_posture_rating',
        'policy': _KNOWLEDGE['default_policy'], 'practice_goal': deepcopy(_KNOWLEDGE.get('practice_goal')), 'catalog': knowledge_catalog(),
        'recommendations': [], 'unavailable': [], 'evidence': [],
        'automatic_posture_rating': False, 'physical_stance_cm': None,
        'true_ground_foot_heading_deg': None, 'human_correction_required': False,
        'limits': '模型投影不是实际地面角、合适脚距或第二趾对齐认证；足底受力和稳定不能从这些点确认。',
        'independent_effectiveness_verified': False}
    blocks = _blocks(observations)
    if not blocks:
        return {**result, 'status': 'no_qualified_frontal_observation',
            'unavailable': [{'item':'front','text':'本段没有可用正面足部证据；不据侧面值给脚距／脚向建议。'}]}
    selected = None; window = None
    for candidate in windows:
        if candidate['view'] != 'front': continue
        block = next((b for b in blocks if b[0]['source_seconds'] <= candidate['anchor_seconds'] <= b[-1]['source_seconds']), None)
        if block:
            subset = [x for x in block if candidate['start'] <= x['source_seconds'] <= candidate['end']]
            if _supported(subset): selected, window = subset, candidate; break
    if selected is None:
        selected = next((b for b in blocks if _supported(b)), None)
    if not selected:
        return {**result,'status':'insufficient_continuous_front_evidence',
            'unavailable':[{'item':'front','text':'正面证据太短或中断；先保留现有结果，不猜脚位问题。'}]}
    anchor = min(selected, key=lambda x:abs(x['source_seconds']-window['anchor_seconds'])) if window else selected[0]
    start, end = selected[0]['source_seconds'], selected[-1]['source_seconds']

    def recommendation(identifier, label, decision, fact, action, references, evidence):
        result['recommendations'].append({'rule_id': identifier, 'label': label,
            'decision': decision, 'fact': fact, 'text': action,
            'evidence_start_seconds':start,'evidence_end_seconds':end,
            'evidence_seconds':anchor['source_seconds'],'evidence_frame_id':anchor['frame_id'],
            'reference_ids':references,'reference_role':'teaching_cue_plus_model_image_evidence',
            'evidence':evidence,'numeric_adjustment':None,'posture_verdict':None,
            'conditions':'观察膝盖是否顺鞋头方向、脚掌是否放稳；并未由模型确认这些条件已满足。'})

    width = [x for x in selected if 'heel_shoulder_ratio' in x['values']]
    if _supported(width):
        ratios = [x['values']['heel_shoulder_ratio'] for x in width]
        relation = 'wider_image' if min(ratios) > 1 else 'narrower_image' if max(ratios) < 1 else 'mixed_image'
        facts = {'wider_image':'画面中双脚已分开，脚跟间距超过肩部投影宽度；这不能判断是否过宽。',
            'narrower_image':'这段正面画面里，双脚摆得比较集中，脚跟间距比肩部投影宽度小。',
            'mixed_image':'动作中脚距与肩部的画面关系有变化，这次不确定该向哪边调整。'}
        actions = {'wider_image':'本次目标是肩宽附近到稍宽。这次先保持脚距。一次只改脚距，让膝盖大致顺脚尖方向运动。',
            'narrower_image':'按本次肩宽附近到稍宽的练习目标，下次起始站立时可试着把双脚小幅分开，再缓缓下蹲；注意脚掌放稳、膝盖顺脚尖。一次只试脚距，不根据这张画面追厘米数。',
            'mixed_image':'下次先站好，把双脚摆到肩宽附近或稍宽再缓缓下蹲；这次不指定必须加宽还是收窄。先放稳双脚，不同时改变脚尖方向。'}
        recommendation('SQ-FOOT-WIDTH-001','脚距：试到肩宽附近或稍宽',relation,
            facts[relation],actions[relation],['REF-SQUAT-FOOT-001','REF-SQUAT-COACH-002'],
            {'basis':'model_heel_distance_vs_shoulder_projection','relation':relation,
             'samples':len(width),'ratio_min':min(ratios),'ratio_max':max(ratios)})
    else:
        result['unavailable'].append({'item':'width','text':'双脚或肩部没有看清，这次不指定加宽或收窄；其他可用提示保留。'})

    directions = {}
    for side in ('left','right'):
        votes = [(x,_foot_direction(x,side)) for x in selected]
        valid = [(x,v) for x,v in votes if v is not None]
        labels = {v for _,v in valid}
        directions[side] = {'status':next(iter(labels)) if len(labels)==1 and _supported([x for x,_ in valid]) else 'uncertain_image',
                            'samples':len(valid),'missing':len(selected)-len(valid)}
    outward = [s for s,v in directions.items() if v['status']=='outward_image']
    forward = [s for s,v in directions.items() if v['status']=='forward_image']
    if outward:
        text = '左右两侧' if len(outward)==2 else ('左标记一侧' if outward[0]=='left' else '右标记一侧')
        fact = f'{text}的脚尖在画面里有向外展开的趋势；这不是实际地面角度，也没有确认膝足已对齐。'
        action = '按本次脚尖朝前的练习目标，下次先把脚尖轻轻往前收一点，再慢慢下蹲，让膝盖大致顺脚尖方向运动；不硬扭到完全笔直。一次只试脚尖方向，不同时改脚距，感觉不适或不稳就不继续收。'
        if len(outward)==1:
            fact += '另一侧证据或趋势不足，不由这一侧推断另一侧。'
            action = '上述试调只针对看清的一侧；另一侧不据此转脚。'+action
        decision = 'try_selected_forward_goal'
    elif forward:
        fact = '部分脚轴在画面中接近前向；这不是实际地面角度认证。'
        action = '这一侧的画面趋势接近本次朝前目标。保持当前脚向，让膝盖顺着脚尖方向缓缓下蹲，不必再向内收。'
        decision = 'retain_comfortable_forward_tendency'
    elif any(v['status']=='inward_image' for v in directions.values()):
        fact = '画面中有脚尖朝内的趋势；不能据此诊断真实足内扣。'
        action = '下次先将脚尖摆向前方，再缓缓下蹲，让膝盖大致顺脚尖方向运动；不继续往内收。一次只试脚尖方向，不按图像角度硬扭。'
        decision = 'try_comfortable_natural_direction'
    else:
        fact = '这段鞋头方向的证据不一致，不能把画面波动当成真实转脚。'
        action = '这次不指定向内或向外转脚。下次先按本次朝前目标摆稳双脚，缓缓下蹲并观察膝盖是否顺脚尖方向运动，不追固定角度。'
        decision = 'do_not_force_heading_change'
    if any(v['samples'] >= MIN_SAMPLES for v in directions.values()):
        recommendation('SQ-FOOT-HEADING-001','脚尖：按朝前目标小幅试调',decision,fact,action,
            ['REF-SQUAT-COACH-002','REF-SQUAT-COACH-001','REF-SQUAT-FOOT-001'],
            {'basis':'per_foot_model_image_direction_relative_to_hip_midline','sides':directions})
    else:
        result['unavailable'].append({'item':'heading','text':'脚跟或鞋头没有看清，这次不指定转脚；其余提示仍可查看。'})
    result['evidence'] = [{'start':start,'end':end,'anchor_seconds':anchor['source_seconds'],
        'anchor_frame_id':anchor['frame_id'],'view':'front','model_visibility_certified':False}]
    result['status'] = 'instruction_available' if result['recommendations'] else 'insufficient_foot_evidence'
    result['next_observation'] = '下一遍以肩宽附近到稍宽、脚尖朝前作为起始练习目标；一次只试脚距或脚尖中的一项，留意脚掌是否放稳、膝盖是否顺着鞋头。'
    return result
