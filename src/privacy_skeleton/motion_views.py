"""Experimental offline orientation segments from current COCO body evidence.

No images, identity recognition, inferred depth or coordinate interpolation.
Thresholds are engineering candidates, not anatomical standards. Temporal
context changes labels only; all measurements still use their own source frame.
"""
from __future__ import annotations
import math
import statistics

VERSION = 'motion-view-segmentation-v3'
PARAMETERS = {'front_shoulder_min': .50, 'front_hip_min': .30,
              'side_shoulder_max': .34, 'side_hip_max': .29,
              'window_seconds': .2, 'minimum_stable_seconds': .5,
              'minimum_samples': 3, 'maximum_observation_gap': .21,
              'maximum_turn_seconds': 4., 'minimum_torso_pixels': 12.,
              'profile_shoulder_perpendicular_max': .42,
              'profile_hip_perpendicular_max': .35,
              'profile_nose_offset_min': .65,
              'profile_eye_span_max': .04,
              'profile_ear_offset_min': .08,
              'profile_ear_span_max': .10,
              'profile_compact_hip_max': .25,
              'stability_context_seconds': .75,
              'stability_support_samples': 6,
              'stability_max_missing_seconds': .4}


def orientation_evidence(rows, detected, width, height, owner):
    if detected != 1 or len(rows) != 1:
        return None
    row=rows[0]
    if row.get('observed') is not True or row.get('track_id') != owner:
        return None
    xy,eligible=row.get('kpts_xy',[]),row.get('joint_eligibility',[])
    def point(i):
        if i>=len(xy) or i>=len(eligible) or not eligible[i]:return None
        p=xy[i]
        if len(p)!=2 or any(type(v) not in (int,float) or not math.isfinite(v) or not 0<v<1 for v in p):return None
        return p[0]*width,p[1]*height
    ls,rs,lh,rh=[point(i) for i in (5,6,11,12)]
    if any(p is None for p in (ls,rs,lh,rh)):return None
    torso=(math.dist(ls,lh)+math.dist(rs,rh))/2
    if torso<PARAMETERS['minimum_torso_pixels']:return None
    nose,le,re=[point(i) for i in (0,1,2)]
    face_balanced=False;nose_offset=None
    if all(p is not None for p in (nose,le,re)):
        eyes=math.dist(le,re)
        if eyes>1:
            along=((nose[0]-(le[0]+re[0])/2)*(re[0]-le[0])+(nose[1]-(le[1]+re[1])/2)*(re[1]-le[1]))/eyes**2
            face_balanced=abs(along)<.8 and eyes/torso>.055
            nose_offset=abs(along)
    # Measure bilateral width perpendicular to the current torso axis. A
    # vertical shoulder offset from leaning is not extra frontal body width.
    axis=((ls[0]+rs[0]-lh[0]-rh[0])/2,(ls[1]+rs[1]-lh[1]-rh[1])/2)
    axis_length=math.hypot(*axis)
    def transverse(a,b):
        return (abs((a[0]-b[0])*axis[1]-(a[1]-b[1])*axis[0])/axis_length/torso
                if axis_length>1 else None)
    # In profile the two eye points can coincide. Dividing by that baseline
    # would amplify pixel noise. Check both ears against the nose instead.
    ear_direction = None
    left_ear, right_ear = point(3), point(4)
    if all(p is not None for p in (nose, le, re, left_ear, right_ear)):
        offsets = [(ear[0] - nose[0]) / torso for ear in (left_ear, right_ear)]
        if (math.dist(le, re) <= PARAMETERS['profile_eye_span_max'] * torso
                and math.dist(left_ear, right_ear) <= PARAMETERS['profile_ear_span_max'] * torso
                and offsets[0] * offsets[1] > 0
                and min(map(abs, offsets)) >= PARAMETERS['profile_ear_offset_min']):
            ear_direction = 1 if offsets[0] > 0 else -1
    return {'shoulder_ratio':round(math.dist(ls,rs)/torso,5),
            'hip_ratio':round(math.dist(lh,rh)/torso,5),
            'face_balanced':face_balanced,'track_id':owner,
            'shoulder_perpendicular_ratio':transverse(ls,rs),
            'hip_perpendicular_ratio':transverse(lh,rh),
            'nose_offset':nose_offset,
            'profile_ear_direction':ear_direction,
            'torso_pixels':torso}


