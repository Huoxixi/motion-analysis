"""Current face/hand contradiction check for selected-subject head artwork.

No head is tracked, frozen, hidden or synthesized. Only an already qualified
current pose head can replace a conflicting detector center; its scale remains
the detector's existing scale, so radius-transition history is unaffected.
"""
from copy import deepcopy
import numpy as np
from .hands import RAW_RESPONSE_SEMANTICS

VERSION='current-head-face-hand-center-consistency-v2-box'


def resolve_head_center(row, detector, pose, width, height):
    audit=dict(version=VERSION,changed=False,reason='no_positive_current_contradiction',
               retained_history=0,lookahead_frames=0,radius_changed=False)
    if detector is None or pose is None or not row.get('observed',True):return detector,audit
    xy=np.asarray(row.get('kpts_xy'),float);scores=np.asarray(row.get('kpts_score'),float)
    flags=np.asarray(row.get('joint_eligibility'),bool)
    if xy.shape!=(17,2) or scores.shape!=(17,) or flags.shape!=(17,):return detector,audit
    valid=flags&np.isfinite(xy).all(1)&(xy>0).all(1)&(xy<1).all(1)&np.isfinite(scores)&(scores>=.5)
    if row.get('response_semantics')!=RAW_RESPONSE_SEMANTICS:valid&=scores<=1
    face=np.flatnonzero(valid[:5])
    if len(face)<3 or not valid[0] or not valid[1:3].any() or not valid[3:5].any():return detector,audit
    center=np.asarray(detector['center'],float)*[width,height]
    radius=detector['display_radius_pixels']
    if not np.isfinite(center).all() or not np.isfinite(radius) or radius<=0:return detector,audit
    box=np.asarray(detector.get('detector_box'),float)
    if box.shape!=(4,) or not np.isfinite(box).all() or (box[2:]<=box[:2]).any():return detector,audit
    pixels=xy*[width,height]
    inside=(pixels>=box[:2]).all(1)&(pixels<=box[2:]).all(1)
    # Disjoint qualified face plus a current wrist inside the detector circle
    # is positive contradictory evidence, unlike missing face observations.
    if inside[face].any():return detector,audit
    wrists=[j for j in [9,10] if valid[j] and inside[j]]
    if not wrists:return detector,audit
    current=np.asarray(pose['center'],float)
    if current.shape!=(2,) or not np.isfinite(current).all():return detector,audit
    result=deepcopy(detector);delta=current-np.asarray(detector['center'])
    result['center']=current.tolist()
    result['outline']=(np.asarray(detector['outline'])+delta).tolist()
    audit.update(changed=True,reason='detector_box_contains_wrist_but_no_qualified_face',
                 qualified_face_points=len(face),conflicting_wrists=wrists,
                 detector_center=list(detector['center']),selected_current_pose_center=current.tolist())
    return result,audit
