"""Foot-local image ground-direction evidence and joint side-view geometry.

No world-plane reconstruction, knee-over-toe rule, or calibrated visibility.
Image edges are matched to a currently qualified heel/forefoot footprint.
"""
import math
from statistics import median
import cv2
import numpy as np
from .feet import qualified_foot
import json
from .paths import project_path

VERSION='squat-foot-local-ground-v1'
REFERENCE=json.loads(project_path('configs/squat-ground-reference.json').read_text(encoding='utf-8'))

def parallel_depth_state(value, band):
    """Apply the project goal to one qualified low point and its perturbation interval."""
    if (not isinstance(band, (list, tuple)) or len(band) != 2
            or not all(type(v) in (int, float) and math.isfinite(v) for v in (value, *band))
            or not -90 <= band[0] <= value <= band[1] <= 90):
        return 'unknown'
    limit = REFERENCE['parallel_tolerance_deg']
    if -limit < band[0] and band[1] < limit:
        return 'met'
    if band[1] < -limit or band[0] > limit:
        return 'outside'
    return 'boundary'


def line_angle(line,width,height):
    a,b=np.asarray(line,float)*[width,height]
    angle=math.degrees(math.atan2(b[1]-a[1],b[0]-a[0]))
    return (angle+90)%180-90


def detect_ground(frame,native):
    h,w=frame.shape[:2];out={'version':VERSION,'by_side':{}}
    for side in ('left','right'):
        result={'status':'unavailable','reason':'foot_landmarks_unavailable'}
        out['by_side'][side]=result
        foot=native.get('feet',{}).get(side)
        geometry=qualified_foot(foot,w,h)
        hip_i,knee_i,ankle_i=(11,13,15) if side=='left' else (12,14,16)
        flags=native.get('joint_eligibility',[]);body=native.get('kpts_xy',[])
        body_available=all(i<len(flags) and flags[i] and i<len(body) for i in (hip_i,knee_i,ankle_i))
        if geometry is None or not all(geometry[1][i] for i in (0,3)):
            if not body_available:continue
            hip,knee,ankle=np.asarray([body[i] for i in (hip_i,knee_i,ankle_i)])*[w,h]
            length=.45*float(np.linalg.norm(knee-ankle));direction=1 if knee[0]>=hip[0] else -1
            heel=ankle-[direction*.2*length,0];toe=heel+[direction*length,0]
            locator='qualified_body_ankle_foot_region_only';max_offset=1.
        elif all(geometry[1][i] for i in (1,2)):
            xy=np.asarray(foot['kpts_xy'],float)*[w,h];heel=xy[3]
            toe=(xy[1]+xy[2])/2
            locator='qualified_heel_forefoot';max_offset=.55
        else:
            # Missing toes never define a ground angle. A qualified knee/ankle
            # only locates an RGB search region; the observed edge sets angle.
            if not body_available:continue
            xy=np.asarray(foot['kpts_xy'],float)*[w,h];heel=xy[3]
            hip,knee,ankle=np.asarray([body[i] for i in (hip_i,knee_i,ankle_i)])*[w,h]
            length=.45*float(np.linalg.norm(knee-ankle));direction=1 if knee[0]>=hip[0] else -1
            toe=heel+[direction*length,0];locator='qualified_heel_ankle_foot_region_only';max_offset=.55
        axis=toe-heel;length=float(np.linalg.norm(axis))
        if length<16:
            result['reason']='foot_projection_too_small';continue
        axis/=length;normal=np.array([-axis[1],axis[0]])
        if normal[1]<0:normal=-normal
        if abs(normal[1])<.65:
            result['reason']='foot_direction_not_side_ground';continue
        x0,y0=np.maximum(0,np.floor(np.minimum(heel,toe)-length*.55)).astype(int)
        x1,y1=np.minimum([w,h],np.ceil(np.maximum(heel,toe)+length*max(.55,max_offset))).astype(int)
        gray=cv2.cvtColor(frame[y0:y1,x0:x1],cv2.COLOR_BGR2GRAY)
        lines=cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD).detect(gray)[0]
        candidates=[]
        for raw in [] if lines is None else lines.reshape(-1,4):
            a=raw[:2]+[x0,y0];b=raw[2:]+[x0,y0];delta=b-a;seg_length=np.linalg.norm(delta)
            if seg_length<max(12,length*.55):continue
            agreement=abs(float(delta@axis))/seg_length
            if agreement<math.cos(math.radians(18)):continue
            t=np.sort(np.array([(a-heel)@axis,(b-heel)@axis]))/length
            overlap=max(0.,min(t[1],1.)-max(t[0],0.))
            offset=float(((a+b)/2-heel)@normal)/length
            if overlap<.55 or not -.08<=offset<=max_offset:continue
            score=overlap-.25*max(0.,offset)/max_offset-.15*(1-agreement)/(1-math.cos(math.radians(18)))
            line=(np.asarray([a,b])/[w,h]).tolist();angle=line_angle(line,w,h)
            if abs(angle)>30:continue
            candidates.append({'line':line,'angle_deg':angle,'foot_overlap':overlap,'sole_offset':offset,'score':score})
        if not candidates:
            result['reason']='no_contact_edge_support';continue
        candidates.sort(key=lambda c:c['score'],reverse=True);best=candidates[0]
        ambiguous=any(c['score']>=best['score']-.08 and abs(c['angle_deg']-best['angle_deg'])>6 for c in candidates[1:])
        if ambiguous:
            result.update(reason='ambiguous_contact_edges',candidate_count=len(candidates));continue
        result.update(status='candidate',reason=None,**{k:best[k] for k in ('line','angle_deg','foot_overlap','sole_offset')},
                      method='current_foot_region_and_local_image_edge',region_locator=locator,candidate_count=len(candidates),
                      world_plane_calibrated=False,contact_certified=False)
    return out