def classify(evidence):
    if evidence is None:return None
    p=PARAMETERS;s,h=evidence['shoulder_ratio'],evidence['hip_ratio']
    if s>=p['front_shoulder_min'] and h>=p['front_hip_min'] and evidence['face_balanced']:return 'front'
    if s<=p['side_shoulder_max'] and h<=p['side_hip_max']:return 'side'
    shoulder=evidence.get('shoulder_perpendicular_ratio')
    hip=evidence.get('hip_perpendicular_ratio');nose=evidence.get('nose_offset')
    if (shoulder is not None and hip is not None and nose is not None and
            shoulder<=p['profile_shoulder_perpendicular_max'] and
            hip<=p['profile_hip_perpendicular_max'] and nose>=p['profile_nose_offset_min']):return 'side'
    return None


def supported_fragments(samples,evidence,candidates):
    """Stabilize current valid labels across short detection interruptions.

    Missing samples stay missing. This support never authorizes a turn across
    a missing observation, nor crosses a source gap, track or scale change.
    """
    p=PARAMETERS;groups=[];current=[];last=None
    for i,(sample,item) in enumerate(zip(samples,evidence)):
        source_gap=i>0 and sample['source_seconds']-samples[i-1]['source_seconds']>p['maximum_observation_gap']
        broken=source_gap
        if item is not None and last is not None:
            previous=evidence[last]
            broken=broken or (sample['source_seconds']-samples[last]['source_seconds']>p['stability_max_missing_seconds']+1e-6 or
                              item['track_id']!=previous['track_id'] or not .5<=item['torso_pixels']/previous['torso_pixels']<=2.)
        if broken:
            if current:groups.append(current)
            current=[];last=None
        if item is not None:current.append(i);last=i
    if current:groups.append(current)
    supported=set()
    for group in groups:
        for i in group:
            label=candidates[i]
            if label is None:continue
            t=samples[i]['source_seconds']
            nearby=[j for j in group if abs(samples[j]['source_seconds']-t)<=p['stability_context_seconds']+1e-6]
            # An observed oblique or opposing view is evidence against holding
            # a stable direction; absence alone is never a direction vote.
            if any(candidates[j]!=label for j in nearby):continue
            if (len(nearby)>=p['stability_support_samples'] and
                    samples[nearby[-1]]['source_seconds']-samples[nearby[0]]['source_seconds']>=p['minimum_stable_seconds']):
                supported.add(i)
    return supported


def _confirm_compact_profiles(samples, evidence, labels, group):
    """Accept only observed profiles bounded by same-direction side views."""
    left = None
    for i, label in enumerate(labels):
        if label is None:
            continue
        if (left is not None and i > left + 1 and label == labels[left] == 'side'
                and group[left] == group[i]
                and samples[i]['source_seconds'] - samples[left]['source_seconds']
                    <= PARAMETERS['stability_context_seconds']):
            direction = evidence[left].get('profile_ear_direction')
            span = evidence[left+1:i]
            if (direction and evidence[i].get('profile_ear_direction') == direction
                    and all(e.get('profile_ear_direction') == direction
                            and e.get('shoulder_perpendicular_ratio') is not None
                            and e.get('hip_perpendicular_ratio') is not None
                            and e['shoulder_perpendicular_ratio'] <= PARAMETERS['profile_shoulder_perpendicular_max']
                            and e['hip_perpendicular_ratio'] <= PARAMETERS['profile_compact_hip_max']
                            for e in span)):
                labels[left+1:i] = ['side'] * len(span)
        left = i


