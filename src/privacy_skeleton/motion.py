"""Bounded, source-timed 2D exercise measurements; no clinical pose standards.

Only current qualified model observations are consumed. No coordinate filling,
interpolation, visibility certification or cross-person selection is performed.
Event thresholds below are engineering segmentation hypotheses, not advice.
"""
from __future__ import annotations

from copy import copy, deepcopy
import json
import math
import statistics

from .paths import project_path
from .motion_views import orientation_evidence, classify, segment_views
from .motion_subject import MotionSubjectLock, MotionSubjectScan, box_value, restore_motion_legs, VERSION as SUBJECT_VERSION
from .motion_upper_body import restore_motion_arms,make_profile_head_drawer,profile_head_geometry,VERSION as UPPER_VERSION
from .head_size_transition import HeadSizeTransition,VERSION as HEAD_SIZE_VERSION,PARAMETERS as HEAD_SIZE_PARAMETERS
from .head_center_consistency import resolve_head_center,VERSION as HEAD_CENTER_VERSION
from .motion_summary import phase_tempo_summary
from .motion_repetitions import FLEXION, REACH, pulldown_review
from .squat_assessment import capture_observation, assess_squat
from .squat_stepping import separate_stepping
from .squat_ground import detect_ground
from .squat_practice_evaluation import leg_support

VERSION = 'motion-measurements-2d-v4'
DEFAULT_SUBJECT_MODE = 'foreground_v2'
MAX_SAMPLES = 1801
MAX_SECONDS = 60
RUN_TASKS = ('treadmill_run', 'outdoor_run')
TASKS = ('bodyweight_squat', 'goblet_squat', 'lat_pulldown', *RUN_TASKS, 'other')
MAX_GAP_SECONDS = .2
SEGMENTATION = {'squat_extended_deg': 20, 'squat_bent_deg': 40,
                'squat_min_excursion_deg': 20, 'squat_min_seconds': .4,
                'squat_max_seconds': 15, 'ankle_difference_leg_ratio': .08,
                'run_min_interval_seconds': .15, 'run_max_interval_seconds': 1.25,
                'run_min_events': 8, 'run_min_sample_hz': 14.5,
                'run_min_source_fps': 30}
METRICS = {
    'knee_internal_deg': {'label': '膝内角投影', 'unit': '度', 'definition': '髋—膝—踝三点夹角'},
    'knee_flexion_deg': {'label': '膝屈曲投影', 'unit': '度', 'definition': '180减去膝内角投影'},
    'hip_internal_deg': {'label': '髋内角投影', 'unit': '度', 'definition': '肩—髋—膝三点夹角'},
    'trunk_tilt_deg': {'label': '躯干倾斜投影', 'unit': '度', 'definition': '同侧髋至肩与图像向上方向的无符号夹角；相机需调平'},
    'shank_tilt_deg': {'label': '小腿倾斜投影', 'unit': '度', 'definition': '同侧踝至膝与图像向上方向的无符号夹角'},
    'elbow_internal_deg': {'label': '肘内角投影', 'unit': '度', 'definition': '肩—肘—腕三点夹角'},
    FLEXION: {'label': '肘屈曲投影', 'unit': '度', 'definition': '180减去肘内角投影'},
    REACH: {'label': '腕相对肩的高度', 'unit': '%躯干长', 'definition': '腕相对同侧肩沿髋至肩轴的二维投影，以同侧躯干长为单位'},
    'shoulder_tilt_deg': {'label': '肩线倾斜投影', 'unit': '度', 'definition': '正面肩线相对图像水平线的锐角；不是躯干旋转'},
}


def reference_library():
    return json.loads(project_path('configs/motion-reference.json').read_text('utf-8'))