def check_ground_sequence(anchor, neighbours, side):
    """Check an anchor line against the same foot. Never borrow or confirm a line."""
    def candidate(n):
        return (n.get('ground') or {}).get('by_side',{}).get(side,{})
    current = candidate(anchor)
    if current.get('status') != 'candidate':
        return {'status':'unavailable','reason':current.get('reason','no_anchor_line')}
    w,h = anchor['width'],anchor['height']
    line = current['line']
    angle = line_angle(line,w,h)
    x,y = (np.mean(line,axis=0)*[w,h]).tolist()
    if abs(angle)>30 or math.dist(*np.multiply(line,[w,h]))<16:
        return {'status':'unavailable','reason':'weak_anchor_line'}
    evidence = []
    for dt,n in neighbours:
        g = candidate(n)
        if (n.get('reason') or n.get('width')!=w or n.get('height')!=h
                or g.get('status')!='candidate'):
            continue
        other = g['line']
        theta = line_angle(other,w,h)
        if abs(theta)>30 or math.dist(*np.multiply(other,[w,h]))<16:
            continue
        px,py = other[0][0]*w,other[0][1]*h
        offset = py + (x-px)*math.tan(math.radians(theta))-y
        evidence.append((dt,theta,offset))
    before = [a for t,a,_ in evidence if t<0]
    after = [a for t,a,_ in evidence if t>0]
    support = sum(abs(a-angle)<=2 and abs(d)<=.015*h for _,a,d in evidence)
    stats = dict(support=support,observed=len(evidence))
    if min(len(before),len(after))<2:
        state='limited'
    elif abs(median(before)-median(after))>2 or support*2<=len(evidence):
        return dict(status='unavailable',reason='ground_inconsistent',**stats)
    else:
        state='consistent'
    return dict(current,angle_deg=angle,sequence=state,**stats)


def thigh_geometry(hip, knee, ground_line, width, height):
    """Inclination from the two observed thigh endpoints and the local ground."""
    thigh=np.asarray(knee,float)-np.asarray(hip,float)
    if np.linalg.norm(thigh)<2:
        return None
    phi=math.radians(line_angle(ground_line,width,height))
    tangent=np.array([math.cos(phi),math.sin(phi)])
    down=np.array([-math.sin(phi),math.cos(phi)])
    alpha=math.degrees(math.atan2(thigh@down,abs(thigh@tangent)))
    # Sensitivity scenarios for the selected line and the projected thigh.
    # Each endpoint may move one image pixel in any direction. For a segment
    # of length L the difference vector may move two pixels, giving asin(2/L).
    # The 2-degree ground rotation is the reproduced audit case, not an error estimate.
    line_pixels = np.asarray(ground_line, float) * [width, height]
    def endpoint_angle(length):
        return math.degrees(math.asin(min(1., 2.0 / max(length, 2.0))))
    swing = max(2., endpoint_angle(np.linalg.norm(line_pixels[1] - line_pixels[0])))
    swing += endpoint_angle(np.linalg.norm(thigh))
    return {'thigh_above_parallel_deg':round(alpha,6),
            'thigh_sensitivity_deg':[round(alpha-swing,6),round(alpha+swing,6)]}


