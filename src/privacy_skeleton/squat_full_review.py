"""Source-timed front setup, side geometry and phase-by-phase squat review."""
import math

from .feet import qualified_foot
from .squat_ground import REFERENCE, thigh_geometry

SIDES = {'left': (11, 13, 15), 'right': (12, 14, 16)}


def finite(v):
    return type(v) in (int, float) and math.isfinite(v)


def native(sample, observations):
    return sample.get('squat_observation') or observations.get(sample['frame_id'], {}).get('native_evidence') or {}


def point(n, index):
    xy, flags = n.get('kpts_xy', []), n.get('joint_eligibility', [])
    w, h = n.get('width'), n.get('height')
    if n.get('reason') or not all(finite(v) and v > 0 for v in (w, h)):
        return None
    if index >= len(xy) or index >= len(flags) or flags[index] is not True:
        return None
    p = xy[index]
    return (p[0]*w, p[1]*h) if isinstance(p, list) and len(p)==2 and all(finite(v) and 0<v<1 for v in p) else None


def metric(sample, side, key):
    m = sample.get('side_measurements', {}).get(side, {})
    if not m and sample.get('body_side') == side:
        m = sample
    value = m.get('metrics', {}).get(key)
    return value if not m.get('reason') and finite(value) else None


NAMES = {'left': '左', 'right': '右'}


def topic(key, label, group, advice, basis, row=None, *, details=(), values=None):
    return {'id': key, 'label': label, 'group': group, 'advice': advice, 'basis': basis,
            'details': list(details), 'values': values or {},
            'time': row['source_seconds'] if row else None,
            'frame_id': row['frame_id'] if row else None}


def foot_points(n, side):
    if n.get('reason') or not n.get('width') or not n.get('height'):
        return {}
    f = (n.get('feet') or {}).get(side)
    geometry = qualified_foot(f, 1, 1)
    if geometry is None:
        return {}
    return {i: (x*n['width'], y*n['height']) for i,(x,y) in enumerate(f['kpts_xy'])
            if geometry[1][i]}


def front_heading(rows,window):
    """Describe a sustained toe/heel image ordering, not a ground-plane yaw."""
    start=window['start']
    opening=[]
    for row,n in rows:
        t=row['source_seconds']
        if t<start:
            continue
        if t>window['anchor_seconds'] or row.get('reason') or not n:
            break
        if opening and t-opening[-1][0]['source_seconds']>.200001:
            break
        opening.append((row,n))
        if t-start>=.2-1e-6:
            break
    directions={}
    if (len(opening)>=3 and opening[0][0]['source_seconds']==start
            and opening[-1][0]['source_seconds']-start>=.2-1e-6):
        for side in SIDES:
            labels=[]
            for _,n in opening:
                f=foot_points(n,side)
                hips=[point(n,i) for i in (11,12)]
                if not all(hips) or not {1,2,3}<=f.keys():
                    break
                heel=f[3]
                axis=heel[0]-(hips[0][0]+hips[1][0])/2
                if abs(axis)<=2 or min(f[i][1]-heel[1] for i in (1,2))<=2:
                    break
                # Moving each endpoint by a pixel can reverse smaller offsets.
                offsets=[math.copysign(1,axis)*(f[i][0]-heel[0]) for i in (1,2)]
                label='外侧' if min(offsets)>2 else '内侧' if max(offsets)<-2 else None
                if label is None or labels and labels[-1]!=label:
                    break
                labels.append(label)
            if len(labels)==len(opening):
                directions[side]=labels[0]
    if not directions:
        return topic('heading','脚尖朝向','正面站姿','这段看不准脚尖朝向。','起步时鞋头和脚跟的位置关系不够清楚。')
    basis='画面中，'+'，'.join(NAMES[s]+'脚鞋头在脚跟'+d for s,d in directions.items())+'。'
    if len(directions)==1:
        basis+=('右' if 'left' in directions else '左')+'脚看不准。'
    return topic('heading','脚尖朝向','正面站姿','下蹲时让膝盖顺着鞋头方向弯。',basis,opening[0][0],
                 details=[f"起步时连续核对 {len(opening)} 帧，两枚趾尖都在同侧才报告方向。正面透视会改变鞋子的形状，实际转脚角度未知。"],
                 values=directions)


