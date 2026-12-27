"""One reference leg and source-timed, task-oriented practice observations.

Preserves every original measurement. The 8-degree setting is a comparison
tolerance target, not calibrated measurement uncertainty or a confidence band.
The legacy front-path measure uses the selected knee. The full review measures
each leg independently on both phases, with side-view depth kept separate.
"""
import math
import statistics
from .squat_ground import check_ground_sequence,joint_geometry,joint_feedback,REFERENCE as GROUND_REFERENCE
from .squat_coaching_feedback import coaching_cases
from .squat_foot_feedback import observed_heading

from .squat_full_review import SIDES, finite, native, point, metric, full_review

VERSION = 'squat-practice-evaluation-v8'
TOLERANCE = 8.


def leg_support(rows, observations, side):
    lengths = []
    for sample in rows:
        n = native(sample, observations)
        hip, knee, ankle = [point(n, i) for i in SIDES[side]]
        if hip is not None and knee is not None and ankle is not None:
            lengths.append((math.dist(hip, knee) + math.dist(knee, ankle)) / n['height'])
    return len(lengths) / max(1, len(rows)), statistics.median(lengths) if lengths else 0.


def select_leg(rows, anchor, observations, configured):
    scores = {}
    for side, ids in SIDES.items():
        coverage, size = leg_support(rows, observations, side)
        anchor_points = [point(native(anchor, observations), i) for i in ids]
        anchor_valid = all(p is not None for p in anchor_points)
        fallback = not native(anchor, observations) and metric(anchor, side, 'knee_flexion_deg') is not None
        scores[side] = {'coverage': coverage, 'projected_chain_size': size,
                        'anchor_available': anchor_valid or fallback,
                        'angle_available': metric(anchor,side,'knee_flexion_deg') is not None}
    if configured in SIDES:
        selected = configured if scores[configured]['anchor_available'] else None
        method = 'user_selected_side'
    else:
        candidates = [s for s in SIDES if scores[s]['anchor_available']]
        selected = max(candidates,key=lambda s:(anchor['view']=='side' and scores[s]['angle_available'],
                                                 scores[s]['coverage'],scores[s]['projected_chain_size'],
                                                 s==anchor.get('body_side'))) if candidates else None
        method = 'qualified_coverage_then_projected_chain_size'
    return selected, {'method':method,'scores':scores,'fixed_within_window':True,'visibility_certified':False}


def _align_side_windows(prepared):
    """Share a leg only inside a continuous block and without losing readable reps."""
    groups = {}
    for window, anchor, rows, side, selection in prepared:
        start, end = window.get('observation_block_start'), window.get('observation_block_end')
        if (window['view'] != 'side' or not finite(start) or not finite(end)
                or selection['method'] == 'user_selected_side' or side is None):
            continue
        groups.setdefault((window['track_id'],start,end), []).append((window,side,selection))
    for group in groups.values():
        if len(group) < 2:
            continue
        def supports(window, side, choice, proposed):
            score = choice['scores'][proposed]
            chains = window.get('knee_chains', {})
            return (score['anchor_available'] and score['angle_available']
                    and score['coverage'] >= choice['scores'][side]['coverage']
                    and (not chains.get(side,{}).get('complete_cycle_candidate')
                         or chains.get(proposed,{}).get('complete_cycle_candidate')))
        available = [s for s in SIDES if all(supports(*entry, s) for entry in group)]
        if available:
            shared = max(available, key=lambda s: (
                statistics.median(c['scores'][s]['projected_chain_size'] for _,_,c in group),
                sum(side==s for _,side,_ in group)))
            for _, _, selection in group:
                selection.update(method='continuous_block_common_leg', common_leg=shared)
        elif len({side for _,side,_ in group}) > 1:
            for _, _, selection in group:
                selection['mixed_legs'] = True


def dimension(key, label, value, text, time, cue=None, unit='', references=None):
    return {'id':key,'label':label,'value':round(value,3) if finite(value) else None,'unit':unit,
            'text':text,'cue':cue,'time':time,'reference_ids':references or [],'kind':'observation'}