def segment_views(samples, evidence, duration, *, confirm_profiles=False):
    """Same-track centered temporal evidence; invalid frames never get filled."""
    n=len(samples);labels=[None]*n;blocks=[];block=[]
    for i,(sample,e) in enumerate(zip(samples,evidence)):
        broken=e is None
        if block and not broken:
            last=block[-1];a=evidence[last]
            broken=(sample['source_seconds']-samples[last]['source_seconds']>PARAMETERS['maximum_observation_gap'] or e['track_id']!=a['track_id'] or
                    not .5<=e['torso_pixels']/a['torso_pixels']<=2.)
        if broken and block:blocks.append(block);block=[]
        if e is not None:block.append(i)
    if block:blocks.append(block)
    group=[None]*n
    for group_id,block in enumerate(blocks):
        left=0;right=0
        for pos,i in enumerate(block):
            group[i]=group_id;t=samples[i]['source_seconds'];radius=PARAMETERS['window_seconds']
            while left<pos and samples[block[left]]['source_seconds']<t-radius:left+=1
            right=max(right,pos)
            while right+1<len(block) and samples[block[right+1]]['source_seconds']<=t+radius:right+=1
            neighborhood=[evidence[j] for j in block[left:right+1]]
            smooth={**evidence[i],'shoulder_ratio':statistics.median(x['shoulder_ratio'] for x in neighborhood),
                    'hip_ratio':statistics.median(x['hip_ratio'] for x in neighborhood)}
            labels[i]=classify(smooth)
    if confirm_profiles:
        _confirm_compact_profiles(samples, evidence, labels, group)
    def runs(values):
        start=0
        while start<n:
            end=start+1
            while end<n and values[end]==values[start] and group[end]==group[start]:end+=1
            yield start,end,values[start]
            start=end
    supported=supported_fragments(samples,evidence,labels)
    for a,b,label in list(runs(labels)):
        if label and (b-a<PARAMETERS['minimum_samples'] or samples[b-1]['source_seconds']-samples[a]['source_seconds']<PARAMETERS['minimum_stable_seconds']):
            for i in range(a,b):
                if i not in supported:labels[i]=None
    stable=[(a,b,label) for a,b,label in runs(labels) if label]
    for (a,b,first),(c,d,second) in zip(stable,stable[1:]):
        if first==second or b==c or samples[c]['source_seconds']-samples[b-1]['source_seconds']>PARAMETERS['maximum_turn_seconds']:continue
        if group[b-1] is None or any(group[i]!=group[b-1] for i in range(b,c+1)):continue
        # Only a witnessed change between distinct stable views is a turn.
        # Missing/ambiguous people, gaps, and an unbounded oblique hold stay unknown.
        for i in range(b,c):labels[i]='turn'
    segments=[]
    def append(view,start,end,a,b,block_id):
        if end<=start:return
        if segments and segments[-1]['view']==view and segments[-1].get('_group')==block_id and abs(segments[-1]['end']-start)<1e-5:
            segments[-1].update(end=round(end,6),sample_end=b)
        else:segments.append(dict(view=view,start=round(start,6),end=round(end,6),sample_start=a,sample_end=b,_group=block_id))
    if samples and samples[0]['source_seconds']>0:append('unknown',0,samples[0]['source_seconds'],None,None,None)
    for i,s in enumerate(samples):
        t=s['source_seconds'];next_t=samples[i+1]['source_seconds'] if i+1<n else duration
        end=min(next_t,t+PARAMETERS['maximum_observation_gap'],duration)
        append(labels[i] or 'unknown',t,end,i,i+1,group[i])
        if end<next_t:append('unknown',end,next_t,None,None,None)
    for s in segments:s.pop('_group')
    if not samples:return {'version':VERSION,'segments':[],'labels':[],'unknown_ratio':1.}
    return {'version':VERSION,'segments':segments,'labels':labels,
            'unknown_ratio':round(sum(x is None for x in labels)/n,4),
            'parameters':dict(PARAMETERS),'quality_verified':False,
            'lookahead':'offline_centered_view_labels_only; no coordinate filling'}
