"""Side-view arm qualification and head artwork from current observations."""
from copy import deepcopy
import math
import numpy as np
from .motion_subject import torso_length,box_value
from .head_geometry import head_geometry,project_head,paint_head,draw_head,PROFILE_PARAMETERS

VERSION='motion-profile-head-arms-v2-radius-transition'
PARAMETERS={'arm_segment_to_torso_limit':1.3,'narrow_shoulders_torso_ratio':.5,
            'head_legacy_radius_floor_torso_ratio':.12,
            'profile_head':PROFILE_PARAMETERS}

def restore_motion_arms(raw_rows,guarded_rows,width,height,owner):
    result=deepcopy(guarded_rows);restored=0
    for raw,row in zip(raw_rows,result):
        if (owner is None or raw.get('observed') is not True or
            raw.get('track_id')!=owner or row.get('track_id')!=owner):continue
        torso=torso_length(raw,width,height);box=box_value(raw)
        if torso is None or box is None:continue
        xy=np.asarray(raw['kpts_xy'],float)*[width,height]
        score=np.asarray(raw['kpts_score'],float)
        shoulder=float(np.linalg.norm(xy[5]-xy[6]))
        if not 8<=shoulder<PARAMETERS['narrow_shoulders_torso_ratio']*torso:continue
        size=box[2:]-box[:2]
        valid=(np.asarray(raw['joint_eligibility'],bool)&np.isfinite(xy).all(axis=1)&np.isfinite(score)&(score>=.5)&
               (xy>0).all(axis=1)&(xy<[width,height]).all(axis=1)&
               (xy>=box[:2]-.25*size).all(axis=1)&(xy<=box[2:]+.25*size).all(axis=1))
        flags=row['joint_eligibility']
        for anchor,elbow,wrist in ((5,7,9),(6,8,10)):
            if not flags[anchor] or not all(valid[i] for i in (anchor,elbow,wrist)):continue
            if max(np.linalg.norm(xy[anchor]-xy[elbow]),np.linalg.norm(xy[elbow]-xy[wrist]))>PARAMETERS['arm_segment_to_torso_limit']*torso:continue
            for i in (elbow,wrist):
                if not flags[i]:flags[i]=True;restored+=1
    return result,restored

def profile_head_geometry(row,width,height,owner,*,partial_frame=False):
    legacy=head_geometry(row,width,height,partial_frame=partial_frame)
    if owner is None or row.get('track_id')!=owner or row.get('observed') is not True:return legacy
    torso=torso_length(row,width,height)
    if torso is None:return legacy
    xy=np.asarray(row['kpts_xy'],float)*[width,height]
    if np.linalg.norm(xy[5]-xy[6])>=PARAMETERS['narrow_shoulders_torso_ratio']*torso:return legacy
    # Keep existing adequately sized heads exactly, never shrink a valid one.
    if legacy and legacy['display_radius_pixels']>=PARAMETERS['head_legacy_radius_floor_torso_ratio']*torso:return legacy
    candidate=head_geometry(row,width,height,profile_radius=True)
    return candidate if candidate is not None else legacy

_CURRENT_HEAD = object()

def make_profile_head_drawer(owner,base_drawer=None,*,prepared_geometry=_CURRENT_HEAD,fill=True):
    # A prepared head is immutable per frame, so the safe and transparent
    # canvases never advance a temporal filter twice for the same observation.
    frozen = (prepared_geometry if prepared_geometry is _CURRENT_HEAD
              else deepcopy(prepared_geometry))
    def drawer(image,row,width,height,project):
        if owner is None or row.get('track_id')!=owner:
            return (base_drawer or draw_head)(image,row,width,height,project)
        geometry=(profile_head_geometry(row,width,height,owner)
                  if frozen is _CURRENT_HEAD else frozen)
        paint_head(image,project_head(geometry,project),fill=fill)
    return drawer
