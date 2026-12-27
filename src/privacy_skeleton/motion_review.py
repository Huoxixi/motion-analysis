"""Bounded numerical-only re-review of a saved report, without inference."""
from copy import deepcopy
import math

from .motion import validate_config
from .squat_assessment import assess_squat, OBSERVATION_VERSION
from .squat_practice_evaluation import evaluate_practice
from .squat_ground import line_angle

MAX_REVIEW_BYTES = 16*1024*1024


def _finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def _array(value, size, pair=False):
    if not isinstance(value, list) or len(value) != size:
        raise ValueError('invalid_saved_numeric_evidence')
    if pair:
        if any(not isinstance(row, list) or len(row) != 2 or any(not _finite(n) or not 0 <= n <= 1 for n in row) for row in value):
            raise ValueError('invalid_saved_numeric_evidence')
    elif any(not _finite(n) for n in value):
        raise ValueError('invalid_saved_numeric_evidence')


def _native(value):
    if value is None:
        return None
    allowed = {'version', 'width', 'height', 'reason', 'track_id', 'visibility_certified',
               'kpts_xy', 'joint_eligibility', 'feet','ground'}
    if not isinstance(value, dict) or set(value)-allowed or value.get('version') != OBSERVATION_VERSION:
        raise ValueError('invalid_saved_numeric_evidence')
    if any(type(value.get(k)) is not int or not 1 <= value[k] <= limit for k, limit in (('width', 1280), ('height', 720))):
        raise ValueError('invalid_saved_numeric_evidence')
    if value.get('reason') is not None and (not isinstance(value['reason'], str) or len(value['reason']) > 100):
        raise ValueError('invalid_saved_numeric_evidence')
    if value.get('visibility_certified') is not False or (value.get('track_id') is not None and
            (type(value['track_id']) is not int or value['track_id'] <= 0)):
        raise ValueError('invalid_saved_numeric_evidence')
    if 'kpts_xy' in value:
        _array(value['kpts_xy'], 17, pair=True)
        flags = value.get('joint_eligibility')
        if not isinstance(flags, list) or len(flags) != 17 or any(type(v) is not bool for v in flags):
            raise ValueError('invalid_saved_numeric_evidence')
    feet = value.get('feet', {})
    if not isinstance(feet, dict) or set(feet)-{'left', 'right'}:
        raise ValueError('invalid_saved_numeric_evidence')
    for foot in feet.values():
        if not isinstance(foot, dict) or set(foot)-{'kpts_xy', 'kpts_score', 'joint_eligibility', 'response_semantics'}:
            raise ValueError('invalid_saved_numeric_evidence')
        _array(foot.get('kpts_xy'), 4, pair=True); _array(foot.get('kpts_score'), 4)
        flags = foot.get('joint_eligibility')
        if flags is not None and (not isinstance(flags, list) or len(flags) != 4 or any(type(v) is not bool for v in flags)):
            raise ValueError('invalid_saved_numeric_evidence')
        if foot.get('response_semantics') not in (None, 'simcc_raw_peak_mean'):
            raise ValueError('invalid_saved_numeric_evidence')
    ground=value.get('ground')
    if ground is not None:
        if not isinstance(ground,dict) or set(ground)!={'version','by_side'} or ground['version']!='squat-foot-local-ground-v1' or not isinstance(ground['by_side'],dict) or set(ground['by_side'])-{'left','right'}:
            raise ValueError('invalid_saved_ground_evidence')
        for g in ground['by_side'].values():
            if not isinstance(g,dict) or g.get('status') not in ('candidate','unavailable') or len(str(g))>3000:
                raise ValueError('invalid_saved_ground_evidence')
            if g['status']=='candidate':
                _array(g.get('line'),2,pair=True)
                if not _finite(g.get('angle_deg')) or abs(g['angle_deg'])>30 or g.get('world_plane_calibrated') is not False:
                    raise ValueError('invalid_saved_ground_evidence')
    return deepcopy(value)