def front_stance(row,n):
    # Measure the actual opening frame. A later stance may already have changed.
    feet = {s:foot_points(n,s) for s in NAMES}
    shoulders = [point(n,i) for i in (5,6)]
    ratio = None
    if all(shoulders) and all(3 in f for f in feet.values()):
        width = math.dist(*shoulders)
        if width>=4:
            ratio=math.dist(feet['left'][3],feet['right'][3])/width
    if ratio is None:
        stance=topic('stance','双脚站距','正面站姿','下一遍把双肩和两边脚跟一起拍进去。','起点缺少能比较的脚跟间距或肩宽。')
    else:
        relation='比肩窄一些' if ratio<.95 else '比肩宽一些' if ratio>1.05 else '和肩差不多宽'
        stance=topic('stance','双脚站距','正面站姿',f'站距{relation}，这组先保持同一站距。',f'两脚跟间距约为肩宽的 {ratio:.2f} 倍。',row,
                     details=[f'画面里两脚跟相距 {ratio*width:.1f} 像素，两肩相距 {width:.1f} 像素，脚距{relation}。',
                              '取同一帧的两点直线距离。脚跟到镜头的距离会影响比例，适合在本人同机位下比较。'],values={'heel_shoulder_ratio':round(ratio,4)})
    return stance


def continuous(rows, start, end):
    return (len(rows)>=3 and abs(rows[0][0]['source_seconds']-start)<1e-6
            and abs(rows[-1][0]['source_seconds']-end)<1e-6
            and all(0<b[0]['source_seconds']-a[0]['source_seconds']<=.200001 for a,b in zip(rows,rows[1:])))


def knee_travel(rows, window):
    phases = {}
    texts = []
    strongest = None
    most_outward = None
    scale_sensitive=set()
    for name,start,end in [('下蹲',window['start'],window['anchor_seconds']),
                           ('起身',window['anchor_seconds'],window['end'])]:
        part=[r for r in rows if start<=r[0]['source_seconds']<=end]
        if not continuous(part,start,end) or end-start<.2-1e-6:
            texts.append(name+'段的连续观测不足。')
            continue
        first=part[0][1]
        shoulders=[point(first,i) for i in (5,6)]
        if not all(shoulders) or math.dist(*shoulders)<4:
            texts.append(name+'段起点的肩宽看不清。')
            continue
        scale=math.dist(*shoulders)
        for side,(_,ki,ai) in SIDES.items():
            series=[]
            for row,n in part:
                k,a,l,r=[point(n,i) for i in (ki,ai,11,12)]
                if not all((k,a,l,r)) or (n['width'],n['height'])!=(first['width'],first['height']):
                    break
                outer=a[0]-(l[0]+r[0])/2
                if abs(outer)<2:
                    break
                sign=1 if outer>0 else -1
                if series and sign!=axis:
                    break
                if not series:
                    axis,origin=sign,k[0]-a[0]
                offset=k[0]-a[0]
                value=100*axis*(offset-origin)/scale
                shoulder_pair=[point(n,i) for i in (5,6)]
                if all(shoulder_pair):
                    width=math.dist(*shoulder_pair)
                    if width>=4 and abs(100*offset*(1/width-1/scale))>5:
                        scale_sensitive.add((name,side))
                series.append((value,row))
            if len(series)!=len(part):
                texts.append(f'{name}时{NAMES[side]}膝的连续轨迹没看全。')
                continue
            outward, inward=max(series,key=lambda x:x[0]),min(series,key=lambda x:x[0])
            peak=max((outward,inward),key=lambda x:abs(x[0]))
            phases.setdefault(name,{})[side]={'out':round(outward[0],2),'out_time':outward[1]['source_seconds'],
                                             'in':round(-inward[0],2),'in_time':inward[1]['source_seconds'],
                                             'end':round(series[-1][0],2),'n':len(series)}
            texts.append(f"{name}时{NAMES[side]}膝相对同侧踝最多向外 {outward[0]:.1f}%（{outward[1]['source_seconds']:.2f} 秒）、向内 {abs(inward[0]):.1f}%（{inward[1]['source_seconds']:.2f} 秒）。")
            if strongest is None or abs(peak[0])>abs(strongest[0]):
                strongest=(*peak,side,name)
            if most_outward is None or outward[0]>most_outward[0]:
                most_outward=(*outward,side,name)
    if strongest is None:
        return topic('knees','膝盖外展','蹲起过程','从正面拍全两条腿，好看清蹲下和起来时膝盖往哪边走。','这一段没有连续可比的膝踝轨迹。',details=texts)
    v,row,s,phase=most_outward if most_outward[0]>5 else strongest
    if v>5:
        advice=f'{phase}时{NAMES[s]}膝往外走了。顺着脚尖就好，别刻意把膝盖顶得更开。'
    elif v < -5:
        advice=f'这段更明显的是{NAMES[s]}膝往里走。下次试着让膝盖顺着鞋头弯。'
    else:
        advice='膝盖外移很小，下一次照常蹲。'
    if (phase,s) in scale_sensitive:
        advice='先固定正面机位，下一遍用原来的站姿再看膝盖走向。'
        texts.append('这一阶段画面肩宽变化较大，若逐帧换算，横移读数会相差超过 5 个百分点。')
    basis=f'{phase}时{NAMES[s]}膝相对同侧踝最多向{"外" if v>=0 else "内"}移了起始肩宽的 {abs(v):.1f}%。'
    return dict(topic('knees','膝盖外展','蹲起过程',advice,basis,row,
                 details=texts+['每阶段从自己的起点算，每侧单独取峰值。超过起始肩宽的 5% 才突出提示，属于复盘设置。画面向外打开只是外展的投影线索，不能单独确定髋关节外展角。'],values=phases),measured_side=s)