def validate_config(value):
    required = {'task', 'view', 'side', 'source_fps', 'duration_seconds'}
    if not isinstance(value, dict) or not required <= set(value) or set(value)-required-{'capture_confirmed','segments','subject_mode','analysis_range','subject_selection','analysis_mode','analysis_hz','subject_pose_scope','source_rate_basis','sampling_strategy'}:
        raise ValueError('invalid_motion_config')
    if 'sampling_strategy' in value and (value['sampling_strategy'] != 'squat_observed_low_v1'
            or value.get('analysis_mode') != 'quick' or value['task'] != 'bodyweight_squat'):
        raise ValueError('invalid_motion_sampling')
    if 'source_rate_basis' in value and value['source_rate_basis'] not in ('constant','average','declared','manual','unverified'):
        raise ValueError('invalid_motion_source_rate')
    if value['task'] not in TASKS or value['view'] not in ('side', 'front', 'auto') or value['side'] not in ('left', 'right', 'auto'):
        raise ValueError('invalid_motion_config')
    for key, low, high in (('source_fps', 1, 240), ('duration_seconds', .1, MAX_SECONDS)):
        number = value[key]
        if type(number) not in (int, float) or not math.isfinite(number) or not low <= number <= high:
            raise ValueError('invalid_motion_config')
    if 'capture_confirmed' in value and type(value['capture_confirmed']) is not bool:
        raise ValueError('invalid_motion_config')
    if 'analysis_mode' in value or 'analysis_hz' in value:
        mode, hz = value.get('analysis_mode'), value.get('analysis_hz')
        full_rate = min(value['source_fps'], 30)
        stride = max(1, min(4, math.floor(full_rate / 7.49))) if mode == 'quick' else 1
        if (mode not in ('full', 'quick') or (mode == 'quick' and value['task'] in RUN_TASKS)
                or type(hz) not in (int, float) or not math.isfinite(hz)
                or not math.isclose(hz, full_rate / stride, rel_tol=1e-8)):
            raise ValueError('invalid_motion_sampling')
    result=deepcopy(value)
    interval=result.get('analysis_range')
    if interval is not None:
        if (not isinstance(interval,dict) or set(interval)!={'start','end'} or
            any(type(interval[k]) not in (int,float) or not math.isfinite(interval[k]) for k in ('start','end')) or
            not 0<=interval['start']<interval['end']<=result['duration_seconds'] or
            interval['end']-interval['start']<.1):
            raise ValueError('invalid_motion_analysis_range')
    result.setdefault('subject_mode',DEFAULT_SUBJECT_MODE)
    if result['subject_mode'] not in ('single_person','foreground_v1','foreground_v2'):
        raise ValueError('invalid_motion_subject_mode')
    selection = result.get('subject_selection')
    if 'subject_pose_scope' in result and (result['subject_pose_scope'] not in ('selected_if_isolated','selected_subject_only')
            or selection is None or result['subject_mode'] != 'foreground_v2'):
        raise ValueError('invalid_motion_subject_scope')
    if selection is not None:
        start, end = (interval['start'], interval['end']) if interval else (0, result['duration_seconds'])
        if (result['subject_mode'] != DEFAULT_SUBJECT_MODE or not isinstance(selection, dict)
                or set(selection) != {'seconds', 'box'}
                or type(selection['seconds']) not in (int, float)
                or not start <= selection['seconds'] < end):
            raise ValueError('invalid_motion_subject_selection')
        box = selection['box']
        if (not isinstance(box, list) or len(box) != 4
                or any(type(n) not in (int, float) or not 0 <= n <= 1 for n in box)
                or box[2] - box[0] < .01 or box[3] - box[1] < .01):
            raise ValueError('invalid_motion_subject_selection')
    result.setdefault('capture_confirmed',False)
    if result['view']=='auto' and result.get('segments'):
        raise ValueError('invalid_motion_segments')
    segments=result.get('segments',[])
    if not isinstance(segments,list) or len(segments)>2:
        raise ValueError('invalid_motion_segments')
    previous_end=0
    views=set()
    for segment in segments:
        if not isinstance(segment,dict) or set(segment)!={'view','start','end'} or segment['view'] not in ('front','side') or segment['view'] in views:
            raise ValueError('invalid_motion_segments')
        a,b=segment['start'],segment['end']
        if (type(a) not in (int,float) or type(b) not in (int,float) or
                not math.isfinite(a) or not math.isfinite(b) or
                not previous_end<=a<b<=result['duration_seconds']):
            raise ValueError('invalid_motion_segments')
        previous_end=b;views.add(segment['view'])
    return result


def angle(a, b, c):
    """Return an unsigned internal angle, or unknown for degenerate segments."""
    u, v = (a[0]-b[0], a[1]-b[1]), (c[0]-b[0], c[1]-b[1])
    norm = math.hypot(*u)*math.hypot(*v)
    if norm < 1e-8:
        return None
    return round(math.degrees(math.acos(max(-1., min(1., (u[0]*v[0]+u[1]*v[1])/norm)))), 3)


