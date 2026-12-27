"""Small-file revision for the App's connected engine, not research acceptance.

The launcher computes the expected disk revision once before opening the App.
An AppState freezes this metadata at construction, so a running process never
claims to have loaded a newer engine just because files changed on disk.
Weights are identified by the registered baseline manifest; their full hashes
remain verified by the existing model loader, not by every status request.
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
from pathlib import Path
import re

from .paths import ROOT


APP_ENGINE_ID = 'baseline-yolox-rtmw133-neutral-v1'
PROMOTED_APP_ENGINE_ID = 'yolox-rtmw133-a-local-points-yolov9-n-unlinked-v4'
HEAD_APP_ENGINE_ID = 'yolox-rtmw133-legacy-body-selected-n-head-v1'
VERSION_SCHEMA = 1
MAX_VERSION_FILE_BYTES = 2_000_000
REVISION_FILES = (
    'web/app/motion-studio.html', 'web/app/motion-studio.css', 'web/app/motion-studio.js',
    'web/app/motion-atlas.js', 'web/app/motion-atlas.css', 'web/app/assets/motion-atlas.json',
    'web/app/assets/motion-atlas-icons.webp', 'web/app/assets/motion-atlas-body.webp',
    'web/app/assets/motion-atlas-moves.webp',
    'web/app/motion-atlas-player.js', 'web/app/motion-atlas-model.js',
    'web/app/assets/motion-atlas-male.bin', 'web/app/assets/motion-atlas-female.bin',
    'web/app/motion-ios.css', 'web/app/motion-sign-in.html', 'web/app/motion-register.html',
    'web/app/motion-invites.html', 'web/app/motion-sign-in.css', 'web/app/motion-sign-in.js',
    'web/app/motion-hosted-client.js', 'src/privacy_skeleton/motion_hosted.py', 'src/privacy_skeleton/motion_accounts.py',
    'web/app/motion-session.css', 'web/app/motion-history.html', 'web/app/motion-history.css',
    'web/app/motion-history.js', 'web/app/motion-history-store.js',
    'web/app/motion-review-charts.js', 'web/app/motion-review-charts.css', 'web/app/motion-review-desk.js',
    'web/app/assets/motion-sample.json',
    'web/app/motion-capture-guide.js', 'web/app/assets/motion-guide-front.webp', 'web/app/assets/motion-guide-side.webp',
    'src/privacy_skeleton/app_errors.py',
    'src/privacy_skeleton/app_video.py',
    'src/privacy_skeleton/app_video_models.py',
    'src/privacy_skeleton/app_dance_avatars.py', 'scripts/render_local_dance_avatar.py',
    'scripts/native_anon_bound_hair.py', 'scripts/native_anon_hair_contact.py', 'scripts/native_anon_volume_clearance.py',
    'scripts/native_dance_opening.py',
    'src/privacy_skeleton/native_dance_face.py', 'scripts/native_dance_face_keys.py',
    'configs/native-dance-face-landmarks.json',
    'src/privacy_skeleton/native_dance_evidence.py', 'src/privacy_skeleton/native_finger_contour.py',
    'scripts/native_anon_performance_mesh.py', 'scripts/native_anon_finger_performance.py',
    'scripts/native_anon_dance_stage.py',
    'scripts/native_anon_contact_geometry.py', 'scripts/native_anon_contact_ik.py',
    'scripts/native_anon_sole.py', 'scripts/native_anon_hand_clearance.py',
    'scripts/native_anon_sway_room.py', 'scripts/native_anon_studio_floor.py',
    'scripts/native_anon_digit_clearance.py', 'scripts/native_anon_final_sleeves.py',
    'scripts/native_anon_plant_anchor.py', 'scripts/native_anon_double_support.py',
    'src/privacy_skeleton/native_dance_ground.py',
    'src/privacy_skeleton/native_dance_foot_tracks.py',
    'src/privacy_skeleton/native_dance_foot_audit.py', 'scripts/verify_dance_foot_contact.py',
    'scripts/native_anon_elbow_continuity.py',
    'src/privacy_skeleton/recorded_hand_refinement.py',
    'src/privacy_skeleton/finger_refinement.py',
    'src/privacy_skeleton/offline_avatar_sequence.py',
    'src/privacy_skeleton/avatar_sequence_stability.py',
    'scripts/q2_instance_seg.py',
    'scripts/q2_onnx_inspect.py',
    'web/app/video-skeleton.html',
    'web/app/video-skeleton.css',
    'web/app/video-skeleton.js',
    'web/app/video-avatar.js',
    'web/app/video-model-assets.js',
    'src/privacy_skeleton/app_live.py',
    'src/privacy_skeleton/live_session.py',
    'src/privacy_skeleton/live_full_body.py',
    'web/app/live-avatar-renderer/full-body-pipeline/live.js',
    'web/app/live-avatar-renderer/full-body-pipeline/fixed-delay.mjs',
    'src/privacy_skeleton/live_clock.py',
    'src/privacy_skeleton/live_capture_tracking.py',
    'src/privacy_skeleton/live_subject_instances.py',
    'src/privacy_skeleton/live_subject_face_anchor.py',
    'src/privacy_skeleton/live_fast_session.py',
    'src/privacy_skeleton/live_fast_decoder.py',
    'src/privacy_skeleton/live_hand_roi.py',
    'src/privacy_skeleton/live_hand_direct.py',
    'src/privacy_skeleton/live_hand_preview.py',
    'src/privacy_skeleton/live_hmr.py',
    'src/privacy_skeleton/live_avatar.py',
    'src/privacy_skeleton/motion_subject.py',
    'configs/live-avatar-research.json',
    'configs/avatar-research-current.json',
    *tuple(p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'web/research/live-avatar').glob('*')) if p.is_file()),
    'configs/live-avatar-app.json',
    *tuple(p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'web/app/live-avatar-renderer').glob('*')) if p.is_file()),
    *tuple(p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'web/app/live-avatar-player').glob('*')) if p.is_file()),
    *tuple(p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'web/app/live-hand-direct').glob('*')) if p.is_file()),
    *tuple(p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'web/app/live-fast').glob('*')) if p.is_file()),
    *tuple('web/research/avatar/'+name for name in ('index.html', 'style.css', 'face-hands-capture.mjs', 'continuous-face-signal.mjs', 'hand-segment-support.mjs')),
    *tuple('outputs/07-3D角色研究/avatar-complete-presentation-20261119-v1/frozen-source-v3/web/research/avatar/'+name for name in ('viewer.js', 'avatar-presentation.mjs', 'capture-avatar-driver.js', 'rig-driver.js')),

    'web/app/motion-quick-review.js',
    'web/app/motion-quick-state.js',
    'web/app/motion-low-detail.js',
    'web/app/motion-quick-review.css',
    'web/app/model-studio.html',
    'web/app/model-studio.css',
    'web/app/model-entry.js',
    'web/app/model-studio.js',
    'web/app/model-rig.js',
    'web/app/model-rig-state.js',
    'web/app/workspace.html',
    'web/app/interface.css',
    'web/app/appearance.js',
    'web/app/assets/motion-study.webp',
    'web/app/interface-sheets.js',
    'web/app/workspace.css',
    'web/app/workspace.js',
    'web/app/live-studio-theme.css',
    'web/app/motion-workbench.css',
    'web/app/motion-workbench.js',
    'web/app/squat-twin.js',
    'web/app/squat-room.js',
    'web/app/squat-room-boot.js', 'web/app/squat-room.html', 'web/app/squat-room.css',
    'web/app/assets/squat-sample-rig3d.json',
    'web/app/squat-room-data.js',
    'web/app/squat-room-launch.js',
    'src/privacy_skeleton/squat_compute.py',
    'src/privacy_skeleton/squat_rig.py',
    'web/app/motion-boot.js',
    'web/app/motion-group-report.js',
    'web/app/workbench-state.js',
    'web/app/studio-source.js',
    'src/privacy_skeleton/squat_ground.py',
    'configs/squat-ground-reference.json',
    'src/privacy_skeleton/squat_practice_evaluation.py',
    'src/privacy_skeleton/squat_full_review.py',
    'src/privacy_skeleton/squat_coaching_feedback.py',
    'src/privacy_skeleton/motion_interpretation.py',
    'configs/motion-interpretation.json',
    'configs/squat-coach-library.json',
    'src/privacy_skeleton/squat_reference_group.py',
    'configs/squat-coach-low-evidence.json',
    'web/app/motion-evaluation.css',
    'src/privacy_skeleton/squat_depth_goal.py',
    'configs/squat-angle-standards.json',
    'web/app/motion-player.js',
    *tuple(p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'web/app/vendor/media-chrome').rglob('*.js'))),
    'web/app/vendor/media-chrome/manifest.json',
    'web/app/vendor/media-chrome/LICENSE',
    'web/app/motion-analysis.html',
    'web/app/motion-analysis.css',
    'web/app/motion-analysis.js',
    'web/app/motion-analysis-state.js',
    'src/privacy_skeleton/squat_demos.py',
    'configs/squat-analysis-demos.json',
    'src/privacy_skeleton/motion.py',
    'src/privacy_skeleton/motion_summary.py',
    'src/privacy_skeleton/motion_repetitions.py',
    'src/privacy_skeleton/squat_assessment.py',
    'src/privacy_skeleton/squat_stepping.py',
    'src/privacy_skeleton/motion_front_cycles.py',
    'src/privacy_skeleton/squat_feedback.py',
    'src/privacy_skeleton/squat_foot_feedback.py',
    'src/privacy_skeleton/squat_user_review.py',
    'configs/squat-foot-knowledge.json',
    'src/privacy_skeleton/motion_review.py',
    'src/privacy_skeleton/motion_views.py',
    'src/privacy_skeleton/motion_subject.py',
    'src/privacy_skeleton/motion_upper_body.py',
    'src/privacy_skeleton/head_size_transition.py',
    'src/privacy_skeleton/head_center_consistency.py',
    'configs/motion-reference.json',
    'web/app/motion.html',
    'web/app/motion.css',
    'web/app/motion.js',
    'web/app/motion-state.js', 'web/app/squat-trim.js',
    'web/app/motion-subject-retry.js',
    'web/app/motion-source-rate.js',
    'web/app/motion-review.js',
    'web/app/motion-result.js',
    'web/app/squat-assessment.js',
    'src/privacy_skeleton/motion_cached.py',
    'src/privacy_skeleton/motion_history.py',
    'web/app/assets/capture-guide-reference.png',
    'src/privacy_skeleton/app_version.py',
    'src/privacy_skeleton/app_server.py',
    'src/privacy_skeleton/app_examples.py',
    'src/privacy_skeleton/app_display.py',
    'src/privacy_skeleton/app_association.py',
    'src/privacy_skeleton/app_association_local.py',
    'src/privacy_skeleton/head_display.py',
    'src/privacy_skeleton/head_runtime.py',
    'src/privacy_skeleton/chain_association.py',
    'src/privacy_skeleton/limb_association.py',
    'src/privacy_skeleton/yolov9_heads.py',
    'src/privacy_skeleton/candidates.py',
    'src/privacy_skeleton/baseline.py',
    'src/privacy_skeleton/motion_capacity.py',
    'src/privacy_skeleton/composition.py',
    'src/privacy_skeleton/boundary_observation.py',
    'src/privacy_skeleton/full_foot_observation.py',
    'src/privacy_skeleton/boundary_part_support.py',
    'configs/boundary-observation.json',
    'verification/MODEL-boundary-supported-acceptance-20261119-v4.json',
    'src/privacy_skeleton/evaluation.py',
    'src/privacy_skeleton/output_layers.py',
    'src/privacy_skeleton/bgra_buffers.py',
    'src/privacy_skeleton/neutral_canvas.py',
    'src/privacy_skeleton/ort_io.py',
    'src/privacy_skeleton/hands.py',
    'src/privacy_skeleton/feet.py',
    'src/privacy_skeleton/head_geometry.py',
    'src/privacy_skeleton/live_geometry.py',
    'src/privacy_skeleton/tracking.py',
    'src/privacy_skeleton/tracking_math.py',
    'src/privacy_skeleton/models.py',
    'src/privacy_skeleton/paths.py',
    'src/privacy_skeleton/output_layout.py',
    'vendor/rtmlib/tools/base.py',
    'vendor/rtmlib/tools/pose_estimation/rtmpose.py',
    'vendor/rtmlib/tools/pose_estimation/pre_processings.py',
    'vendor/rtmlib/tools/pose_estimation/post_processings.py',
    'vendor/rtmlib/tools/object_detection/yolox.py',
    'vendor/rtmlib/tools/object_detection/pre_processings.py',
    'vendor/rtmlib/tools/object_detection/post_processings.py',
    'models/baseline/manifest.json',
    'configs/head-baseline.json',
    'models/candidates/yolov9-heads/manifest.json',
    'configs/model-candidates.json',
    'configs/app-examples.json',
    'web/app/index.html',
    'web/app/app.js',
    'web/app/state.js',
    'web/app/demo.js',
    'web/app/style.css',
    'web/app/icons.svg',
    'web/app/icon.svg',
    'web/app/icon.ico',
    'web/app/icon-256.png',
    'web/app/manifest.webmanifest',
    'web/app/examples.html',
    'web/app/examples.css',
    'web/app/examples.js',
    'web/app/examples-state.js',
    'web/app/app-example-loader.js',
    'start-app.ps1',
)


def _read_small(root: Path, relative: str):
    path = (root / relative).resolve()
    if not path.is_relative_to(root):
        raise ValueError('Version input escapes project root')
    try:
        if path.stat().st_size > MAX_VERSION_FILE_BYTES:
            return None, 'too_large'
        content = path.read_bytes()
        if len(content) > MAX_VERSION_FILE_BYTES:
            return None, 'too_large'
        return content, hashlib.sha256(content).hexdigest()
    except FileNotFoundError:
        return None, 'missing'


def _weight_registration(manifest, name):
    for item in manifest.get('files', []):
        if not isinstance(item, dict) or item.get('file') != name:
            continue
        digest = item.get('sha256')
        size = item.get('bytes')
        return {
            'file': name,
            'sha256': digest if isinstance(digest, str) and re.fullmatch('[0-9a-fA-F]{64}', digest) else None,
            'bytes': size if isinstance(size, int) and not isinstance(size, bool) and size >= 0 else None,
        }
    return {'file': name, 'sha256': None, 'bytes': None}


def _json_object(content):
    try:
        value = json.loads(content) if content is not None else None
        return value if isinstance(value, dict) else None
    except (ValueError, UnicodeError):
        return None


def _literals(content, names):
    """Read selected simple constants without importing/executing model code."""
    if content is None:
        return {}
    try:
        tree = ast.parse(content)
        found = {}
        for statement in tree.body:
            if not isinstance(statement, ast.Assign):
                continue
            for target in statement.targets:
                if isinstance(target, ast.Name) and target.id in names:
                    if target.id in found:
                        return {}
                    found[target.id] = ast.literal_eval(statement.value)
        return found
    except (ValueError, TypeError, SyntaxError, UnicodeError):
        return {}


def _display_registration(contents, hashes):
    display = _literals(contents.get('src/privacy_skeleton/app_display.py'),
                        ('PROMOTED', 'VERSION'))
    requested = display.get('PROMOTED')
    policy_valid = type(requested) is bool and isinstance(display.get('VERSION'), str)
    selected = _json_object(contents.get('configs/head-baseline.json'))
    manifest = _json_object(contents.get('models/candidates/yolov9-heads/manifest.json'))
    fixed = _literals(contents.get('src/privacy_skeleton/head_runtime.py'),
                      ('MODEL_ID', 'MODEL_FILE', 'MODEL_SHA256', 'MODEL_BYTES', 'RUNTIME_ID'))
    parameters = _literals(contents.get('src/privacy_skeleton/yolov9_heads.py'),
                           ('PARAMETERS',)).get('PARAMETERS')
    filename = fixed.get('MODEL_FILE')
    digest = fixed.get('MODEL_SHA256')
    size = fixed.get('MODEL_BYTES')
    fixed_valid = (fixed.get('MODEL_ID') == 'yolov9-n-wholebody34-head' and
                   filename == 'models/candidates/yolov9-heads/yolov9_n_wholebody34_0100_1x3x640x640.onnx' and
                   isinstance(digest, str) and re.fullmatch('[0-9a-f]{64}', digest) is not None and
                   type(size) is int and size > 0 and isinstance(parameters, dict))
    registered = []
    if manifest is not None and isinstance(manifest.get('models'), list) and isinstance(filename, str):
        registered = [item for item in manifest['models'] if isinstance(item, dict) and
                      item.get('filename') == Path(filename).name]
    valid = (fixed_valid and selected is not None and selected.get('variant') == 'n' and
             selected.get('model') == fixed['MODEL_ID'] and selected.get('onnx_file') == filename and
             selected.get('sha256') == digest and type(selected.get('bytes')) is int and
             selected['bytes'] == size and selected.get('parameters') == parameters and
             len(registered) == 1 and registered[0].get('publisher_sha256') == digest and
             type(registered[0].get('bytes')) is int and registered[0]['bytes'] == size)
    registration = {
        'config_path': 'configs/head-baseline.json',
        'config_sha256': hashes['configs/head-baseline.json'],
        'manifest_path': 'models/candidates/yolov9-heads/manifest.json',
        'manifest_sha256': hashes['models/candidates/yolov9-heads/manifest.json'],
        'status': 'registered_not_reverified' if valid else
                  'missing' if selected is None and hashes['configs/head-baseline.json'] == 'missing' else 'invalid',
        'weight_verification': 'selected_runtime_loader_on_model_load',
        'model_loaded': 'not_reported_by_revision_metadata',
    }
    if valid:
        registration.update(id=fixed['MODEL_ID'], runtime_id=fixed.get('RUNTIME_ID'),
                            parameters=parameters, weight={'file': filename, 'sha256': digest, 'bytes': size})
    return policy_valid, requested if policy_valid else None, display.get('VERSION'), valid, registration


def build_app_version(device='auto', root=None):
    """Return deterministic metadata without reading weights or using mtime."""
    if device not in ('auto', 'cpu', 'dml'):
        raise ValueError('Unknown provider request')
    version_root = Path(root).resolve() if root is not None else ROOT.resolve()
    inputs, contents, manifest_bytes = {}, {}, None
    for relative in REVISION_FILES:
        content, digest = _read_small(version_root, relative)
        inputs[relative] = digest
        contents[relative] = content
        if relative == 'models/baseline/manifest.json':
            manifest_bytes = content
    manifest = {}
    manifest_status = 'missing'
    if manifest_bytes is not None:
        try:
            candidate = json.loads(manifest_bytes)
            if isinstance(candidate, dict) and isinstance(candidate.get('files', []), list):
                manifest = candidate
                manifest_status = 'registered_not_reverified'
            else:
                manifest_status = 'invalid'
        except (ValueError, UnicodeError):
            manifest_status = 'invalid'
    policy_valid, promoted, display_version, head_valid, head_registration = _display_registration(contents, inputs)
    head_request = _literals(contents.get('src/privacy_skeleton/app_display.py'), ('HEAD_ENABLED',)).get('HEAD_ENABLED', False)
    policy_valid = policy_valid and type(head_request) is bool
    head_enabled = bool(policy_valid and (promoted or head_request))
    head_display = _literals(contents.get('src/privacy_skeleton/head_display.py'),
                             ('VERSION', 'MIN_FACE_SUPPORT', 'MAX_HEADS'))
    association_display = _literals(contents.get('src/privacy_skeleton/app_association_local.py'), ('VERSION',))
    engine_id = PROMOTED_APP_ENGINE_ID if promoted else HEAD_APP_ENGINE_ID if head_enabled else APP_ENGINE_ID
    boundary_config = _json_object(contents.get('configs/boundary-observation.json')) or {}
    boundary_source = _literals(contents.get('src/privacy_skeleton/boundary_part_support.py'), ('VERSION',))
    boundary_receipt_path = 'verification/MODEL-boundary-supported-acceptance-20261119-v4.json'
    boundary_receipt = _json_object(contents.get(boundary_receipt_path)) or {}
    boundary_requested = boundary_config.get('enabled') is True
    boundary_code = boundary_receipt.get('decoder_code_sha256', {})
    boundary_valid = bool(boundary_requested and boundary_config.get('version') == boundary_source.get('VERSION') and
        boundary_source.get('VERSION') == 'current-frame-boundary-parts-v4' and
        boundary_config.get('validation_receipt') == boundary_receipt_path and
        boundary_config.get('validation_receipt_sha256') == inputs[boundary_receipt_path] and
        boundary_receipt.get('accepted_for_default') is True and
        isinstance(boundary_code, dict) and all(boundary_code.get(path) == inputs[path] for path in (
            'src/privacy_skeleton/boundary_observation.py', 'src/privacy_skeleton/full_foot_observation.py',
            'src/privacy_skeleton/boundary_part_support.py', 'src/privacy_skeleton/composition.py')))
    boundary_registration = {'requested': boundary_requested, 'enabled': boundary_valid,
        'version': boundary_source.get('VERSION'), 'registration': 'accepted_finite_video_regression' if boundary_valid else 'invalid' if boundary_requested else 'disabled',
        'receipt': boundary_receipt_path if boundary_valid else None,
        'receipt_sha256': inputs[boundary_receipt_path] if boundary_valid else None,
        'lookahead_frames': 0, 'new_coordinates': False,
        'parent_missing_distal_observation_preserved': True,
        'actual_weight_verification': 'lazy_existing_loaders_on_triggered_current_frame',
        'universal_visibility_accuracy_certified': False}
    if boundary_valid:
        engine_id += '-boundary-v4'
    if head_enabled:
        head = ({'id': head_registration['id'], 'research_head_connected': True,
                 'runtime_id': head_registration['runtime_id'],
                 'input_shape': [1, 3, 640, 640], 'output_shape': [1, 38, 8400],
                 'parameters': head_registration['parameters'], 'weight': head_registration['weight'],
                 'load_status': 'verify_on_first_frame',
                 'provider_requested': device,
                 'provider_actual': 'not_reported_by_revision_metadata',
                 'no_historical_or_old_head_fallback': True,
                 'fallback_scope': 'workbench: no fallback; motion: accepted current profile pose when n ownership is unknown',
                 'active_head_modes': ['workbench', 'foreground_v2', 'single_person'],
                 'historical_foreground_v1': 'accepted_current_pose_artwork_for_reproduction',
                 'display_policy': 'yolov9-n-current-observation',
                 'display_version': head_display.get('VERSION'),
                 'minimum_current_face_support': head_display.get('MIN_FACE_SUPPORT'),
                 'maximum_current_head_candidates': head_display.get('MAX_HEADS'),
                 'unknown_ownership': 'actual_n_circle_without_neck_or_assigned_owner',
                 'ownership_verified': False}
                if head_valid else {'id': 'unavailable-fixed-yolov9-n', 'research_head_connected': False,
                                    'load_status': 'invalid_registration_processing_will_reject',
                                    'no_historical_or_old_head_fallback': True})
        body_policy = 'a-local-points' if promoted else 'legacy-current-geometry'
    elif policy_valid:
        head = {'id': 'rtmw133-current-frame-head-geometry', 'research_head_connected': False}
        body_policy = 'legacy-current-geometry'
    else:
        head = {'id': 'unavailable-display-policy', 'research_head_connected': False,
                'load_status': 'display_policy_registration_invalid'}
        body_policy = 'unavailable-display-policy'
    serialized = json.dumps({'schema': VERSION_SCHEMA, 'engine': engine_id,
                             'provider_requested': device, 'files': inputs},
                            sort_keys=True, separators=(',', ':')).encode('utf-8')
    revision = hashlib.sha256(serialized).hexdigest()[:16]
    manifest_id = manifest.get('model')
    hand_version = _literals(contents.get('src/privacy_skeleton/finger_refinement.py'), ('VERSION',))
    hand_model = _literals(contents.get('src/privacy_skeleton/live_hand_direct.py'), ('MODEL_SHA256',))
    model_version = {
        'engine_id': engine_id,
        'label': ('YOLOX + RTMW-L 133点 · A局部关节筛选与当前手脚匹配 + YOLOv9 n头圈' if promoted and head_valid
                  else 'YOLOX + RTMW-L 133点 · 原身体保护 + YOLOv9 n头部' if head_enabled and head_valid
                  else 'App模型登记不完整 · 处理将拒绝' if head_enabled
                  else 'YOLOX + RTMW-L 133点 · 纯色骨架基础版'),
        'baseline_manifest': {
            'path': 'models/baseline/manifest.json',
            'id': manifest_id[:160] if isinstance(manifest_id, str) else None,
            'sha256': inputs['models/baseline/manifest.json'],
            'status': manifest_status,
            'weight_verification': 'existing_loader_on_model_load',
        },
        'body': {
            'label': 'RTMW-L 全身133点',
            'id': manifest_id[:160] if isinstance(manifest_id, str) else None,
            'input_size_wh': [288, 384],
            'keypoints': 133,
            'weight': _weight_registration(manifest, 'rtmw.onnx'),
        },
        'detector': {
            'label': 'YOLOX 人体检测',
            'id': 'baseline-detector-onnx',
            'input_size_wh': [640, 640],
            'weight': _weight_registration(manifest, 'detector.onnx'),
        },
        'head': head,
        'recorded_video_hands': {
            'version': hand_version.get('VERSION'),
            'scope': 'selected_subject_in_recorded_video',
            'default': bool(hand_version.get('VERSION')),
            'local_model': 'MediaPipe Hand Landmark Detector',
            'local_model_sha256': hand_model.get('MODEL_SHA256'),
            'lookahead_frames': 0,
            'component_unavailable': 'baseline',
        },
        'boundary_observation': boundary_registration,
        'display_policy': {
            'version': display_version,
            'policy_registration': 'registered' if policy_valid else 'invalid',
            'promoted': promoted,
            'head_enabled': head_enabled,
            'body_policy': body_policy,
            'head_policy': 'yolov9-n-current-observation' if head_enabled else 'legacy' if policy_valid else 'unavailable',
            'body_policy_version': association_display.get('VERSION') if promoted else None,
            'applied_body_policy': ('A all-D + current G hand short-edge-support/legacy G foot prefilter + local supported-point qualification + current group assignment + legacy G body cap'
                                    if promoted else 'legacy current geometry guard' if policy_valid else 'unavailable'),
            'research_A_geometric_rejections_applied': bool(promoted),
            'cross_source_proposals_applied': bool(promoted),
            'current_same_frame_group_assignment_applied': bool(promoted),
            'current_group_point_qualification_prefilter': bool(promoted),
            'hand_prefilter_mode': ('current_G_with_qualified_short_edge_support' if promoted else
                                    'legacy_current_G' if policy_valid else 'unavailable'),
            'foot_prefilter_mode': 'legacy_current_G' if policy_valid else 'unavailable',
            'hand_prefilter_exact_legacy_G': bool(policy_valid and not promoted),
            'body_cap_exact_legacy_G': bool(promoted),
            'legacy_G_rejected_hand_points_may_be_retained_by_current_short_edge_support': bool(promoted),
            'local_group_point_rejections_applied': bool(promoted),
            'whole_group_rejection_scope': ('invalid_root_no_edges_or_unassigned_group; unsupported_long_edge_endpoints_rejected_locally'
                                           if promoted else 'legacy_current_geometry'),
            'local_edge_rejection_rule': ('reject_far_endpoint_only_without_other_current_qualified_short_edge_support'
                                          if promoted else 'legacy_current_geometry'),
            'final_body_qualification_cap': 'intersection_with_current_G' if promoted else 'legacy_current_geometry',
            'hand_or_foot_without_current_G_anchor': 'clear_group' if promoted else 'legacy_current_geometry',
            'prefilter_rejected_source_group_points_revived': False,
            'G_rejected_body_points_revived': False,
            'research_A_proposals': 'current_same_frame_global_assignment_applied' if promoted else 'not_used',
            'retained_rows_exact_current_G': False,
            'source_row_retention_quality_certified': False,
            'head_ownership_verified': False,
            'unknown_head_ownership': ('actual_n_circle_without_neck_or_assigned_owner'
                                      if head_enabled else 'legacy_current_geometry'),
            'runtime_registration_ready': bool(policy_valid and (not head_enabled or head_valid)),
            'hidden_hand_visibility_certified': False,
            'lookahead_frames': 0,
        },
        'selected_head_registration': head_registration,
        'output': {
            'id': 'exact-buffers-opencv-v2',
            'label': '纯色骨架与透明层 · 等价缓冲优化',
            'alpha_rule': '255_if_any_bgr_channel_nonzero_else_0',
            'bgra_assembly': 'bgr2bgra_insert_alpha',
            'neutral_canvas': 'owned_fully_filled_bgr_28_26_22',
            'jpeg_quality': 90,
            'png_lossless': True,
            'body_line_width_pixels': _literals(contents.get('src/privacy_skeleton/composition.py'),
                                                ('BODY_LINE_WIDTH',)).get('BODY_LINE_WIDTH'),
            'foreground_v2_body_line_width_pixels': _literals(contents.get('src/privacy_skeleton/composition.py'),
                                                ('APP_BODY_LINE_WIDTH',)).get('APP_BODY_LINE_WIDTH'),
            'stroke_changes_measurement_geometry': False,
        },
        'provider_requested': device,
        'provider_actual': 'not_reported_by_revision_metadata',
        'inference_io': {
            'id': 'rtmw-owned-dml-outputs-v1',
            'pose_only': True,
            'enabled_on': 'DmlExecutionProvider',
            'cpu_path': 'existing_session_run_with_existing_fallback',
            'result_location': 'independently_owned_cpu_arrays',
            'binding_scope': 'one_call',
            'graph_shape_override': False,
        },
        'motion_analysis': {
            'status': 'experimental_2d_measurements',
            'version': 'motion-measurements-2d-v4',
            'auto_side_processing': 'both_labeled_sides_until_report',
            'phase_tempo_summary': 'motion-phase-tempo-summary-v1',
            'portable_result': 'skeleton-practice-result-v1',
            'practice_review': 'squat-practice-review-v3',
            'squat_assessment': 'squat-evidence-assessment-v8',
            'front_projection_cycles': 'front-bilateral-projection-cycles-v1',
            'squat_user_review': 'squat-user-review-v5',
            'squat_depth_goal': 'squat-depth-goal-feedback-v2',
            'squat_angle_standards': 'squat-angle-standards-20261116-v2',
            'low_position_review': 'same-frame-independent-window-v1',
            'squat_foot_feedback': 'squat-front-foot-feedback-v2',
            'squat_foot_knowledge': 'squat-front-foot-knowledge-20261115-v2',
            'squat_foot_guidance_mode': 'observed_facts_only_validated_error_required',
            'squat_reconciliation': 'squat-evidence-reconciliation-v1',
            'squat_optional_practice_goal': 'controlled_descent_2s',
            'squat_native_observation': 'squat-native-observation-v1',
            'squat_assessment_quality_verified': False,
            'squat_automatic_correctness_enabled': False,
            'squat_numeric_prescriptions_enabled': False,
            'correction_verified': False,
            'automatic_views': 'experimental_offline',
            'view_version': 'motion-view-segmentation-v3',
            'automatic_view_quality_verified': False,
            'foreground_subject_version': 'motion-foreground-torso-legs-v2',
            'foreground_subject_default': 'foreground_v2',
            'foreground_subject_only_output': True,
            'manual_selection_pose_scope': 'selected_subject_only',
            'foreground_subject_quality_verified': False,
            'profile_head_arms_version': 'motion-profile-head-arms-v2-radius-transition',
            'profile_head_arms_default': True,
            'profile_head_arms_quality_verified': False,
            'selected_n_head_when_current_linked': head_enabled,
            'unknown_n_owner_fallback': 'accepted_current_profile_pose_only',
            'head_center_consistency': {
                'version': 'current-head-face-hand-center-consistency-v2-box',
                'default': True, 'current_face_hand_conflict_only': True,
                'radius_or_body_changed': False, 'lookahead_frames': 0,
                'full_head_quality_verified': False,
            },
            'background_head_circles_in_subject_output': False,
            'head_size_transition': {
                'version': 'motion-head-radius-causal-transition-v1',
                'default': True, 'radius_only': True, 'current_head_required': True,
                'time_constant_seconds': .12, 'maximum_log_radius_per_second': 2.,
                'maximum_gap_seconds': .2, 'lookahead_frames': 0,
                'response_lag_is_zero': False, 'image_or_pose_history_retained': False,
            },
        },
        'capabilities': {
            'selective_original': False,
            'background_preserved': False,
            'tracking_verified': False,
            'privacy_certified': False,
            'research_candidates_enabled': False,
            'automatic_downloads': False,
        },
    }
    return {'app_engine_id': engine_id, 'app_revision': revision,
            'revision_schema': VERSION_SCHEMA, 'model_version': model_version}


def main():
    parser = argparse.ArgumentParser(description='Expected local App engine revision')
    parser.add_argument('--device', choices=('auto', 'cpu', 'dml'), default='auto')
    args = parser.parse_args()
    print(json.dumps(build_app_version(args.device), ensure_ascii=True, indent=2))


if __name__ == '__main__':
    main()