def knee_toe(rows, e):
    side=e.get('reference_leg')
    missing='这段同侧膝、脚跟和两枚趾尖没有同时看清。'
    readings=[]
    for row,n in rows:
        if side not in SIDES:
            continue
        f=foot_points(n,side)
        k=point(n,SIDES[side][1])
        if not k or not {1,2,3}<=f.keys():
            continue
        # Screen horizontal is always labelled as such; a calibrated line is
        # valid at its own frame only, so never mix axes in a temporal maximum.
        dx=(f[1][0]+f[2][0])/2-f[3][0]
        fore=1 if dx>0 else -1
        tip=max(fore*f[1][0],fore*f[2][0])
        length=tip-fore*f[3][0]
        if length<max(6,.35*math.dist(f[1],f[3])) or min(fore*(f[i][0]-f[3][0]) for i in (1,2))<=0:
            continue
        readings.append(((fore*k[0]-tip)/length,row))
    if not readings:
        return topic('toe_travel','膝盖与脚尖','侧面低位','从正侧面拍，把靠镜头那只脚从鞋跟到鞋尖都留在画面里。',missing)
    ratio,row=max(readings,key=lambda x:x[0])
    at_low=next((v for v,r in readings if r['frame_id']==e['frame_id']),None)
    def describe(v):
        if abs(v)<.005:
            return '和趾尖大致齐平'
        return f'在趾尖{"前方" if v>0 else "后方"}约 {abs(v):.2f} 个脚长'
    return topic('toe_travel','膝盖与脚尖','侧面低位',
                 '膝盖可以自然往前走。下一遍留意脚跟有没有跟着抬起来。' if ratio>0 else '蹲下时让膝盖自然向前，脚跟贴地。',
                 f'在看清的帧里，{NAMES[side]}膝最靠前时{describe(ratio)}。'+('低位的鞋尖没看清。' if at_low is None else ''),row,
                 details=[f'同侧膝、跟和两趾可读 {len(readings)}/{len(rows)} 帧。'+(f'低位帧{describe(at_low)}。' if at_low is not None else '低位帧的脚部没看清。'),
                          '沿画面水平朝鞋头量，取两枚趾尖里更靠前的一点。用同帧脚跟到该点的水平距离作一个脚长。相机需水平、正对身体侧面。',
                          '越过趾尖多少与站距、体段比例和目标有关。仅凭这个距离没有适用于每个人的“太多”界线。'],
                 values={'maximum_observed_foot_lengths':round(ratio,4),'at_low':at_low,'observed':len(readings),'total':len(rows)})