def measure(rows, detected, width, height, config, owner):
    out = {'metrics': {}, 'unavailable': {}, 'reason': None, 'track_id': None,
           'ankle_signal': None, 'observation_certified': False, 'angle_geometry': {}}
    if detected != 1 or len(rows) != 1:
        out['reason'] = 'no_person' if detected == 0 else 'ambiguous_people'
        return out
    row = rows[0]
    if row.get('observed') is not True:
        out['reason'] = 'not_current_observation'
        return out
    track = row.get('track_id')
    if type(track) is not int or track <= 0:
        out['reason'] = 'unknown_owner'
        return out
    if owner is not None and track != owner:
        out['reason'] = 'person_changed'
        return out
    out['track_id'] = track
    points, eligible = row.get('kpts_xy', []), row.get('joint_eligibility', [])

    def point(i):
        if i >= len(points) or i >= len(eligible) or not eligible[i]:
            return None
        xy = points[i]
        if (len(xy) != 2 or any(type(n) not in (int, float) or not math.isfinite(n) or not 0 < n < 1 for n in xy)):
            return None
        # Restoring width/height separately is essential on non-square frames.
        return xy[0]*width, xy[1]*height

    def add(key, indices, fn):
        coords = [point(i) for i in indices]
        value = fn(*coords) if all(p is not None for p in coords) else None
        if value is None:
            out['unavailable'][key] = 'missing_or_unqualified_joint'
        else:
            out['metrics'][key] = value
            out['angle_geometry'][key] = [[p[0]/width,p[1]/height] for p in coords]

    if config['view'] == 'front':
        add('shoulder_tilt_deg', [5, 6], lambda a, b: angle((min(a[0], b[0])+1, min(a, b)[1]), min(a, b), max(a, b)))
        return out
    shoulder, elbow, wrist, hip, knee, ankle = ((5, 7, 9, 11, 13, 15) if config['side'] == 'left' else (6, 8, 10, 12, 14, 16))
    add('knee_internal_deg', [hip, knee, ankle], angle)
    if 'knee_internal_deg' in out['metrics']:
        out['metrics']['knee_flexion_deg'] = round(180-out['metrics']['knee_internal_deg'], 3)
    else:
        out['unavailable']['knee_flexion_deg'] = 'missing_or_unqualified_joint'
    add('hip_internal_deg', [shoulder, hip, knee], angle)
    add('elbow_internal_deg', [shoulder, elbow, wrist], angle)
    if config.get('task')=='lat_pulldown':
        if 'elbow_internal_deg' in out['metrics']:
            out['metrics'][FLEXION] = round(180-out['metrics']['elbow_internal_deg'], 3)
        def wrist_height(s, h, w):
            dx, dy = s[0]-h[0], s[1]-h[1]
            length2 = dx*dx+dy*dy
            return round(100*((w[0]-s[0])*dx+(w[1]-s[1])*dy)/length2, 3) if length2>=144 else None
        add(REACH, [shoulder, hip, wrist], wrist_height)
    add('trunk_tilt_deg', [shoulder, hip], lambda a, b: angle(a, b, (b[0], b[1]-1)))
    add('shank_tilt_deg', [knee, ankle], lambda a, b: angle(a, b, (b[0], b[1]-1)))
    ankles, leg = [point(i) for i in (15, 16)], [point(i) for i in (hip, knee, ankle)]
    if all(p is not None for p in ankles+leg):
        length = math.dist(leg[0], leg[1])+math.dist(leg[1], leg[2])
        if length > 1:
            out['ankle_signal'] = round((ankles[0][1]-ankles[1][1])/length, 6)
    return out


def continuous_blocks(samples, key):
    blocks, current = [], []
    for s in samples:
        valid = s.get('metrics', {}).get(key) is not None and s.get('reason') is None
        if not valid or (current and (
            s['source_seconds'] - current[-1]['source_seconds'] > MAX_GAP_SECONDS
            or any(s.get(key) != current[-1].get(key) for key in ('track_id', 'view', 'body_side'))
        )):
            if current:
                blocks.append(current)
            current = []
        if valid:
            current.append(s)
    if current:
        blocks.append(current)
    return blocks


def squat_events(samples):
    events = []
    for block in continuous_blocks(samples, 'knee_flexion_deg'):
        start = peak = None
        for s in block:
            f = s['metrics']['knee_flexion_deg']
            if start is None:
                if f <= SEGMENTATION['squat_extended_deg']:
                    start = peak = s
                continue
            if f > peak['metrics']['knee_flexion_deg']:
                peak = s
            if s['source_seconds']-start['source_seconds'] > SEGMENTATION['squat_max_seconds']:
                start = peak = None
                continue
            if f <= SEGMENTATION['squat_extended_deg']:
                excursion = peak['metrics']['knee_flexion_deg']-min(f, start['metrics']['knee_flexion_deg'])
                duration = s['source_seconds']-start['source_seconds']
                if (peak['metrics']['knee_flexion_deg'] >= SEGMENTATION['squat_bent_deg'] and
                        excursion >= SEGMENTATION['squat_min_excursion_deg'] and
                        duration >= SEGMENTATION['squat_min_seconds']):
                    events.append({'kind': 'squat_cycle_candidate', 'start': start['source_seconds'],
                                   'peak': peak['source_seconds'], 'end': s['source_seconds'],
                                   'body_side': peak.get('body_side'),
                                   'descent_seconds': round(peak['source_seconds']-start['source_seconds'], 3),
                                   'ascent_seconds': round(s['source_seconds']-peak['source_seconds'], 3),
                                   'peak_flexion_deg': peak['metrics']['knee_flexion_deg'],
                                   'quality_verified': False})
                start = peak = s
    return events


def running_clock_eligible(config):
    return (config['source_fps'] >= SEGMENTATION['run_min_source_fps']
            and config.get('source_rate_basis') in (None, 'constant', 'manual'))


