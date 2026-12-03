"""Source-timed coaching cases; observation flags are not posture certification.

Thresholds are project review settings. No clinical, force, toe-yaw or true-3D
verdict is inferred from these image points. See the source/rule survey.
"""
import math

VERSION = 'squat-coaching-cases-v3'
SOURCES = {
    'REF-MOTION-001': {'title':'Lorenzetti 等：站距、脚向与深蹲运动学（2018，含2020勘误）',
        'url':'https://doi.org/10.1186/s13102-018-0103-7'},
    'REF-MOTION-SQUAT-004': {'title':'Demers 等：站距、体段比例与关节活动（2018）',
        'url':'https://pubmed.ncbi.nlm.nih.gov/29997725/'},
}


def finite(v):
    return type(v) in (int, float) and math.isfinite(v)


def coaching_cases(e, rows):
    items = []

    def add(rule, state, fact, cue, metric=None, value=None, refs=None):
        items.append(dict(rule_id=rule, status=state, text=fact, cue=cue,
                          metric=metric, value=value, frame_id=e['frame_id'], time=e['time'],
                          reference_ids=refs or ['REF-SQUAT-COACH-001']))

    dimensions = {d['id']: d for d in e.get('dimensions', [])}
    if e['view'] == 'front':
        path = e.get('front_path')
        if path and path['continuous']:
            side = '左' if e['reference_leg'] == 'left' else '右'
            limb = f'{side}膝相对{side}踝'
            inward, outward = path['inward'], path['outward']
            peak = max((inward, outward), key=lambda p: abs(p['value']))
            if inward['value'] > 5 and outward['value'] < -5:
                rule, fact = 'FRONT-VARIABLE', f'{limb}在画面中向内、向外都有移动'
                cue = (f"相对本段起点，{inward['time']:.2f} 秒向内 {inward['value']:.1f}%，"
                       f"{outward['time']:.2f} 秒向外 {-outward['value']:.1f}%，均按起始肩宽计算。")
            elif abs(peak['value']) > 5:
                direction = '向内' if peak['value'] > 0 else '向外'
                rule = 'FRONT-INWARD' if peak['value'] > 0 else 'FRONT-OUTWARD'
                fact = f'{limb}在画面中{direction}移动'
                cue = f"相对本段起点，最大变化为起始肩宽的 {abs(peak['value']):.1f}%。回看该时刻前后，观察同侧膝与鞋头的走向。"
            else:
                rule, fact = 'FRONT-STEADY', f'{limb}的画面横距变化较小'
                cue = f"从本段起点到低位，最大变化为起始肩宽的 {abs(peak['value']):.1f}%。"
            status = 'positive' if rule == 'FRONT-STEADY' and not path['scale_sensitive'] else 'observation'
            if path['scale_sensitive']:
                cue += ' 这段画面肩宽变化影响比较，下一遍可用同一正面机位复测。'
            elif status == 'positive':
                cue += ' 这段横向轨迹保持得好。'
            add(rule, status, fact, cue, 'knee_path_peak', peak['value'], ['REF-MOTION-001'])
            items[-1].update(time=peak['time'], frame_id=peak['frame_id'])
        foot = e.get('foot_heading') or {}
        for key, heading, rule in [('outward_sides','朝外','FOOT-OUTWARD'), ('inward_sides','朝内','FOOT-INWARD')]:
            sides = foot.get(key) or []
            if sides:
                label = '双脚' if len(sides) == 2 else '左脚' if sides[0] == 'left' else '右脚'
                add(rule, 'observation', f'{label}鞋头在画面中{heading}',
                    '下一遍可以保持这次的站距，同机位比较脚尖方向。', refs=['REF-MOTION-001'])
        if not items:
            add('FRONT-CAPTURE', 'check', '这次先看正面站姿',
                '下一遍把髋、膝和完整鞋头一起拍进画面，保留起始站立，便于核对膝足轨迹。')
    else:
        g = e.get('joint_geometry') or {}
        if ((e.get('ground') or {}).get('status') == 'confirmed' and
                g.get('conventional_side_geometry') is True and finite(g.get('thigh_above_parallel_deg'))):
            a = g['thigh_above_parallel_deg']
            band = g.get('thigh_sensitivity_deg')
            if e.get('depth_goal') != 'parallel' or not e.get('complete_observed') or not band:
                add('SIDE-DEPTH', 'observation', f'这帧大腿相对地面约 {a:+.1f}°',
                    '0° 表示大腿平行地面。' + ('本次只记录幅度。' if e.get('depth_goal') != 'parallel' else '本段缺少完整动作或角度复核依据，先保留这帧读数。'),
                    'thigh_above_parallel_deg', a, ['REF-VALUE-005'])
            elif any(band[0] <= boundary <= band[1] for boundary in (-8, 8)):
                add('SIDE-BOUNDARY', 'observation', f'大腿倾角约 {a:+.1f}°，在目标边界附近',
                    f'模拟地面线方向和取点的小幅变化后，读数为 {band[0]:+.1f}° 到 {band[1]:+.1f}°。这次先保持原深度。',
                    'thigh_above_parallel_deg', a, ['REF-VALUE-005'])
            elif a > 8:
                add('SIDE-ABOVE', 'attention', f'低位候选帧的大腿高于平行约{a:.0f}°',
                    f'这帧大腿仍向上斜约{a:.0f}°。若回看确认这里就是本次最低点，为达到已选的平行目标，下一遍可以再蹲低一点。', 'thigh_above_parallel_deg', a)
            elif a < -8:
                add('SIDE-BELOW', 'observation', f'这次低位已越过平行位置约{-a:.0f}°',
                    '如果想停在接近平行的位置，可以回看最低点之前大腿接近水平的时刻。', 'thigh_above_parallel_deg', a)
            else:
                add('SIDE-PARALLEL', 'positive', '这次蹲到了接近平行的深度，做得好',
                    f'低位大腿与地面的夹角约{a:+.0f}°，接近本次0°的平行目标。下一遍保持这个下蹲幅度，再平稳起身。', 'thigh_above_parallel_deg', a)
        elif finite((e.get('angle') or {}).get('internal_value')):
            knee=e['angle']['internal_value']
            add('SIDE-ANGLE', 'observation', f'低位膝内角约{knee:.0f}°，膝盖弯曲约{180-knee:.0f}°',
                '站直时膝内角约180°，角度越小表示膝盖弯得越多。膝角随身材和站距变化；下蹲深度要结合大腿和地面的方向观察。',
                'knee_internal_deg',knee)
        else:
            add('SIDE-CAPTURE', 'check', '这次先保留可见动作',
                '下一遍从侧面完整拍到髋、膝、踝，保留站立到起身，便于读出低位角度。')
    tempo = dimensions.get('tempo')
    if tempo:
        # This dimension is created only after a user-selected target and an
        # observed descent boundary on the same measurement leg.
        cue = next((s['text'] for s in e.get('suggestions', []) if '下降约' in s.get('text', '') and '目标' in s.get('text', '')), None)
        if cue:
            add('TEMPO-SELECTED', 'attention' if '下次多用' in cue else 'positive' if '接近已选' in cue else 'observation',
                tempo['text'], cue, 'descent_seconds', tempo['value'], ['REF-SQUAT-TEMPO-001'])
    # Prefer actual changes, then specific strengths, then other observations.
    order = {'attention': 0, 'positive': 1, 'observation': 2, 'check': 3}
    items.sort(key=lambda x: order[x['status']])
    return {'version': VERSION, 'items': items, 'overall_score': None,
            'threshold_role': 'project_observation_settings_not_validated_accuracy_or_clinical_cutoffs'}
