"""Observed movement first. No correction from unvalidated rules."""
import math

VERSION = 'squat-user-review-v5'


def _fixed(value, digits=1):
    scale = 10**digits
    return f'{math.floor(value*scale+.5)/scale:.{digits}f}'


def depth_reading(d):
    v, b = d['values_by_side'], d['observed_bands']
    return (f"低位双膝屈曲{_fixed(min(v.values()))}–{_fixed(max(v.values()))}°"
            f"（左{_fixed(v['left'])}°，右{_fixed(v['right'])}°）。"
            f"邻近{len(d['evidence'])}帧：左{_fixed(b['left']['min'])}–{_fixed(b['left']['max'])}°，"
            f"右{_fixed(b['right']['min'])}–{_fixed(b['right']['max'])}°。")


def front_reviews(assessment):
    results = []
    for w in assessment['low_windows']:
        if w['view'] != 'front':
            continue
        o = next((o for o in assessment['observations'] if o['frame_id'] == w['anchor_frame_id']
                  and o['source_seconds'] == w['anchor_seconds'] and o['view'] == 'front'
                  and not o.get('reason') and o['track_id'] == w['track_id']), None)
        if not o:
            continue
        values = {k:v for k,v in o['values'].items() if k in
                  ('heel_shoulder_ratio', 'left_foot_axis_deg', 'right_foot_axis_deg')}
        facts = [c for c in assessment['foot_feedback'].get('observed_facts', [])
                 if c['evidence_frame_id'] == o['frame_id'] and c['evidence_seconds'] == o['source_seconds']
                 and ((c['rule_id'] == 'SQ-FOOT-WIDTH-001' and 'heel_shoulder_ratio' in values)
                      or (c['rule_id'] == 'SQ-FOOT-HEADING-001' and any(k in values for k in ('left_foot_axis_deg','right_foot_axis_deg'))))]
        if not facts:
            continue
        parts = []
        if 'heel_shoulder_ratio' in values:
            parts.append('画面脚跟间距／肩宽：'+_fixed(values['heel_shoulder_ratio'],2)+'倍')
        for side,label in (('left','左'),('right','右')):
            if side+'_foot_axis_deg' in values:
                parts.append(label+'脚轴投影'+_fixed(values[side+'_foot_axis_deg'])+'°')
        results.append({'window_id': w['id'], 'frame_id': o['frame_id'], 'time': o['source_seconds'],
                        'values': values, 'facts': facts,
                        'measurement_text': '；'.join(parts)+'。',
                        'text': ''.join(c['fact'].split('；')[0].rstrip('。')+'。' for c in facts),
                        'reference_ids': list(dict.fromkeys(i for c in facts for i in c['reference_ids'])),
                        'posture_verdict': None, 'physical_adjustment': None})
    return results


def user_review(report, assessment):
    feet = assessment['foot_feedback']
    cues = feet.get('observed_facts', [])
    side = next((w for w in assessment['low_windows'] if w['view'] == 'side'), None)
    front = next((w for w in assessment['low_windows'] if w['view'] == 'front'), None)
    facts = [c['fact'] for c in cues]
    if side:
        facts.append({'cycle_candidate': '已看到下蹲并回站。',
                      'end_not_observed': '已看到下蹲，但视频结束前还没有确认回站。',
                      'start_not_observed': '已看到下蹲起身，但开始站立的部分没有拍全。'}.get(
                          side.get('completion_status'), '已看到下蹲，但动作的开始或结束还不能确认。'))
    if not facts:
        facts.append('已保留本次可用的动作记录；当前没有足够证据指出具体动作错误。')
    # A chosen practice goal or a textbook citation does not verify an error.
    unknown = ['脚距和脚尖方向目前只有画面投影，不能据此确认站位错误。',
               '当前测量不能确认是否需要再蹲深，或是否需要挺直腰背。']
    if not front:
        unknown.insert(0, '没有可用正面片段，脚距和脚尖暂不能判断。')
    result = {'version': VERSION, 'headline': ''.join(facts),
        'goal_text': '肩宽附近至稍宽、脚尖朝前是已选练习目标，不能代替动作错误的证据。',
        'actions': [], 'body': [], 'unknown': unknown,
        'correction_status': 'no_supported_correction',
        'next': '本次没有确认需要纠正的动作，不要求你改变脚距、转脚、蹲得更深或把身体挺得更直。',
        'scope': '没有提出纠正建议，不代表动作已达到标准。测量和低位画面继续保留。',
        'automatic_posture_rating': False}
    depth = assessment.get('depth_goal_feedback', {}).get('results', [])
    result['practice_feedback'] = [{'text': d['text'], 'measurement_text': depth_reading(d), 'window_id': d['window_id'], 'time': d['time'], 'kind': d['kind'], 'rule_id': d['rule_id']} for d in depth]
    result['front_reviews'] = front_reviews(assessment)
    if depth:
        result['unknown'] = [x.replace('当前测量不能确认是否需要再蹲深，或是否需要挺直腰背。', '当前没有独立腰背观测，不据此要求挺直腰背。') for x in result['unknown']]
        result.update(headline=''.join(depth_reading(d)+d['text'] for d in depth),
            goal_text='自重深蹲：≤90°轻提醒；超过90°至110°为中等，超过110°为较深。直腿记0°。',
            next='本次按上述深度分类反馈练习。',
            scope='本项按原双侧膝角投影描述深度；不评价整套姿势或给出伤病诊断。')
    return result