def frontal_path(samples, window, observations, side):
    """Use one image coordinate system and one scale for this observed descent."""
    start, end = window['start'], window['anchor_seconds']
    rows = [s for s in samples if start <= s['source_seconds'] <= end]
    if (len(rows) < 3 or abs(rows[0]['source_seconds'] - start) > 1e-6
            or end - start < .2 - 1e-9):
        return None
    series = []
    for row in rows:
        time = row['source_seconds']
        if (row.get('reason') or row.get('view') != 'front' or row.get('track_id') != window['track_id']
                or series and not 0 < time - series[-1]['time'] <= .2 + 1e-9):
            return None
        n = native(row, observations)
        hip, knee, ankle = [point(n, i) for i in SIDES[side]]
        shoulders = [point(n, i) for i in (5, 6)]
        hips = [point(n, i) for i in (11, 12)]
        if None in [hip, knee, ankle, *shoulders, *hips]:
            return None
        width = math.dist(*shoulders)
        offset = knee[0] - ankle[0]
        medial = (hips[0][0] + hips[1][0])/2 - ankle[0]
        aspect = (n['width'], n['height'])
        if width < 2 or medial == 0:
            return None
        if not series:
            scale, origin, axis, image_size = width, offset, math.copysign(1, medial), aspect
        if axis * medial <= 0 or aspect != image_size:
            return None
        value = axis * (offset - origin) * 100 / scale
        rescaled = axis * (offset / width - origin / scale) * 100
        series.append({'value': value, 'time': time, 'frame_id': row['frame_id'],
                       'scale_effect': abs(value - rescaled)})
    return {'continuous': True, 'samples': len(series), 'start': start, 'end': end,
            'baseline_time': rows[0]['source_seconds'], 'baseline_shoulder_px': scale,
            'scale_sensitive': max(p['scale_effect'] for p in series) > 5,
            'inward': max(series, key=lambda p: p['value']),
            'outward': min(series, key=lambda p: p['value']), 'at_anchor': series[-1]['value']}


def _ground_neighbours(samples, index, observations, window):
    anchor = samples[index]
    for direction in (-1,1):
        previous = anchor['source_seconds']
        for i in range(index+direction, len(samples) if direction>0 else -1, direction):
            row = samples[i]
            t = row['source_seconds']
            dt = t-anchor['source_seconds']
            if (abs(dt)>.32 or not window['start']<=t<=window['end']
                    or not 0 < direction*(t-previous) <= .2 or row.get('reason')
                    or row.get('track_id')!=anchor['track_id'] or row.get('view')!='side'):
                break
            n = native(row,observations)
            if n.get('track_id')!=anchor['track_id'] or n.get('reason'):
                break
            yield dt,n
            previous=t