def depth_topic(e,anchor,n):
    g=e.get('joint_geometry') or {}
    ground=e.get('ground') or {}
    side=e.get('reference_leg')
    hip,knee=(point(n,i) for i in SIDES[side][:2]) if side in SIDES else (None,None)
    confirmed=ground.get('status')=='confirmed' and g.get('conventional_side_geometry')
    if not g and ground.get('status')=='confirmed' and ground.get('line') and not ground.get('reason') and hip and knee:
        g=thigh_geometry(hip,knee,ground['line'],n['width'],n['height']) or {}
        confirmed=bool(g)
    a=g.get('thigh_above_parallel_deg')
    if confirmed and finite(a):
        band=g.get('thigh_sensitivity_deg')
        tolerance=REFERENCE['parallel_tolerance_deg']
        boundary=bool(band and any(band[0]<=cut<=band[1] for cut in (-tolerance,tolerance)))
        relation='接近平行' if abs(a)<=tolerance else '高于平行' if a>0 else '低于平行'
        advice='这次接近平行范围的边界，先保持这个深度。' if boundary else {
            '接近平行':'这次大腿已经接近平行了，下一遍可以保持。',
            '高于平行':'按这次的平行目标，下一遍可以再蹲低一点。',
            '低于平行':'这次已经过了平行位置。想停在平行附近的话，下一遍稍早起身就好。'}[relation]
        if e.get('depth_goal')!='parallel':
            advice=f'这帧大腿相对地面 {a:+.1f}°。'
        elif not e.get('complete_observed'):
            advice='下一遍拍全下蹲和站起，再比较最低点。'
        elif not band:
            advice='这帧保留大腿对地面的角度，取点范围还需复核。'
        return topic('depth','大腿与地面','侧面低位',advice,f'低位大腿相对地面 {a:+.1f}°，'+('接近判断边界。' if boundary else relation+'。'),anchor,
                     details=[f'髋到膝的连线与已确认的地面线比较。0° 为平行，正值表示髋高于膝。±{tolerance:g}° 是练习比较范围。']+
                     ([f'小幅改变取点和地面方向后，倾角在 {band[0]:+.1f}° 到 {band[1]:+.1f}° 之间。'] if band else []),values={'thigh_ground_deg':a,'sensitivity':band})
    if side in SIDES:
        hip,knee=(point(n,i) for i in SIDES[side][:2])
        if hip and knee and math.dist(hip,knee)>=4:
            image=math.degrees(math.atan2(knee[1]-hip[1],abs(knee[0]-hip[0])))
            finding='从侧面看，蹲到底时大腿接近水平。' if abs(image)<=8 else '从侧面看，低位时髋比膝'+('高' if image>0 else '低')+'。'
            return topic('depth','大腿与地面','侧面低位',finding,
                         f'大腿与画面水平线相差约 {abs(image):.1f}°。',anchor,
                         details=['用侧面髋和膝的位置估算。地面方向未确认，这里比较的是画面水平线。'],values={'thigh_image_deg':round(image,2)})
    return topic('depth','大腿与地面','侧面低位','下一遍把髋、膝和脚下地面一起拍进去。','低位的大腿方向或地面参照看不清。')


def movement_phase(rows, start, end, read, min_travel):
    if not finite(start) or not finite(end) or end<=start:
        return None
    part=[r for r in rows if start<=r[0]['source_seconds']<=end]
    if not continuous(part,start,end):
        return None
    times=[r['source_seconds'] for r,n in part]
    values=[read(r,n) for r,n in part]
    if not all(finite(v) for v in values):
        return None
    change=values[-1]-values[0]
    if abs(change)<min_travel:
        return None
    interval=max(b-a for a,b in zip(times,times[1:]))
    duration=end-start
    return dict(start=start,end=end,seconds=duration,travel=abs(change),signed_change=change,
                mean_speed=abs(change)/duration,sample_interval=interval,samples=len(part))