def running_events(samples, config):
    """Ankle alternation proxy, NOT verified ground contact detection."""
    if config['view'] != 'side' or not running_clock_eligible(config):
        return [], None
    events, previous_sign, previous, last_event = [], None, None, None
    for s in samples:
        t, v = s['source_seconds'], s.get('ankle_signal')
        if v is None or s.get('reason') or (previous is not None and (
            t-previous['source_seconds'] > .1
            or any(s.get(key) != previous.get(key) for key in ('track_id', 'view', 'body_side'))
        )):
            previous_sign = last_event = None
        if v is not None and not s.get('reason'):
            sign = 1 if v > SEGMENTATION['ankle_difference_leg_ratio'] else -1 if v < -SEGMENTATION['ankle_difference_leg_ratio'] else 0
            if sign:
                if previous_sign is not None and sign != previous_sign:
                    interval = t-last_event if last_event is not None else None
                    events.append({'kind': 'ankle_alternation_candidate', 'time': t,
                                   'interval_seconds': round(interval, 4) if interval is not None and .15 <= interval <= 1.25 else None,
                                   'quality_verified': False})
                    last_event = t
                previous_sign = sign
        previous = s
    intervals = [e['interval_seconds'] for e in events if e['interval_seconds'] is not None]
    gaps = [b['source_seconds']-a['source_seconds'] for a, b in zip(samples, samples[1:])]
    sample_hz = 1/statistics.median(gaps) if gaps else 0
    # Gaps are not joined to manufacture a whole-clip cadence. Only continuous
    # alternating observations with sufficient source/sampling rate get a proxy.
    cadence = (round(60/statistics.median(intervals), 2)
               if len(events) >= 8 and len(intervals) == len(events)-1 and sample_hz >= 14.5 else None)
    return events, cadence