def joint_geometry(points,ground_line,width,height):
    """Hip/knee/ankle: parallel thigh plus a smaller internal knee angle.

    For a conventional side squat, knee_internal=90+thigh_above_parallel-shank_forward.
    All angles are in the observed image plane after local ground rotation.
    """
    hip,knee,ankle=np.asarray(points,float)*[width,height]
    phi=math.radians(line_angle(ground_line,width,height))
    tangent=np.array([math.cos(phi),math.sin(phi)]);up=np.array([math.sin(phi),-math.cos(phi)])
    facing=1 if (knee-hip)@tangent>=0 else -1
    thigh=knee-hip;shank=knee-ankle
    if min(np.linalg.norm(thigh),np.linalg.norm(shank))<2:return None
    a=hip-knee;b=ankle-knee
    internal=math.degrees(math.atan2(abs(a[0]*b[1]-a[1]*b[0]),a@b))
    depth=thigh_geometry(hip,knee,ground_line,width,height)
    alpha=depth['thigh_above_parallel_deg']
    beta=math.degrees(math.atan2(facing*(shank@tangent),shank@up))
    identity_error=internal-(90+alpha-beta)
    return {**depth,'knee_internal_deg':round(internal,6),
            'knee_flexion_deg':round(180-internal,6),'shank_forward_deg':round(beta,6),
            'ground_image_angle_deg':round(math.degrees(phi),6),'joint_identity_error_deg':round(identity_error,6),
            'conventional_side_geometry':abs(identity_error)<1e-4,'world_angle_calibrated':False}


def joint_feedback(geometry):
    alpha=geometry['thigh_above_parallel_deg'];gamma=geometry['knee_internal_deg']
    beta=geometry['shank_forward_deg'];tol=REFERENCE['parallel_tolerance_deg']
    if not geometry['conventional_side_geometry']:
        return {'depth':'unknown','decision':'geometry_unmatched','headline':'当前姿态需核对',
                'text':'请核对地面线与髋、膝、踝位置，再进行侧面联合比较。'}
    if alpha>tol:
        return {'depth':'above_parallel','decision':'depth_first','headline':'大腿尚未蹲到平行',
                'text':f'大腿仍高于地面方向约{alpha:.0f}°，这是本帧的大腿方向。'}
    if alpha < -tol:
        return {'depth':'below_parallel','decision':'depth_first','headline':'大腿已低于平行位置',
                'text':f'大腿已低于地面方向约{-alpha:.0f}°，这是本帧的大腿方向。'}
    lo,hi=REFERENCE['shank_forward_range_deg'];margin=REFERENCE['comparison_margin_deg']
    # At the CURRENT thigh inclination, infer the knee interval corresponding
    # to the demonstration shank tilt. A smaller knee angle alone is not a fault.
    expected=[90+alpha-hi,90+alpha-lo]
    if beta>hi+margin:
        decision='more_forward_than_demo';extra=beta-hi
        text=(f'大腿已接近平行，但同等大腿姿态下膝内角更小，小腿比示范多前倾约{extra:.0f}°。'
              '该差值描述画面姿态，体段比例和站距也会影响读数。')
    else:
        decision='no_excess_forward_evidence'
        text='大腿已接近平行；结合膝内角，小腿前倾未明显超过这段示范。可回看同深度的腿部姿态。'
    return {'depth':'parallel','decision':decision,'headline':'大腿接近平行地面',
            'text':text,'expected_knee_internal_at_current_thigh_deg':[round(v,3) for v in expected],
            'observed_knee_internal_deg':gamma,'inferred_shank_forward_deg':beta,
            'demonstration_shank_range_deg':[lo,hi],'comparison_margin_deg':margin,
            'universal_posture_verdict':False}