def tempo_topic(rows,w,e):
    side=e.get('reference_leg')
    front=w['view']=='front'
    if front:
        a,peak,b=w['start'],w['anchor_seconds'],w['end']
        def read(row,n):
            points=[point(n,i) for i in (11,12,15,16)]
            if all(points):
                return (points[2][1]+points[3][1]-points[0][1]-points[1][1])/(2*n['height'])*100
        unit='画面高度百分比/秒'
    else:
        chain=(w.get('knee_chains') or {}).get(side) or {}
        a,peak,b=chain.get('start'),chain.get('peak'),chain.get('end')
        def read(row,n):
            if n and (side not in SIDES or any(point(n,i) is None for i in SIDES[side])):
                return None
            return metric(row,side,'knee_flexion_deg')
        unit='度/秒'
    phases={}
    details=[]
    for label,start,end,sign in [('下蹲',a,peak,-1 if front else 1),('起身',peak,b,1 if front else -1)]:
        phase=movement_phase(rows,start,end,read,2 if front else 8)
        if phase is None or phase['signed_change']*sign<=0:
            details.append(label+'段没有连续、方向清楚的起止读数。')
            continue
        phases[label]=phase
        text=f"{label} {start:.2f}–{end:.2f} 秒，用时 {phase['seconds']:.2f} 秒，平均 {phase['mean_speed']:.1f} {unit}。"
        details.append(text)
    details.append(('正面用髋相对踝的画面高度，只描述所见片段。' if front else '侧面用同侧膝从伸到屈、从屈到伸的角度。')+
                   '从起点到最低位置算下蹲，从最低位置回到终点算起身。用每段的动作幅度除以用时比较快慢，停顿计入对应阶段。')
    selected=next((c for c in (e.get('coaching') or {}).get('items',[]) if c['rule_id']=='TEMPO-SELECTED'),None)
    complete=e.get('return_motion_observed') if front else e.get('complete_observed')
    if len(phases)==2 and complete:
        down,up=phases['下蹲'],phases['起身']
        # Include one sampling interval at each endpoint before ranking speeds.
        def bounds(p):
            dt=2*p['sample_interval']
            return p['travel']/(p['seconds']+dt),p['travel']/max(.000001,p['seconds']-dt)
        d,u=bounds(down),bounds(up)
        if d[1]<u[0]:
            finding='这次先慢后快。'
            cue='下一次保持这个节奏。'
        elif u[1]<d[0]:
            finding='这次先快后慢。'
            cue='想练慢下快起，下一次把下蹲放慢一点。'
        else:
            finding='这次下蹲和起身没有明显的快慢差。'
            cue='下一次保持这个节奏。'
        total=up['end']-down['start']
        advice=finding+(selected['cue'] if selected else cue)
        span='正面可见段' if front else '整次'
        basis=f"{span} {total:.2f} 秒，下蹲 {down['seconds']:.2f} 秒，起身 {up['seconds']:.2f} 秒。"
        endpoint='髋回到起始高度附近' if front else '站起'
        details.insert(0,f"从 {down['start']:.2f} 秒开始下蹲，到 {up['end']:.2f} 秒{endpoint}，共 {total:.2f} 秒。")
        details.append('比较平均速度时，起点和终点各留一个采样间隔。两段的速度范围重叠时，记为没有明显快慢差。')
    elif phases:
        advice='这段没看清完整蹲起。下一次从站直拍到重新站直。'
        basis='拍到的部分为'+'，'.join(f"{label} {p['seconds']:.2f} 秒" for label,p in phases.items())+'。'
    else:
        return topic('tempo','蹲起节奏','蹲起过程','站直后再开始蹲，起身站稳了再结束拍摄。','这段还读不出连续的下蹲或起身时间。',details=details)
    if selected and '下蹲' in phases:
        details.append('已选下降节奏目标。'+selected['cue'])
    source=next((r for r,n in rows if r['source_seconds']==peak),None)
    return topic('tempo','蹲起节奏','蹲起过程',advice,basis,source,details=details,values=phases)


def full_review(samples, w, observations, e):
    side=e.get('reference_leg')
    chain=(w.get('knee_chains') or {}).get(side) or {}
    start=min(chain['start'],w['start']) if finite(chain.get('start')) else w['start']
    if w['view']=='front':
        # Stance and toe direction describe the opening pose. Only motion
        # measurements use the departure from that pose as their start.
        start=w.get('standing_start',w['start'])
    end=max(chain['end'],w['end']) if finite(chain.get('end')) else w['end']
    rows=[]
    for row in samples:
        if not start<=row['source_seconds']<=end:
            continue
        # Leave missing/mismatched frames in the time series to break continuity.
        valid=not row.get('reason') and row.get('track_id')==w['track_id'] and row.get('view')==w['view']
        n=native(row,observations) if valid else {}
        rows.append((row if valid else {'source_seconds':row['source_seconds'],'frame_id':row['frame_id'],'reason':'unavailable'},n))
    anchor,n=next(((r,n) for r,n in rows if r['frame_id']==w['anchor_frame_id']),(None,{}))
    if w['view']=='front':
        first,n0=next(((r,n) for r,n in rows if r['source_seconds']==start),(None,{}))
        return [front_heading(rows,{**w,'start':start}),front_stance(first,n0),
                knee_travel(rows,w),tempo_topic(rows,w,e)]
    return [knee_toe(rows,e),depth_topic(e,anchor,n),tempo_topic(rows,w,e)]