def evaluate_practice(report, assessment, reference_leg=None, ground_calibration=None, *, ground_by_frame=None):
    samples = report.get('samples', [])
    lookup = {s['frame_id']:s for s in samples}
    indices = {s['frame_id']:i for i,s in enumerate(samples)}
    observations = {o['frame_id']:o for o in assessment.get('observations', [])}
    results=[]
    configured=report.get('config',{}).get('side') if reference_leg is None else reference_leg
    prepared=[]
    for w in assessment.get('low_windows', []):
        anchor=lookup.get(w['anchor_frame_id'])
        if not anchor or anchor.get('reason') or anchor['source_seconds']!=w['anchor_seconds'] or anchor.get('view')!=w['view'] or anchor.get('track_id')!=w['track_id']:
            continue
        rows=[s for s in samples if w['start']<=s['source_seconds']<=w['end'] and not s.get('reason')
              and s.get('view')==w['view'] and s.get('track_id')==w['track_id']]
        side,selection=select_leg(rows,anchor,observations,configured)
        prepared.append((w,anchor,rows,side,selection))
    _align_side_windows(prepared)
    for w,anchor,rows,side,selection in prepared:
        side = selection.get('common_leg',side)
        calibration=(ground_by_frame or {}).get(anchor['frame_id'],ground_calibration)
        verified_ground=None
        if w['view']=='side' and calibration and calibration['frame_id']==anchor['frame_id']:
            verified_ground={'status':'confirmed','line':calibration['line'],'method':'user_confirmed_image_line',
                             'world_plane_calibrated':False,'contact_certified':False}
        if side is None:
            # A visible thigh or knee and shoe still support their own measures
            # when neither full leg is eligible for a low-frame knee angle.
            partial_side=configured if configured in SIDES else None
            if partial_side is None and w['view']=='side':
                n=native(anchor,observations)
                coverage={s:sum(point(native(r,observations),ids[1]) is not None for r in rows) for s,ids in SIDES.items()}
                usable=[s for s in SIDES if coverage[s]]
                if usable:
                    partial_side=max(usable,key=lambda s:(all(point(n,i) for i in SIDES[s][:2]),coverage[s]))
            partial={'window_id':w['id'],'frame_id':anchor['frame_id'],'time':anchor['source_seconds'],'view':w['view'],
                     'reference_leg':partial_side,'ground':verified_ground,'selection':selection,'angle':None,'dimensions':[],
                     'suggestions':[],'headline':'当前低位没有可用膝角','complete_observed':False,'posture_score':None,
                     'depth_goal':assessment.get('depth_goal')}
            partial['topics']=full_review(samples,w,observations,partial)
            results.append(partial)
            continue
        time=anchor['source_seconds'];dims=[];suggestions=[];angle=None;comparison=None;ground=verified_ground;geometry=None;front_path=None
        if w['view']=='side':
            value=metric(anchor,side,'knee_flexion_deg')
            if value is not None and 0 <= value <= 180:
                lo,hi=max(0.,value-TOLERANCE),min(180.,value+TOLERANCE)
                angle={'value':value,'side':side,'comparison_tolerance_target_deg':TOLERANCE,
                       'comparison_band':[round(lo,1),round(hi,1)],'error_calibrated':False,
                       'measurement':'original_2d_knee_flexion','frame_id':anchor['frame_id'],'time':time}
                angle['internal_value']=180-value
                n=native(anchor,observations)
                ground=verified_ground or check_ground_sequence(
                    n, _ground_neighbours(samples, indices[anchor['frame_id']], observations, w), side)
                if ground.get('status') in ('candidate','confirmed'):
                    pts=[point(n,i) for i in SIDES[side]]
                    if all(p is not None for p in pts):
                        normalized=[[p[0]/n['width'],p[1]/n['height']] for p in pts]
                        geometry=joint_geometry(normalized,ground['line'],n['width'],n['height'])
                        if geometry and abs(geometry['knee_internal_deg']-(180-value))>.05:
                            geometry=None;ground={**ground,'reason':'knee_coordinate_metric_mismatch'}
                if geometry and ground.get('status')=='confirmed':
                    comparison=joint_feedback(geometry)
                    alpha=geometry['thigh_above_parallel_deg'];beta=geometry['shank_forward_deg'];gamma=geometry['knee_internal_deg']
                    dims.append(dimension('parallel','大腿与地面',alpha,f'倾角约{alpha:+.0f}° · 平行时为0°',time,unit='°'))
                    dims.append(dimension('joint_forward','膝内角与前倾',gamma,f'膝内角约{gamma:.0f}° · 结合大腿倾角，小腿前倾约{beta:.0f}°',time,unit='°'))

        else:
            front_path = frontal_path(samples, w, observations, side)
            if front_path:
                shift = front_path['at_anchor']
                label = '左' if side == 'left' else '右'
                dims.append(dimension('knee_path', f'{label}膝相对同侧踝',
                    shift, f'低位相对片段起点变化 {shift:+.1f}% 起始肩宽（向内为正）',
                    time, unit='%起始肩宽', references=['REF-MOTION-001']))
        chain=w.get('knee_chains',{}).get(side,{}) if w['view']=='side' else {}
        a=chain.get('start');peak=chain.get('peak');end=chain.get('end')
        descent_confirmed=finite(a) and finite(peak) and a<=peak
        if not finite(a):a=w['start']
        if not finite(peak):peak=w['anchor_seconds']
        if not finite(end):end=w['end']
        complete=bool(chain.get('complete_cycle_candidate')) if w['view']=='side' else bool(w.get('height_return_observed'))
        goal=assessment.get('coaching_goal') or {}
        target=goal.get('target_seconds')
        if descent_confirmed and finite(target) and target>0:
            descent=peak-a
            dims.append(dimension('tempo','下降节奏',descent,f'下降约{descent:.1f}秒 · 练习目标{target:g}秒',time,unit='秒',references=['REF-SQUAT-TEMPO-001']))
            if descent<target-.2:
                text=f'本次下降约{descent:.1f}秒；下次多用约{target-descent:.1f}秒，接近已选的{target:g}秒下降目标。'
            elif descent>target+.2:
                text=f'本次下降约{descent:.1f}秒，比已选{target:g}秒目标更慢；下一次保持平稳、可控即可。'
            else:
                text=f'本次下降约{descent:.1f}秒，接近已选{target:g}秒目标；下一次保持这个节奏。'
            suggestions.append({'text':text,'time':time,'reference_ids':['REF-SQUAT-TEMPO-001']})
        result={'window_id':w['id'],'frame_id':anchor['frame_id'],'time':time,'view':w['view'],
                        'reference_leg':side,'selection':selection,'angle':angle,'dimensions':dims,
                        'joint_comparison':comparison,'joint_geometry':geometry,'ground':ground,'front_path':front_path,
                        'demonstration_reference':GROUND_REFERENCE if w['view']=='side' else None,
                        'teaching_comparison':None,'suggestions':suggestions[:2],
                        'complete_observed':complete if w['view']=='side' else False,
                        'return_motion_observed':complete,'posture_score':None}
        result['depth_goal'] = assessment.get('depth_goal')
        if w['view'] == 'front':
            result['foot_heading'] = observed_heading([r for r in rows if r['source_seconds'] <= time])
        result['coaching'] = coaching_cases(result, rows)
        result['topics'] = full_review(samples,w,observations,result)
        result['headline']=result['coaching']['items'][0]['text']
        result['suggestions']=[{'text':c['cue'], 'time':c['time'], 'reference_ids':c['reference_ids']}
                               for c in result['coaching']['items']]
        results.append(result)
    return {'version':VERSION,'tolerance_target_deg':TOLERANCE,'tolerance_target_is_validated_error':False,
            'leg_selection':'one_reference_leg_per_action_window','raw_measurements_preserved':True,
            'results':results,'automatic_posture_certification':False,
            'definitions':{'front_tracking':'selected knee relative to its ankle and own initial pose, normalized by the projected shoulder width at this window start',
                           'angle':'original selected-leg 2D flexion, not calibrated 3D',
                           'selection':'qualified joint coverage and projected chain resolution, not certified occlusion visibility',
                           'front_trend_attention_threshold':'5% shoulder width is a project observation threshold, not a clinical cutoff'}}