def review_saved_report(body, revision):
    if not isinstance(body, dict) or not {'report','goal'} <= set(body) or set(body)-{'report','goal','reference_leg','ground_calibration','depth_goal'} or not isinstance(body['report'], dict):
        raise ValueError('invalid_saved_motion_review')
    if 'reference_leg' in body and body['reference_leg'] not in ('auto','left','right'):
        raise ValueError('invalid_saved_motion_review')
    original = body['report']; config = validate_config(original.get('config'))
    if config['task'] != 'bodyweight_squat':
        raise ValueError('unsupported_saved_motion_review')
    samples = original.get('samples')
    if not isinstance(samples, list) or not 1 <= len(samples) <= 1800:
        raise ValueError('invalid_saved_motion_review')
    events = original.get('events', [])
    if not isinstance(events, list) or len(events) > 1800:
        raise ValueError('invalid_saved_motion_review')
    for event in events:
        if (not isinstance(event, dict) or event.get('kind') != 'squat_cycle_candidate' or
                any(not _finite(event.get(k)) for k in ('start', 'peak', 'end')) or
                not 0 <= event['start'] <= event['peak'] <= event['end'] <= config['duration_seconds']):
            raise ValueError('invalid_saved_motion_review')
    seen = set(); previous = -1
    for sample in samples:
        if (not isinstance(sample, dict) or type(sample.get('frame_id')) is not int or sample['frame_id'] in seen or
            not _finite(sample.get('source_seconds')) or not previous < sample['source_seconds'] <= config['duration_seconds'] or
            sample.get('view') not in (None, 'front', 'side', 'turn', 'unknown') or
            sample.get('body_side') not in (None, 'left', 'right')):
            raise ValueError('invalid_saved_motion_review')
        seen.add(sample['frame_id']); previous = sample['source_seconds']
        for measurement in [sample]+list(sample.get('side_measurements', {}).values()):
            if not isinstance(measurement, dict) or not isinstance(measurement.get('metrics', {}), dict) or any(not _finite(v) for v in measurement.get('metrics', {}).values()):
                raise ValueError('invalid_saved_numeric_evidence')
    native = {}
    old = original.get('squat_assessment', {})
    preference = body.get('reference_leg', old.get('reference_leg_preference', config.get('side','auto')))
    if preference not in ('auto','left','right'):
        raise ValueError('invalid_saved_motion_review')
    saved_observations = old.get('observations', [])
    if not isinstance(saved_observations, list) or len(saved_observations) > 1800:
        raise ValueError('invalid_saved_numeric_evidence')
    source_samples = {s['frame_id']: s for s in samples}
    exclusions = original.get('excluded_squat_events', [])
    if not isinstance(exclusions, list) or len(exclusions) > len(samples):
        raise ValueError('invalid_saved_motion_review')
    for event in exclusions:
        if (not isinstance(event, dict) or event.get('kind') != 'excluded_squat_candidate' or
                event.get('reason') != 'observed_stepping' or type(event.get('track_id')) is not int or
                event['track_id'] <= 0 or event.get('body_side') not in ('left', 'right') or
                any(not _finite(event.get(k)) for k in ('start', 'peak', 'end')) or
                not 0 <= event['start'] < event['peak'] < event['end'] <= config['duration_seconds']):
            raise ValueError('invalid_saved_motion_review')
        for k in ('start', 'peak', 'end'):
            frame_id = event.get(k + '_frame_id')
            anchor = source_samples.get(frame_id) if type(frame_id) is int else None
            if (not anchor or anchor.get('reason') or anchor.get('view') != 'side' or
                    anchor.get('track_id') != event['track_id'] or anchor['source_seconds'] != event[k]):
                raise ValueError('saved_evidence_source_time_mismatch')
    for observation in saved_observations:
        if not isinstance(observation, dict) or observation.get('frame_id') not in source_samples or observation.get('source_seconds') != source_samples[observation['frame_id']]['source_seconds']:
            raise ValueError('saved_evidence_source_time_mismatch')
        native[observation['frame_id']] = _native(observation.get('native_evidence'))
    for sample in samples:
        if 'squat_observation' in sample:
            native[sample['frame_id']] = _native(sample['squat_observation'])
        value = native.get(sample['frame_id'])
        if value and value.get('reason') is None and value.get('track_id') != sample.get('track_id'):
            raise ValueError('saved_evidence_owner_mismatch')
    saved_lines = old.get('ground_calibrations', [])
    if not isinstance(saved_lines, list) or len(saved_lines) > len(samples):
        raise ValueError('invalid_ground_calibration')
    lines = list(saved_lines)
    if body.get('ground_calibration') is not None:
        lines.append(body['ground_calibration'])
    by_frame = {}
    for calibration in lines:
        if not isinstance(calibration,dict) or set(calibration)!={'frame_id','source_seconds','track_id','line'}:
            raise ValueError('invalid_ground_calibration')
        if type(calibration['frame_id']) is not int or type(calibration['track_id']) is not int:
            raise ValueError('invalid_ground_calibration')
        anchor=source_samples.get(calibration['frame_id'])
        if not anchor or anchor.get('reason') or anchor.get('view')!='side' or anchor['source_seconds']!=calibration['source_seconds'] or anchor.get('track_id')!=calibration['track_id']:
            raise ValueError('ground_calibration_source_mismatch')
        _array(calibration['line'],2,pair=True)
        n=native.get(anchor['frame_id'])
        if not n or math.dist(*[[p[0]*n['width'],p[1]*n['height']] for p in calibration['line']])<16:
            raise ValueError('ground_calibration_line_too_short')
        if abs(line_angle(calibration['line'],n['width'],n['height'])) > 30:
            raise ValueError('invalid_ground_calibration')
        by_frame[calibration['frame_id']] = calibration
    result = assess_squat(original, native_observations=native, coaching_goal=body['goal'])
    depth_goal = body.get('depth_goal', old.get('depth_goal'))
    if depth_goal not in (None, 'parallel'):
        raise ValueError('invalid_squat_practice_goal')
    result['depth_goal'] = depth_goal
    result['ground_calibrations'] = list(by_frame.values())
    result['reference_leg_preference'] = preference
    if preference != config.get('side') or by_frame or depth_goal is not None:
        result['practice_evaluation'] = evaluate_practice(original, result, preference,ground_by_frame=by_frame)
    result['derived_app_revision'] = revision
    result['derived_from'] = {'assessment_version': old.get('version'),
        'app_revision': original.get('app_revision'), 'analysis_version': original.get('analysis_version'),
        'new_inference': False, 'data_origin': 'saved_source_timed_numeric_evidence'}
    return result