class MotionAnalysis:
    def __init__(self, config, *, observations_only=False):
        self.config = dict(config) if observations_only else validate_config(config)
        self.observations_only = observations_only
        self.library = None if observations_only else reference_library()
        self.samples = []
        self.owner = None
        self.candidates = []
        self.view_evidence = []
        self.view_segmentation = None
        self.subject_lock = None
        if self.config['subject_mode'] in ('foreground_v1', 'foreground_v2'):
            self.subject_lock = MotionSubjectLock(allow_edge_rivals=(
                self.config['subject_mode'] == 'foreground_v2' and self.config['task'] == 'bodyweight_squat'
                and not self.config.get('subject_selection')))
        selection = self.config.get('subject_selection')
        self.subject_scan = MotionSubjectScan(selection, self.subject_lock, MAX_SAMPLES) if selection else None
        self.subject_status = None
        self.subject_time = None
        self.subject_samples = []
        self.upper_owner = None
        self.arm_points_restored = 0
        self.side_support = []
        self.frame_side_support = None
        self.head_size_transition = HeadSizeTransition()
        self.prepared_head_geometry = None
        self.partial_head_drawing = False
        self.prepared_head_source = None
        self.head_center_audit = {'version':HEAD_CENTER_VERSION,'changed':False,'reason':'no_current_head'}

    def prepare_observations(self, raw_rows, guarded_rows, width, height, seconds, *, current_linked_heads=None, scanned_status=None):
        if self.subject_lock is None:return guarded_rows,0
        if scanned_status is None:
            _, status = self.subject_lock.select(raw_rows, width, height, seconds)
        else:
            status = scanned_status
        selected = status['status'] == 'locked'
        self.subject_status=status;self.subject_time=seconds
        # Never restore geometry on ambiguous/missing frames.
        rows,restored=restore_motion_legs(raw_rows,guarded_rows,width,height,
            status['track_id'] if selected else None)
        self.upper_owner=status['track_id'] if selected else None
        self.arm_points_restored=0
        if self.config['subject_mode']=='foreground_v2':
            # New elbow availability must not silently change the previously
            # selected body side and its accepted knee/hip measurements.
            if not self.observations_only:
                target=[r for r in rows if r.get('track_id')==self.upper_owner] if selected else []
                self.frame_side_support={side:len(measure(target,len(target),width,height,
                    {**self.config,'view':'side','side':side},self.owner)['metrics']) for side in ('left','right')}
            rows,self.arm_points_restored=restore_motion_arms(raw_rows,rows,width,height,self.upper_owner)
            targets=[r for r in rows if r.get('track_id')==self.upper_owner] if selected else []
            current_head=(profile_head_geometry(targets[0],width,height,self.upper_owner,
                          partial_frame=self.partial_head_drawing)
                          if len(targets)==1 else None)
            self.prepared_head_source = 'current_profile_pose' if current_head is not None else None
            self.head_center_audit = {'version':HEAD_CENTER_VERSION,'changed':False,'reason':'no_current_linked_detector'}
            # Preserve accepted subject/body/angle preparation. Only a current
            # globally associated n head can replace this subject's artwork.
            if (current_linked_heads is not None and len(targets)==1 and
                    self.upper_owner in current_linked_heads):
                current_head,self.head_center_audit=resolve_head_center(
                    targets[0],current_linked_heads[self.upper_owner],current_head,width,height)
                self.prepared_head_source='current_selected_n'
                if self.head_center_audit['changed']:
                    self.prepared_head_source='current_selected_n_pose_center_conflict'
            self.prepared_head_geometry=self.head_size_transition.update(
                current_head,self.upper_owner,seconds,width,height)
        return rows,restored

    def drawing_head(self,base_drawer=None):
        return (make_profile_head_drawer(self.upper_owner,base_drawer,
                    prepared_geometry=self.prepared_head_geometry, fill=not self.observations_only)
                if self.config['subject_mode']=='foreground_v2' else base_drawer)

    def validate_time(self, seconds):
        if type(seconds) not in (int, float) or not math.isfinite(seconds) or not 0 <= seconds <= self.config['duration_seconds']:
            raise ValueError('invalid_source_time')
        interval=self.config.get('analysis_range')
        # Browser video clocks serialize to microseconds. Match the existing
        # six-decimal sample time precision, without extending the end boundary.
        if interval is not None and not interval['start']-1e-6<=seconds<interval['end']:
            raise ValueError('source_time_outside_analysis_range')
        if len(self.samples) >= MAX_SAMPLES:
            raise ValueError('motion_sample_limit')
        if self.samples and seconds <= self.samples[-1]['source_seconds']:
            raise ValueError('source_time_out_of_order')

    def add(self, rows, detected, width, height, frame_id, seconds, frame_bgr=None):
        self.validate_time(seconds)
        config=self.config
        subject_reason=None
        if self.subject_lock is not None:
            if self.subject_time!=seconds:raise ValueError('foreground_observations_not_prepared')
            status=self.subject_status
            rows=([r for r in rows if r.get('track_id')==status['track_id']]
                  if status['status']=='locked' else [])
            subject_reason=None if len(rows)==1 else 'foreground_missing' if status['status']=='locked' else status['status']
            detected=1 if len(rows)==1 else 0
            recorded_status=deepcopy(status)
            if config.get('subject_selection'):
                recorded_status.update(frame_id=frame_id,source_seconds=round(seconds,6))
                if status['status']=='locked' and not detected:
                    recorded_status['status']='foreground_missing'
                if detected and rows[0].get('observed') is True:
                    box=box_value(rows[0])
                    if box is not None:
                        clip=(box/[width,height,width,height]).clip(0,1)
                        if clip[0]<clip[2] and clip[1]<clip[3]:
                            recorded_status['box']=clip.round(6).tolist()
            self.subject_samples.append(recorded_status)
            if config['subject_mode']=='foreground_v2':self.side_support.append(self.frame_side_support)
        native = (capture_observation(rows, detected, width, height, self.owner)
                  if config['task']=='bodyweight_squat' else None)
        if frame_bgr is not None and native is not None and not native.get('reason') and config['view']!='front':
            native['ground']=detect_ground(frame_bgr,native)
        if config['view']=='auto' or config['side']=='auto':
            options={key:measure(rows,detected,width,height,{**config,'view':view,'side':side},self.owner)
                     for key,view,side in [('front','front','left'),('left','side','left'),('right','side','right')]}
            if subject_reason:
                for option in options.values():option['reason']=subject_reason
            base=options['front']
            if self.owner is None and base['track_id'] is not None:self.owner=base['track_id']
            evidence=orientation_evidence(rows,detected,width,height,self.owner)
            view=classify(evidence) if config['view']=='auto' else config['view']
            if config.get('segments'):view=next((s['view'] for s in config['segments'] if s['start']<=seconds<s['end']),None)
            side=(max(('left','right'),key=lambda k:(self.frame_side_support[k] if config['subject_mode']=='foreground_v2' else len(options[k]['metrics']))) if config['side']=='auto' else config['side'])
            key='front' if view=='front' else side
            selected=deepcopy(options[key]);geometry=selected.pop('angle_geometry')
            if view is None:
                selected.update(metrics={},unavailable={},ankle_signal=None,reason=base['reason'] or 'view_uncertain');geometry={}
            selected.update(frame_id=frame_id,source_seconds=round(seconds,6),view=view,body_side=side if view=='side' else None,
                            view_source='automatic_provisional' if config['view']=='auto' else 'declared')
            # Auto selection uses the complete observed segment. During collection
            # expose both current chains instead of presenting a temporary winner
            # as the eventual single-side measurement. No coordinates are withheld.
            side_measurements={k:{n:deepcopy(v) for n,v in options[k].items()
                if n!='angle_geometry'} for k in ('left','right')}
            pending=config['side']=='auto' and view=='side'
            selected.update(side_measurements=side_measurements,
                side_selection_state='pending' if pending else 'explicit' if config['side']!='auto' else 'not_applicable')
            if native is not None:selected['squat_observation']=native
            if pending:
                selected.update(metrics={},unavailable={},ankle_signal=None,body_side=None)
                geometry={}
            geometries={k:v.pop('angle_geometry') for k,v in options.items()}
            self.samples.append(selected);self.candidates.append(options);self.view_evidence.append(evidence)
            return {**deepcopy(selected),'angle_geometry':geometry,'angle_candidates':geometries}
        view=config['view']
        if config.get('segments'):
            view=next((s['view'] for s in config['segments'] if s['start']<=seconds<s['end']),None)
        if view is None:
            sample={'metrics':{},'unavailable':{},'reason':'view_unassigned','track_id':None,
                    'ankle_signal':None,'observation_certified':False,'angle_geometry':{}}
        else:
            sample=measure(rows,detected,width,height,{**config,'view':view},self.owner)
        if subject_reason:sample['reason']=subject_reason
        geometry=sample.pop('angle_geometry')
        sample.update(frame_id=frame_id, source_seconds=round(seconds, 6),view=view,
                      view_source='manual_segments' if config.get('segments') else 'declared')
        sample['body_side']=config['side'] if view=='side' else None
        sample['side_selection_state']='explicit' if view=='side' else 'not_applicable'
        sample['side_measurements']={}
        if native is not None:sample['squat_observation']=native
        if view=='side' or (view=='front' and config['task']=='lat_pulldown'):
            for side in ('left','right'):
                option=measure(rows,detected,width,height,{**config,'view':'side','side':side},self.owner)
                option.pop('angle_geometry',None)
                if subject_reason:option['reason']=subject_reason
                sample['side_measurements'][side]=option
        if sample['track_id'] is not None and self.owner is None:
            self.owner = sample['track_id']
        self.samples.append(sample)
        # Drawing anchors leave only this current-frame response. They are not
        # retained in the report or its default share/export payload.
        return {**deepcopy(sample),'angle_geometry':geometry}

    def _segment_side(self, start, end):
        config = self.config
        if config['side'] != 'auto':
            return config['side']
        sides = ('left', 'right')
        if config['task'] == 'bodyweight_squat':
            # Keep a complete observed knee chain for the whole side-view segment.
            # Other available metrics can favor an arm while that leg is missing.
            complete = [side for side in sides if all(
                frame[side].get('reason') is None
                and frame[side]['metrics'].get('knee_flexion_deg') is not None
                for frame in self.candidates[start:end])]
            if len(complete) == 1:
                return complete[0]
        support = {
            side: sum(self.side_support[i][side] if config['subject_mode'] == 'foreground_v2'
                      else len(self.candidates[i][side]['metrics']) for i in range(start, end))
            for side in sides
        }
        # Both chains have equal measured support. Match full analysis' stable
        # ordering here so choosing the sampling mode cannot itself swap knees.
        if (config.get('sampling_strategy') == 'squat_observed_low_v1'
                and support['left'] == support['right']):
            return sides[0]
        # A single arm metric can break a tie on the full grid and disappear
        # on the quick grid. Resolve near-tied squat legs from their own joints.
        if (config.get('analysis_mode') == 'quick' and config['task'] == 'bodyweight_squat'
                and abs(support['left'] - support['right']) <= 1):
            rows = self.samples[start:end]
            return max(sides, key=lambda side: (leg_support(rows, {}, side), support[side]))
        return max(sides, key=support.get)

    def _resolve_views(self):
        config=self.config
        if config['view']=='auto':
            result=segment_views(self.samples,self.view_evidence,config['duration_seconds'],
                                 confirm_profiles=config['task']=='bodyweight_squat')
            labels=result.pop('labels');self.view_segmentation=result
            segments=result['segments']
        else:
            labels=[s['view'] for s in self.samples]
            segments=[]
            for i,s in enumerate(self.samples):
                if segments and segments[-1]['view']==s['view'] and s['source_seconds']-self.samples[i-1]['source_seconds']<=MAX_GAP_SECONDS:
                    segments[-1]['sample_end']=i+1
                else:segments.append(dict(view=s['view'],sample_start=i,sample_end=i+1))
        sides={}
        for segment in segments:
            if segment['view']!='side' or segment.get('sample_start') is None:continue
            a,b=segment['sample_start'],segment['sample_end']
            side=self._segment_side(a,b)
            for i in range(a,b):sides[i]=side
            segment['body_side']=side
        for i,view in enumerate(labels):
            side=sides.get(i,config['side'] if config['side']!='auto' else 'left')
            key='front' if view=='front' else side
            selected=deepcopy(self.candidates[i][key]);old=self.samples[i]
            if view not in ('front','side'):
                selected.update(metrics={},unavailable={},ankle_signal=None,reason=selected['reason'] or ('turning' if view=='turn' else 'view_uncertain'))
            selected.update(frame_id=old['frame_id'],source_seconds=old['source_seconds'],view=view,
                            body_side=side if view=='side' else None,
                            view_source='automatic_offline' if config['view']=='auto' else ('manual_segments' if config.get('segments') else 'declared'))
            selected['side_measurements']={k:deepcopy(self.candidates[i][k]) for k in ('left','right')}
            selected['side_selection_state']='resolved' if view=='side' else 'not_applicable'
            if 'squat_observation' in old:selected['squat_observation']=deepcopy(old['squat_observation'])
            self.samples[i]=selected

    def squat_preview(self):
        """One provisional return to standing, using only the prefix already seen."""
        if (self.config['task'] != 'bodyweight_squat' or not self.subject_scan
                or len(self.samples) < 3):
            return None
        last = self.samples[-1]
        if last.get('reason') or last.get('track_id') is None or last.get('view') != 'side':
            return None
        # Only resolve the observed prefix on a possible return. Never write
        # provisional view/side choices into the session's final observations.
        threshold = SEGMENTATION['squat_extended_deg']
        def returned(side):
            old, new = (row.get('side_measurements', {}).get(side, {})
                        .get('metrics', {}).get('knee_flexion_deg') for row in self.samples[-2:])
            return old is not None and new is not None and old > threshold >= new
        if not any(returned(side) for side in ('left','right')):
            return None
        rows = self.samples
        if self.candidates:
            prefix = copy(self)
            prefix.samples = list(self.samples)
            prefix._resolve_views()
            rows = prefix.samples
        events = squat_events(rows)
        if not events or events[-1]['end'] != last['source_seconds']:
            return None
        retained, _ = separate_stepping(rows, events[-1:])
        if not retained:
            return None
        return dict(retained[0], track_id=last['track_id'], provisional=True)

    def report(self, revision):
        if self.config['view']=='auto' or self.config['side']=='auto':self._resolve_views()
        stats = {}
        # Do not give the bottom of each movement extra votes in a whole-clip
        # median. Preserve the uniform-grid statistic and use all observations
        # for extrema, counts and events. An off-grid box is not a grid vote.
        base_rows = self.samples
        adaptive = self.config.get('sampling_strategy') == 'squat_observed_low_v1'
        if adaptive:
            start = (self.config.get('analysis_range') or {}).get('start', 0)
            hz = self.config['analysis_hz']
            base_rows = [s for s in self.samples if abs(s['source_seconds'] - start
                         - round((s['source_seconds'] - start) * hz) / hz) <= .0002]
        for key, definition in METRICS.items():
            values = [s['metrics'][key] for s in self.samples if key in s['metrics']]
            if values:
                typical = [s['metrics'][key] for s in base_rows if key in s['metrics']] if adaptive else values
                stats[key] = {**definition, 'min': min(values), 'max': max(values),
                              'median': round(statistics.median(typical), 3) if typical else None, 'samples': len(values),
                              'availability_ratio': round(len(values)/len(self.samples), 4)}
                if adaptive:
                    stats[key].update(median_basis='uniform_base_grid', median_samples=len(typical))
        squat = self.config['task'].endswith('squat')
        run = self.config['task'] in RUN_TASKS
        pulls = (pulldown_review(self.samples, self.config.get('analysis_hz', self.config['source_fps']), self.config['side'])
                 if self.config['task']=='lat_pulldown' else None)
        has_side=any(s.get('view',self.config['view'])=='side' for s in self.samples)
        events = squat_events(self.samples) if squat and has_side else []
        excluded_steps = []
        if self.config['task'] == 'bodyweight_squat' and events:
            events, excluded_steps = separate_stepping(self.samples, events)
        cadence = None
        if run:
            events, cadence = running_events(self.samples, {**self.config,'view':'side' if has_side else 'front'})
        if pulls is not None:
            events = pulls.pop('events')
        reasons = {}
        for s in self.samples:
            if s['reason']:
                reasons[s['reason']] = reasons.get(s['reason'], 0)+1
        library = self.library
        squat_count_available = squat and has_side and 'knee_flexion_deg' in stats
        cycle_count = len(events) if squat_count_available else None
        if pulls is not None and pulls['observed_samples'] and not pulls['low_reach_only']:
            cycle_count = pulls['full'] + pulls['short']
        run_count_available = (run and has_side and
                               running_clock_eligible(self.config) and
                               any(s.get('ankle_signal') is not None for s in self.samples))
        feedback = [{'kind': 'reference_unavailable', 'text': '当前没有已验证且适用于本任务的纠正阈值；显示二维测量，不判定动作合格或不合格。'}]
        if run and not running_clock_eligible(self.config):
            feedback.append({'kind':'sampling','text':'步频需要每秒至少 30 帧的固定帧率原片。此次保留逐帧观测，步频留空。'})
        if self.config.get('analysis_mode') == 'quick':
            feedback.append({'kind': 'sampling', 'text': f"快速复盘每秒采样 {self.config['analysis_hz']:.4g} 次。两次观测之间的快速动作可能漏过，短暂停顿、峰值和起落时刻建议用精细模式复核。"})
        if self.config.get('subject_selection') and any(s['status']!='locked' for s in self.subject_samples):
            feedback.append({'kind':'capture','text':'部分画面未能跟住框选的练习者，这些画面的角度和动作次数留空。'})
        elif any(reasons.get(key) for key in ('no_person','ambiguous_people','person_changed','not_current_observation','unknown_owner')):
            feedback.append({'kind': 'capture', 'text': '部分片段缺少明确的单人观测，已保留为待确认；可先查看其余结果。'})
        if reasons.get('view_uncertain') or reasons.get('view_unassigned'):
            feedback.append({'kind':'view','text':'未确定的片段可在当前视频内调整视角，无需重新上传。'})
        if reasons.get('turning'):
            feedback.append({'kind':'turn','text':'转身片段仅供回看，不计入动作次数。'})
        if any(v['availability_ratio'] < .8 for v in stats.values()) or not stats:
            feedback.append({'kind': 'capture', 'text': '部分指标在当前片段不可测；请按正面或侧面分别查看，必要时调整本段视角。'})
        if run and cadence is None:
            feedback.append({'kind': 'sampling', 'text': '未取得足够连续的双踝交替观测，暂不估计频率；这不表示没有跑步或步频为零。'})
        result = {'schema': 1, 'analysis_version': VERSION, 'app_revision': revision,
                'measurement_consistency': {'version':'per-side-current-observations-final-selection-v1',
                    'auto_processing':'both_labeled_sides_until_report',
                    'final':'one_selected_side_per_observed_side_segment',
                    'both_side_values_preserved':True,'anatomical_side_verified':False},
                'action_summary':phase_tempo_summary(self.config['task'],self.samples,events,
                    cycle_count),
                'status': 'experimental_measurement', 'quality_verified': False,
                'config': deepcopy(self.config), 'metric_definitions': deepcopy(METRICS),
                'sample_count': len(self.samples), 'statistics': stats, 'events': events,
                'candidate_cycles': cycle_count,
                'candidate_ankle_alternations': len(events) if run_count_available else None,
                'ankle_alternation_rate_per_minute': cadence,
                'verified_step_count': None, 'verified_cadence': None,
                'rejection_reasons': reasons, 'samples': deepcopy(self.samples),
                'feedback': feedback, 'reference_library_version': library['version'],
                'foreground_subject': {'version': SUBJECT_VERSION,
                    'enabled': self.subject_lock is not None,
                    'quality_verified': False,
                    'track_id': self.subject_lock.owner if self.subject_lock is not None else None,
                    'samples': deepcopy(self.subject_samples)},
                'sources': library['sources'], 'correction_rules_enabled': False,
                'upper_body_display': {'version': UPPER_VERSION,
                    'enabled': self.config['subject_mode']=='foreground_v2',
                    'quality_verified': False, 'coordinate_filling': False,
                    'head_size_transition': {'version':HEAD_SIZE_VERSION,
                        'enabled':self.config['subject_mode']=='foreground_v2',
                        'parameters':dict(HEAD_SIZE_PARAMETERS),
                        'radius_only':True,'current_head_required':True,
                        'source_time_only':True,'lookahead_frames':0,
                        'response_lag':'causal radius response; time constant 0.12s plus rate limit; no buffering',
                        'pose_or_image_history_retained':False}},
                'engineering_segmentation': deepcopy(SEGMENTATION),
                'view_segmentation': deepcopy(self.view_segmentation),
                'limits': ['二维图像投影，不是真实三维关节角；侧别与拍摄条件由用户确认。',
                           '模型资格筛选不证明关节实际可见或人体归属正确。',
                           '没有测力、伤病诊断、康复处方或训练改善结论。'],
                'contains_source_pixels': False, 'contains_audio': False,
                'lookahead': 'offline_full_clip_event_summary; no coordinate interpolation'}
        if squat or run:
            result['limits'].append('次数、阶段与双踝交替均为未通过真人质量验收的候选。')
        if self.config['task'] == 'outdoor_run':
            result['limits'].append('户外只分析有效观察片段，不外推整段跑步。')
        if self.config['task'] == 'bodyweight_squat':
            result['excluded_squat_events'] = excluded_steps
            result['squat_assessment'] = assess_squat(result)
        if pulls is not None:
            result['repetition_analysis'] = pulls
            if pulls['low_reach_only']:
                result['action_summary'].update(status='upper_reach_unobserved',
                    text='腕肘只在低位区间往返，上方起点缺少观测，下拉次数待确认。')
        return result
