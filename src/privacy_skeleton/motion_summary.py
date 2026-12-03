"""Describe existing candidate events without new thresholds or coaching rules."""
from statistics import median

VERSION = 'motion-phase-tempo-summary-v1'


def phase_tempo_summary(task, samples, events, candidate_cycles):
    usable = [s for s in samples if s.get('reason') is None and s.get('metrics')]
    observation = dict(samples=len(samples), measured_samples=len(usable),
        first_source_seconds=samples[0]['source_seconds'] if samples else None,
        last_source_seconds=samples[-1]['source_seconds'] if samples else None)
    result = dict(version=VERSION, observation=observation, cycles=[], tempo=None,
        quality_verified=False, correction_judgment=False,
        note='阶段按当前二维观测划分，为动作候选；节奏差异不代表优劣。')
    if task == 'other':
        return {**result, 'status':'general_motion', 'text':'可回看骨架与各时刻的身体角度。',
                'note':'角度为二维画面测量，观测不清的部分留空。'}
    if task == 'lat_pulldown':
        return {**result, 'status':'pulldown_repetitions',
                'text':f'识别到 {candidate_cycles} 次可回看的下拉往返。' if candidate_cycles else '当前片段没有确认完整往返。',
                'note':'行程取自同侧手腕与肘部的二维观测。'}
    if not task.endswith('squat'):
        return {**result, 'status':'not_squat', 'text':'当前为跑步观察，深蹲阶段摘要不适用。'}
    if candidate_cycles is None:
        return {**result, 'status':'unavailable', 'text':'当前没有足够的侧面测量来判断完整深蹲；已保留可回看的结果。'}
    if not events:
        return {**result, 'status':'no_complete_candidate', 'text':'暂未找到完整深蹲候选；这不表示没有动作，可回看已测片段。'}
    for i, event in enumerate(events):
        result['cycles'].append(dict(index=i+1, start=event['start'], peak=event['peak'], end=event['end'],
            body_side=event.get('body_side'),
            descent_seconds=event['descent_seconds'], ascent_seconds=event['ascent_seconds'],
            total_seconds=round(event['end']-event['start'],3),
            text=f"第{i+1}次：下蹲约{event['descent_seconds']:.2f}秒，站起约{event['ascent_seconds']:.2f}秒。"))
    down=median(e['descent_seconds'] for e in events)
    up=median(e['ascent_seconds'] for e in events)
    result['tempo']=dict(descent_median_seconds=round(down,3), ascent_median_seconds=round(up,3))
    result.update(status='available', text=(f'找到{len(events)}次深蹲候选。'+
        (result['cycles'][0]['text'] if len(events)==1 else f'下蹲中位约{down:.2f}秒，站起中位约{up:.2f}秒。')))
    return result
