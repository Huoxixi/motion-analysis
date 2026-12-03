"""Source-backed practice bands applied to original 2D knee measurements.

This is goal feedback, not validated 3D technique or injury classification.
"""
from copy import deepcopy
import json
import math
from .paths import project_path

VERSION = 'squat-depth-goal-feedback-v2'
LIBRARY = json.loads(project_path('configs/squat-angle-standards.json').read_text(encoding='utf8'))


def depth_goal_feedback(report, windows):
    goal = deepcopy(LIBRARY['practice_goal'])
    out = {'version': VERSION, 'library_version': LIBRARY['version'], 'goal': goal,
           'scope': 'selected_goal_on_2d_projections_not_posture_certification',
           'quality_verified': False, 'results': [], 'unavailable': []}
    if report.get('config', {}).get('task') != 'bodyweight_squat':
        return out
    definition = report.get('metric_definitions', {}).get('knee_flexion_deg')
    if definition != {'label': '膝屈曲投影', 'unit': '度', 'definition': '180减去膝内角投影'}:
        out['unavailable'].append({'reason': 'measurement_definition_mismatch'})
        return out
    shallow, medium = goal['thresholds']['shallow_max'], goal['thresholds']['medium_max']
    for w in windows:
        if w['view'] != 'side':
            continue
        near = [s for s in report.get('samples', [])
                if w['start'] <= s['source_seconds'] <= w['end'] and
                abs(s['source_seconds']-w['anchor_seconds']) <= goal['support_radius_seconds']]
        evidence = []
        reason = None
        for s in near:
            if s.get('reason') or s.get('view') != 'side' or s.get('track_id') != w['track_id']:
                reason = 'missing_changed_owner_or_view'; break
            values = {}
            for side in ('left', 'right'):
                m = s.get('side_measurements', {}).get(side, {})
                v = m.get('metrics', {}).get('knee_flexion_deg')
                internal = m.get('metrics', {}).get('knee_internal_deg')
                if (m.get('reason') or any(type(x) not in (int, float) or not math.isfinite(x) for x in (v, internal))
                        or not 0 <= v <= 180 or abs(v+internal-180) > .005):
                    reason = 'missing_or_mismatched_bilateral_knee'; break
                values[side] = v
            if reason: break
            evidence.append({'frame_id': s['frame_id'], 'time': s['source_seconds'], **values})
        anchor = next((e for e in evidence if e['frame_id'] == w['anchor_frame_id'] and e['time'] == w['anchor_seconds']), None)
        if not reason and (len(evidence) < 3 or anchor is None or any(b['time']-a['time'] > .2 for a, b in zip(evidence, evidence[1:]))):
            reason = 'insufficient_continuous_low_evidence'
        if reason:
            out['unavailable'].append({'window_id': w['id'], 'reason': reason}); continue
        values = [e[side] for e in evidence for side in ('left', 'right')]
        decision = ('shallow' if all(v <= shallow for v in values) else
                    'medium' if all(shallow < v <= medium for v in values) else
                    'deep' if all(v > medium for v in values) else
                    'at_least_medium' if all(v > shallow for v in values) else None)
        if decision is None:
            out['unavailable'].append({'window_id': w['id'], 'reason': 'bilateral_or_temporal_reminder_boundary_crossing'}); continue
        def side_class(side):
            lo, hi = min(e[side] for e in evidence), max(e[side] for e in evidence)
            return ('shallow' if hi <= shallow else 'medium' if lo > shallow and hi <= medium else
                    'deep' if lo > medium else 'medium_or_deep' if lo > shallow else 'boundary_crossing')
        out['results'].append({'rule_id': 'SQ-DEPTH-GOAL-001', 'window_id': w['id'],
            'label': '下蹲深度分类', 'view': 'side', 'frame_id': anchor['frame_id'], 'time': anchor['time'],
            'kind': 'adjustment' if decision == 'shallow' else 'positive', 'decision': decision,
            'classification': decision, 'side_classes': {side: side_class(side) for side in ('left', 'right')},
            'beyond_reference_deep_band': any(v > 135 for v in values),
            'text': goal['sentences'][decision], 'thresholds': deepcopy(goal['thresholds']), 'unit': '度',
            'metric': 'knee_flexion_deg', 'metric_definition': deepcopy(definition),
            'values_by_side': {side: anchor[side] for side in ('left', 'right')},
            'observed_bands': {side: {'min': min(e[side] for e in evidence), 'max': max(e[side] for e in evidence)} for side in ('left', 'right')},
            'evidence': evidence, 'reference_ids': goal['reference_ids'],
            'posture_verdict': None, 'physical_angle_adjustment': None})
    return out
