"""Separate local App service; the legacy camera server remains unchanged.

The original image endpoints return source-free layers. Recorded-video jobs
use their own temporary inputs and explicitly selected output compositions.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
import re
import secrets
import threading
import time
import tempfile
import zipfile
from typing import Callable
from urllib.parse import parse_qsl, urlsplit, unquote

import cv2
import numpy as np

from .composition import draw_skeleton, skeleton_canvas, BODY_LINE_WIDTH, APP_BODY_LINE_WIDTH
from .app_errors import AppRequestError
from .motion_capacity import MotionTurns, cpu_budget
from .live_geometry import guard_live_geometry
from .output_layers import skeleton_alpha
from .bgra_buffers import compose_bgra
from .paths import ROOT, project_path
from .tracking import OnlineTracks, RecordedPoseTracks
from .app_version import build_app_version
from .motion import MotionAnalysis, VERSION as MOTION_VERSION, reference_library, DEFAULT_SUBJECT_MODE, TASKS as MOTION_TASKS
from .motion_cached import CachedMotion, CACHE_ROUTE
from .motion_history import MotionHistory, HISTORY_PREFIX, HISTORY_ID, REVIEW_LIMIT
from sqlite3 import Error as HistoryDatabaseError
from .motion_review import review_saved_report, MAX_REVIEW_BYTES
from .motion_interpretation import coach_api_bases, interpret_motion, interpret_squat_history, validate_coach_api
from .squat_demos import SquatDemos, DemoUnavailable, DEMO_ROUTE
from .app_examples import (EXAMPLE_ID, MEDIA_ROUTE, ExampleCatalog,
                           ExampleUnavailable, RangeNotSatisfiable, byte_range)


APP_ID = 'skeleton-privacy-app'
APP_VERSION = '0.1.0'
MAX_FRAME_BYTES = 2_000_000
MAX_WIDTH, MAX_HEIGHT = 1280, 720
MAX_SESSION_BODY_BYTES = 4096
SESSION_IDLE_SECONDS = 1800
_DEFAULT_BOUNDARY = object()

CAPABILITIES = {
    'motion_interpretation': 'source_timed_local_knowledge_v1',
    'motion_ground_direction': 'experimental_image_edge_candidate_user_confirmation_required',
    'motion_joint_squat_evaluation': 'thigh_ground_and_internal_knee_v3',
    'motion_low_review': 'same-frame-independent-window-v1',
    'motion_demo_library': 'historical_conditional_examples_not_certified_standard',
    'safe_skeleton': True,
    'transparent_skeleton': True,
    'recorded_skeleton_video': 'local-single-person-composition-v1',
    'original_preview': 'browser_local_only',
    'selective_original': False,
    'background_preserved': False,
    'tracking': 'bounded_box_association_unverified',
    'privacy_certified': False,
    'camera_starts_automatically': False,
    'source_recording': False,
    'remote_uploads': False,
    'max_width': MAX_WIDTH,
    'max_height': MAX_HEIGHT,
    'max_people': 5,
    'motion_analysis': 'experimental_2d_measurements',
    'motion_version': MOTION_VERSION,
    'motion_correction_verified': False,
    'motion_squat_assessment': 'evidence_v8_with_quantified_depth_and_front_review',
    'motion_foot_knowledge': 'observed_facts_only_validated_error_required',
    'motion_optional_tempo_goal': 'controlled_descent_2s_user_selected',
    'motion_numeric_prescriptions': False,
    'motion_squat_depth_goal': 'knee_depth_classification_90_110_gentle_reminder',
    'motion_auto_view': 'experimental_offline',
    'motion_auto_view_quality_verified': False,
}


def _jpeg_dimensions(raw):
    """Read bounded JPEG frame dimensions before allocating decoded pixels."""
    if len(raw) < 4 or raw[:2] != b'\xff\xd8':
        raise AppRequestError(400, 'invalid_frame')
    index = 2
    start_of_frame = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7,
                      0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
    while index < len(raw):
        if raw[index] != 0xFF:
            break
        while index < len(raw) and raw[index] == 0xFF:
            index += 1
        if index >= len(raw):
            break
        marker, index = raw[index], index + 1
        if marker in {0xD9, 0xDA, 0x00}:
            break
        if marker in {0xD8, 0x01} or 0xD0 <= marker <= 0xD7:
            continue
        if index + 2 > len(raw):
            break
        length = int.from_bytes(raw[index:index + 2], 'big')
        if length < 2 or index + length > len(raw):
            break
        if marker in start_of_frame:
            if length < 8:
                break
            height = int.from_bytes(raw[index + 3:index + 5], 'big')
            width = int.from_bytes(raw[index + 5:index + 7], 'big')
            return width, height
        index += length
    raise AppRequestError(400, 'invalid_frame')


@dataclass
class AppSession:
    token: str
    tracker: OnlineTracks = field(default_factory=OnlineTracks)
    last_frame_id: int = -1
    touched_at: float = field(default_factory=time.monotonic)
    motion: MotionAnalysis | None = None
    scanned_pixels: dict[int, bytes] = field(default_factory=dict)
    detection_cache: dict = field(default_factory=dict)
    crop_cache: dict = field(default_factory=dict)


def _default_pipeline(device: str, *, detector_threads=4, pose_threads=4, compact_cpu=False):
    # Import/load models only after an explicitly submitted inference frame.
    from .baseline import BaselinePipeline
    return BaselinePipeline(device=device, bind_pose_outputs=True, detector_threads=detector_threads,
                            pose_threads=pose_threads, compact_cpu=compact_cpu)


def _default_display(device: str, policy: dict):
    if not policy.get('runtime_registration_ready', False):
        raise ValueError('App display registration is unavailable')
    if policy.get('promoted') is not True and policy.get('head_enabled') is not True:
        return None
    from .app_display import FrameDisplay
    return FrameDisplay(device, body_policy='a-local-points' if policy.get('promoted') is True else 'legacy',
                        head_policy='yolov9-n-current-observation')


def _display_info(details):
    """Return bounded runtime facts; full coordinate audits stay in validators."""
    if details is None:
        return None
    stats = details['body_decisions']
    head = details.get('head_display') or {}
    return {
        'body_policy': details['body_policy'], 'head_policy': details['head_policy'],
        'body_version': stats.get('version'),
        'source_rows_removed': len(stats.get('a1_removed', [])),
        'current_head_candidates': details['current_head_candidates'],
        'current_head_matches': details['current_head_matches'],
        'head_envelope': deepcopy(details.get('head_envelope')),
        'head_display': {key:head.get(key) for key in
                         ('version','linked_heads','unlinked_heads','displayed_heads','rejected_heads','ownership_verified')},
        'lookahead_frames': 0, 'retained_image_or_pose_history': 0,
        'hidden_hand_visibility_certified': False,
    }


def _display_rejections(details):
    """Keep the legacy metric, or report the candidate's actual retained rows.

    A whole-row/group assignment is not a point-rejection count. Missing audit
    information stays unknown rather than becoming a misleading numeric zero.
    """
    stats = details['body_decisions']
    if details['body_policy'] == 'legacy':
        return deepcopy(stats)
    if details['body_policy'] == 'a-current-preserving':
        return deepcopy(stats['G_geometry_rejections'])
    if details['body_policy'] == 'a-local-points':
        core = stats.get('A_core_statistics', {})
        count = core.get('body_points_rejected')
        caps = stats.get('final_target_caps')
        known = (type(count) is int and count >= 0 and isinstance(caps, list) and
                 all(isinstance(cap, dict) and
                     isinstance(cap.get('G_disallowed_body_indices_not_revived'), list)
                     for cap in caps))
        body = (count + sum(len(cap['G_disallowed_body_indices_not_revived']) for cap in caps)
                if known else None)
        return {'body': body, 'hands': None, 'feet': None,
                'scope': 'retained source rows; whole-row removals reported separately'}
    return {'body': stats.get('body_points_rejected'), 'hands': None, 'feet': None}


def _boundary_head_drawer(drawer, source_rows, decoded_rows):
    """Keep current head callbacks bound to their original observation objects."""
    if drawer is None:
        return None
    if len(source_rows) != len(decoded_rows):
        raise ValueError('boundary_decoder_changed_person_rows')
    originals = {id(decoded): source for source, decoded in zip(source_rows, decoded_rows)}
    def current(canvas, row, width, height, project):
        source = originals.get(id(row))
        if source is not None:
            drawer(canvas, source, width, height, project)
    return current


class AppState:
    """One active session, one in-flight inference, one bounded tracker.

    Stop/reset acquire only the short metadata lock, never the inference gate.
    Results from invalidated sessions are discarded after any pending inference.
    No source image or output image is retained in session state.
    """
    def __init__(self, device='auto', pipeline_factory: Callable | None = None,
                 display_factory: Callable | None = None, *, boundary_decoder=_DEFAULT_BOUNDARY):
        self.device = device
        self.version_metadata = build_app_version(device)
        self.pipeline_factory = pipeline_factory or _default_pipeline
        self.pipeline = None
        # Frozen accepted policy; after cumulative subject preparation. An
        # injected observation pipeline keeps its caller's explicit policy.
        if boundary_decoder is _DEFAULT_BOUNDARY:
            policy = self.version_metadata.get('model_version', {}).get('boundary_observation', {})
            if pipeline_factory is None and policy.get('requested'):
                if not policy.get('enabled'):
                    raise ValueError('boundary_decoder_acceptance_registration_invalid')
                from .boundary_part_support import SupportedBoundaryDecoder
                if device == 'auto':
                    import onnxruntime as ort
                    boundary_device = 'dml' if 'DmlExecutionProvider' in ort.get_available_providers() else 'cpu'
                else:
                    boundary_device = device
                self.boundary_decoder = SupportedBoundaryDecoder(boundary_device)
            else:
                self.boundary_decoder = None
        else:
            self.boundary_decoder = boundary_decoder
        self._share_boundary_pose = (boundary_decoder is _DEFAULT_BOUNDARY
                                     and self.boundary_decoder is not None)
        # Explicit injected observation pipelines keep their original display
        # unless a paired display factory is supplied by that caller.
        frozen_policy = deepcopy(self.version_metadata.get('model_version', {}).get('display_policy', {}))
        self.display_factory = (display_factory if display_factory is not None else
                                (lambda requested, policy=frozen_policy: _default_display(requested, policy))
                                if pipeline_factory is None else lambda _: None)
        self.display = None
        self.display_initialized = False
        # One worker, used only by the local motion path and joined inside
        # the existing inference gate. Independent models never share a run.
        self.local_motion = False
        self.builtin_motion = pipeline_factory is None
        self.cpu_count = cpu_budget()
        self.limited_cpu = device == 'cpu' and self.cpu_count <= 4
        self.motion_turns = MotionTurns()
        self.motion_worker = None
        if device == 'cpu' and not self.limited_cpu and pipeline_factory is None and display_factory is None:
            self.motion_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix='motion-head')
        self.inference_gate = threading.Lock()
        self.session_lock = threading.Lock()
        self.review_gate = threading.BoundedSemaphore(2)
        self.interpret_gate = threading.BoundedSemaphore(2)
        self.active_session: AppSession | None = None
        self.hosted_sessions: dict[str, AppSession] = {}
        self.coach_apis = {}

    def status(self, owner=None):
        with self.session_lock:
            active = self._active_unlocked(owner)
            return {
                **deepcopy(self.version_metadata),
                'app_id': APP_ID,
                'version': APP_VERSION,
                'project_root': ROOT.resolve().as_posix(),
                'model_loaded': self.pipeline is not None,
                'head_model_loaded': getattr(self.display, 'head', None) is not None,
                'motion_cpu_budget': self.cpu_count,
                'motion_cpu_graphs': getattr(self.pipeline, 'compact_models', []),
                'session_active': active is not None,
                'capabilities': dict(CAPABILITIES),
            }

    def motion_version(self):
        """Fresh motion sessions must use the currently registered disk build.

        Existing sessions keep their frozen engine; no model is hot swapped.
        The motion page requires this route, so older services cannot silently
        present newly read static files as their own running implementation.
        """
        disk=build_app_version(self.device)
        return {'app_revision':self.version_metadata['app_revision'],
                'disk_revision':disk['app_revision'],
                'current':disk['app_revision']==self.version_metadata['app_revision'],
                'default_subject_mode':DEFAULT_SUBJECT_MODE,
                'subject_only_output':True}

    def _set_active_unlocked(self, owner, session):
        if owner is None:
            self.active_session = session
        elif session is None:
            self.hosted_sessions.pop(owner, None)
        else:
            self.hosted_sessions[owner] = session

    def end_hosted_session(self, owner):
        with self.session_lock:
            self._set_active_unlocked(owner, None)

    def _active_unlocked(self, owner=None):
        session = self.active_session if owner is None else self.hosted_sessions.get(owner)
        if session and time.monotonic() - session.touched_at > SESSION_IDLE_SECONDS:
            self._set_active_unlocked(owner, None)
            session = None
        return session

    def prepare_observation_models(self, *, require_current=False):
        if require_current or self.pipeline is None or not self.display_initialized:
            # Loaded sessions keep their own implementation without per-frame I/O.
            if build_app_version(self.device)['app_revision'] != self.version_metadata['app_revision']:
                raise AppRequestError(409, 'app_update_required')
        if self.pipeline is None:
            if self.builtin_motion and self.limited_cpu:
                self.pipeline = self.pipeline_factory(self.device, detector_threads=self.cpu_count,
                                                      pose_threads=min(self.cpu_count, 4), compact_cpu=True)
            elif (self.local_motion and require_current and self.device == 'cpu'
                    and self.cpu_count >= 16):
                # YOLOX scales independently of RTMW. Leave pose and head
                # reductions on the original thread counts.
                self.pipeline = self.pipeline_factory(self.device, detector_threads=16)
            else:
                self.pipeline = self.pipeline_factory(self.device)
            if self._share_boundary_pose and (self.local_motion or self.device == 'cpu'):
                # Both passes use the same RTMW weights and crop geometry. The
                # inference gate serializes their distinct input frames/crops.
                pose = self.pipeline.pose
                # A DirectML fallback must not silently change the independent
                # boundary policy. Share only on the intended provider.
                if (self.boundary_decoder.device == 'cpu' or
                        'DmlExecutionProvider' in pose.session.get_providers()):
                    self.boundary_decoder.local_pose = pose
        if not self.display_initialized:
            self.display = self.display_factory(self.device)
            self.display_initialized = True

    def motion_prepare(self, body):
        task = body.get('task') if isinstance(body, dict) else None
        if not isinstance(task, str) or task not in MOTION_TASKS or set(body) != {'task'}:
            raise AppRequestError(400, 'invalid_motion_config')
        # Measurement tasks use the same observation models. Warm
        # them without a source frame, tracker or active analysis session.
        cold = self.pipeline is None or not self.display_initialized
        if cold and self.inference_gate.acquire(blocking=False):
            try:
                self.prepare_observation_models(require_current=True)
                if (self.local_motion and self._share_boundary_pose and
                        task == 'bodyweight_squat' and self.boundary_decoder.model is None):
                    # Initialize the same edge verifier with the other 2D
                    # sessions. Never run inference before a frame arrives.
                    try:
                        from .candidates import RTMOTiny
                        self.boundary_decoder.model = RTMOTiny(self.boundary_decoder.device)
                    except Exception:
                        # Lazy construction retries if a frame needs the verifier.
                        pass
            finally:
                self.inference_gate.release()
        else:
            if not self.motion_version()['current']:
                raise AppRequestError(409, 'app_update_required')
            if self.pipeline is None or not self.display_initialized:
                raise AppRequestError(429, 'processing_busy')
        return {'task': task, 'prepared': True}

    def _require_unlocked(self, token, owner=None):
        session = self._active_unlocked(owner)
        if (not isinstance(token, str) or not session or
                not secrets.compare_digest(token, session.token)):
            raise AppRequestError(409, 'session_expired')
        return session

    def session_action(self, body, *, owner=None):
        if not isinstance(body, dict) or set(body) - {'action', 'session_id', 'motion'}:
            raise AppRequestError(400, 'invalid_session_request')
        action = body.get('action')
        motion = None
        if 'motion' in body:
            if action not in ('start', 'reset'):
                raise AppRequestError(400, 'invalid_motion_config')
            if not self.motion_version()['current']:
                raise AppRequestError(409, 'app_update_required')
            try:
                motion = MotionAnalysis(body['motion'])
            except (ValueError, TypeError):
                raise AppRequestError(400, 'invalid_motion_config') from None
        with self.session_lock:
            if action == 'start':
                if body.get('session_id') is not None:
                    raise AppRequestError(400, 'invalid_session_request')
                if owner is not None:
                    for key in tuple(self.hosted_sessions):
                        self._active_unlocked(key)
                    if owner not in self.hosted_sessions and len(self.hosted_sessions) >= 8:
                        raise AppRequestError(429, 'processing_busy')
                self._set_active_unlocked(owner, AppSession(secrets.token_urlsafe(24), motion=motion))
            elif action == 'reset':
                self._require_unlocked(body.get('session_id'), owner)
                self._set_active_unlocked(owner, AppSession(secrets.token_urlsafe(24), motion=motion))
            elif action == 'stop':
                self._require_unlocked(body.get('session_id'), owner)
                self._set_active_unlocked(owner, None)
                return {'stopped': True, 'session_id': body['session_id']}
            else:
                raise AppRequestError(400, 'invalid_session_request')
            return {'session_id': self._active_unlocked(owner).token,
                    'capabilities': dict(CAPABILITIES)}

    def motion_report(self, body, *, owner=None):
        if not isinstance(body, dict) or set(body) != {'session_id'}:
            raise AppRequestError(400, 'invalid_motion_request')
        with self.session_lock:
            session = self._require_unlocked(body['session_id'], owner)
            if session.motion is None:
                raise AppRequestError(409, 'not_motion_session')
        if not self.motion_turns.acquire(self.inference_gate, owner):
            raise AppRequestError(429, 'processing_busy')
        try:
            with self.session_lock:
                session = self._require_unlocked(body['session_id'], owner)
                session.touched_at = time.monotonic()
                report = session.motion.report(self.version_metadata['app_revision'])
                runtime = {}
                for name in ('detector', 'pose'):
                    model = getattr(self.pipeline, name, None)
                    engine = getattr(model, 'session', None)
                    runtime[name] = {
                        'registered_providers': engine.get_providers() if engine is not None else None,
                        'cpu_fallback_active': bool(getattr(model, 'fallback_reason', None)),
                    }
                head = getattr(self.display, 'head', None)
                if head is not None and hasattr(head, 'description'):
                    runtime['head'] = head.description()
                report['runtime_execution'] = runtime
                return report
        finally:
            self.inference_gate.release()

    def review_saved(self, body):
        if not self.motion_version()['current']:
            raise AppRequestError(409, 'app_update_required')
        if not self.review_gate.acquire(blocking=False):
            raise AppRequestError(429, 'processing_busy')
        try:
            try:
                return review_saved_report(body, self.version_metadata['app_revision'])
            except (ValueError, TypeError, KeyError, IndexError):
                raise AppRequestError(400, 'invalid_saved_motion_review') from None
        finally:
            self.review_gate.release()

    def coach_config(self, body=None, *, owner=None):
        with self.session_lock:
            if body == {'action': 'clear'}:
                self.coach_apis.pop(owner, None)
            elif body is not None:
                try:
                    self.coach_apis[owner] = validate_coach_api(body)
                except ValueError:
                    raise AppRequestError(400, 'invalid_coach_api') from None
            config = self.coach_apis.get(owner)
        return {'bases': coach_api_bases(), 'configured': config is not None,
                'base_url': config[0] if config else '', 'model': config[1] if config else ''}

    def interpret_saved(self, body, *, owner=None, history=False):
        if not self.interpret_gate.acquire(blocking=False):
            raise AppRequestError(429, 'processing_busy')
        try:
            with self.session_lock:
                config = self.coach_apis.get(owner)
            return interpret_squat_history(body, config) if history else interpret_motion(body, config)
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError):
            raise AppRequestError(400, 'invalid_motion_interpretation') from None
        finally:
            self.interpret_gate.release()

    def video_observations(self, fps, duration):
        if not self.motion_version()['current']:
            raise AppRequestError(409, 'app_update_required')
        observations = MotionAnalysis({'source_fps': fps, 'duration_seconds': duration,
                                       'subject_mode': DEFAULT_SUBJECT_MODE},
                                      observations_only=True)
        return AppSession(secrets.token_urlsafe(24), tracker=RecordedPoseTracks(), motion=observations)

    def _selected_observations(self, frame, pose_inputs, proposals, frame_id, received_ns, local, memo=None):
        # Empty crops may mean "entire frame" to a pose adapter.
        if not pose_inputs:
            return [], None
        display = self.display

        def heads():
            if not hasattr(display, 'heads_for_selected_pose'):
                return None
            if parallel and len(proposals) == 1:
                return display.head.detect(frame, frame_id, received_ns)
            return display.heads_for_selected_pose(frame, pose_inputs[0], proposals, frame_id, received_ns)

        def pose():
            if memo is None:
                return self.pipeline.pose_people(frame, pose_inputs)
            return self.pipeline.pose_people(frame, pose_inputs, crop_cache=memo)

        parallel = local and self.motion_worker is not None and getattr(display, 'head', None) is not None
        if not parallel:
            current = heads()
            return pose(), current
        future = self.motion_worker.submit(heads)
        try:
            rows = pose()
        finally:
            current = future.result()
        return rows, current

    def _locate_subject_candidates(self, frame, memo=None):
        if memo is not None:
            # Reuse only raw detector proposals. Tracking, selection and all
            # time-dependent checks still execute with the new presentation time.
            key = (frame.shape, hashlib.sha256(frame).digest())
            if memo.get('key') == key:
                memo['hits'] = memo.get('hits', 0) + 1
                return deepcopy(memo['value'])
        locate = getattr(self.pipeline, 'locate_subject_candidates', self.pipeline.locate_people)
        proposals, detected = locate(frame)
        # A truncated candidate list cannot establish uniqueness even if the
        # first few boxes contain one plausible match. Keep the detection count.
        result = (proposals if detected == len(proposals) else []), detected
        if memo is not None:
            memo.update(key=key, value=deepcopy(result))
        return result

    def infer(self, raw, token, frame_id, captured_at_ms, *, source_seconds=None, include_png=True,
              video_session=None, subject_scan=False, recorded_hand_refine=None, subject_check=False, owner=None):
        received_ns = time.monotonic_ns()
        if (not isinstance(frame_id, int) or isinstance(frame_id, bool) or
                not 0 <= frame_id <= 2**53 - 1 or
                not isinstance(captured_at_ms, (int, float)) or
                isinstance(captured_at_ms, bool) or
                not math.isfinite(captured_at_ms) or captured_at_ms < 0):
            raise AppRequestError(400, 'invalid_frame_metadata')
        if video_session is None:
            with self.session_lock:
                self._require_unlocked(token, owner)
        if not self.motion_turns.acquire(self.inference_gate, owner):
            raise AppRequestError(429, 'processing_busy')
        try:
            with self.session_lock:
                session = video_session if video_session is not None else self._require_unlocked(token, owner)
                scan = session.motion.subject_scan if session.motion is not None else None
                if session.motion is not None:
                    try:
                        session.motion.validate_time(source_seconds)
                    except (ValueError, TypeError):
                        raise AppRequestError(400, 'invalid_motion_source_time') from None
                elif source_seconds is not None:
                    raise AppRequestError(400, 'not_motion_session')
                if subject_check:
                    if subject_scan or scan is None or not scan.anchor_failed:
                        raise AppRequestError(409, 'invalid_motion_subject_scan')
                elif subject_scan:
                    try:
                        if scan is None:
                            raise ValueError()
                        scan.validate(frame_id, source_seconds)
                    except ValueError:
                        raise AppRequestError(400, 'invalid_motion_subject_scan') from None
                elif scan is not None and not scan.ready:
                    raise AppRequestError(409, 'invalid_motion_subject_scan')
                elif frame_id <= session.last_frame_id:
                    raise AppRequestError(409, 'frame_out_of_order')
                session.touched_at = time.monotonic()
            if not isinstance(raw, bytes) or not 0 < len(raw) <= MAX_FRAME_BYTES:
                raise AppRequestError(413, 'frame_too_large')
            width, height = _jpeg_dimensions(raw)
            if not 1 <= width <= MAX_WIDTH or not 1 <= height <= MAX_HEIGHT:
                raise AppRequestError(400, 'invalid_frame')
            frame = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
            if (frame is None or frame.ndim != 3 or
                    frame.shape[:2] != (height, width) or
                    not 1 <= frame.shape[1] <= MAX_WIDTH or
                    not 1 <= frame.shape[0] <= MAX_HEIGHT):
                raise AppRequestError(400, 'invalid_frame')
            began = time.monotonic()
            self.prepare_observation_models()
            if subject_check:
                proposals, detected = self._locate_subject_candidates(frame)
                with self.session_lock:
                    self._require_unlocked(token, owner)
                complete = detected == len(proposals)
                return {'unique_candidate': complete and scan.has_unique_candidate(proposals, width, height)}
            # Frame requests are serialized. Only the track state belongs to
            # this session; stop/reset never mutate it during observation.
            self.pipeline.tracker = session.tracker
            if subject_scan:
                proposals, detected = self._locate_subject_candidates(frame)
                tracked = session.tracker.update(proposals, source_seconds)
                try:
                    locked = scan.add(frame_id, source_seconds, width, height, tracked, detected)
                except ValueError as error:
                    raise AppRequestError(400, str(error)) from None
                session.scanned_pixels[frame_id] = hashlib.sha256(frame).digest()
                with self.session_lock:
                    if self._require_unlocked(token, owner) is not session:
                        raise AppRequestError(409, 'session_expired')
                return {'anchor_locked': locked}
            # Offline clips associate by source time. Model/decoding stalls are
            # not evidence that the person left the recorded scene.
            expected_pixels = session.scanned_pixels.get(frame_id)
            if expected_pixels is not None and hashlib.sha256(frame).digest() != expected_pixels:
                raise AppRequestError(409, 'motion_subject_frame_changed')
            try:
                cached = scan.take(frame_id, source_seconds, width, height) if scan is not None else None
            except ValueError:
                raise AppRequestError(400, 'invalid_motion_subject_scan') from None
            session.scanned_pixels.pop(frame_id, None)
            with self.session_lock:
                if video_session is None:
                    self._require_unlocked(token, owner)
                session.last_frame_id = frame_id
            scanned_status = None
            current_heads = None
            selected_scope = video_session is None and scan is not None
            if selected_scope:
                if cached is None:
                    proposals, detected = self._locate_subject_candidates(
                        frame, session.detection_cache if self.builtin_motion else None)
                    proposals = session.tracker.update(proposals, source_seconds)
                    # Evaluate ownership once with all current detector boxes.
                    _, scanned_status = scan.lock.select(proposals, width, height, source_seconds)
                else:
                    proposals, detected, scanned_status = cached
                pose_inputs = ([p for p in proposals if p.get('observed') is True
                                and p.get('track_id') == scanned_status['track_id']]
                               if scanned_status['status'] == 'locked' else [])
                if len(pose_inputs) != 1:
                    pose_inputs = []
                rows, current_heads = self._selected_observations(
                    frame, pose_inputs, proposals, frame_id, received_ns, owner is None,
                    session.crop_cache if self.builtin_motion else None)
            elif cached is None:
                rows, detected = self.pipeline.observe(
                    frame, source_seconds if session.motion is not None else time.monotonic())
            else:
                proposals, detected, scanned_status = cached
                rows = self.pipeline.pose_people(frame, proposals)
            raw_motion_rows = rows
            observed_ns = time.monotonic_ns()
            drawer, display_details = None, None
            if self.display is None or (selected_scope and not rows):
                rows, rejected = guard_live_geometry(rows, frame.shape)
            else:
                rows, drawer, display_details = self.display.prepare(
                    frame, rows, frame_id=frame_id, capture_ns=received_ns,
                    **({'current_heads': current_heads} if current_heads is not None else {}))
                # A's whole-group ownership decisions do not define the old
                # point-rejection metric for hands/feet. Report that explicitly.
                rejected = _display_rejections(display_details)
            screened_rows = rows
            motion_restored = 0
            if session.motion is not None and session.motion.subject_lock is not None:
                linked_heads = (display_details.get('current_linked_head_geometry')
                                if display_details is not None else None)
                rows,motion_restored=session.motion.prepare_observations(
                    raw_motion_rows,rows,width,height,source_seconds,
                    current_linked_heads=linked_heads, scanned_status=scanned_status)
                drawer=session.motion.drawing_head(drawer)
                if session.motion.config['subject_mode']=='foreground_v1':
                    # Explicit historical mode keeps its accepted artwork.
                    # Its copied body rows must not reuse an identity-bound
                    # all-person n drawer or emit unowned background heads.
                    drawer=None
            output_rows=rows
            subject_only=session.motion is not None and session.motion.subject_lock is not None
            if subject_only:
                selection=session.motion.subject_status
                output_rows=([r for r in rows if r['track_id']==selection['track_id']]
                             if selection['status']=='locked' else [])
            boundary_audit = None
            if self.boundary_decoder is not None:
                if (self._share_boundary_pose and self.boundary_decoder.device == 'dml'
                        and self.boundary_decoder.local_pose is self.pipeline.pose
                        and 'DmlExecutionProvider' not in self.pipeline.pose.session.get_providers()):
                    self.boundary_decoder.local_pose = None
                source_output_rows = output_rows
                output_rows, boundary_audit = self.boundary_decoder.prepare(
                    frame, output_rows, frame_id=frame_id, capture_ns=received_ns)
                drawer = _boundary_head_drawer(drawer, source_output_rows, output_rows)
                if subject_only:
                    selected_by_id = {r['track_id']: r for r in output_rows}
                    rows = [selected_by_id.get(r['track_id'], r) for r in rows]
                else:
                    rows = output_rows
            inferred_at = time.monotonic()
            line_width = (APP_BODY_LINE_WIDTH if subject_only and
                          session.motion.config['subject_mode']=='foreground_v2' else BODY_LINE_WIDTH)
            if video_session is not None:
                if recorded_hand_refine is not None and len(output_rows) == 1:
                    output_rows = [recorded_hand_refine(raw_motion_rows, screened_rows, output_rows[0], (width, height))]
                layer = draw_skeleton(np.zeros(frame.shape, np.uint8), output_rows,
                                      head_drawer=drawer, body_line_width=line_width)
                okay, png = cv2.imencode('.png', compose_bgra(layer, skeleton_alpha(layer)))
                if not okay:
                    raise AppRequestError(503, 'processing_unavailable')
                return {'png': png.tobytes(), 'subject': output_rows[0] if output_rows else None,
                        'proposals': [{key: row[key] for key in ('track_id', 'box')}
                                      for row in raw_motion_rows]}
            safe = skeleton_canvas(frame.shape, output_rows, head_drawer=drawer, body_line_width=line_width)
            jpeg_ok, jpeg = cv2.imencode('.jpg', safe,
                                        [cv2.IMWRITE_JPEG_QUALITY, 90])
            png_ok, png = True, None
            if include_png:
                layer = draw_skeleton(np.zeros(frame.shape, np.uint8), output_rows, head_drawer=drawer, body_line_width=line_width)
                alpha = skeleton_alpha(layer)
                transparent = compose_bgra(layer, alpha)
                png_ok, png = cv2.imencode('.png', transparent)
            if not jpeg_ok or not png_ok:
                raise AppRequestError(503, 'processing_unavailable')
            people = []
            for row in output_rows:
                box = np.asarray(row['box'], dtype=float)
                if box.shape != (4,) or not np.isfinite(box).all():
                    continue
                people.append({'track_id': int(row['track_id']),
                               'box': box.tolist(), 'observed': True})
            produced_at = time.monotonic()
            result = {
                'session_id': token, 'frame_id': frame_id,
                'width': int(frame.shape[1]), 'height': int(frame.shape[0]),
                'image_jpeg': base64.b64encode(jpeg).decode('ascii'),
                'image_png': base64.b64encode(png).decode('ascii') if include_png else None,
                'people': people,
                'info': {
                    'mode': 'neutral_background_baseline',
                    'contains_source_pixels': False,
                    'inference_duration_ms': round((produced_at - began) * 1000, 2),
                    'duration_scope': 'model_initialization_if_needed_observe_guard_boundary_render_encode',
                    'detected_people': int(detected),
                    'drawn_people': len(output_rows),
                    'motion_subject_only': subject_only,
                    'people_limit_reached': detected > CAPABILITIES['max_people'],
                    'geometry_rejected_points': rejected,
                    'background_preserved': False,
                    'selective_original': False,
                    'tracking_verified': False,
                    'display_preparation': _display_info(display_details),
                    'motion_leg_points_restored': motion_restored,
                    'motion_arm_points_restored': (session.motion.arm_points_restored
                                                  if session.motion is not None else 0),
                    'motion_head_size_transition': (deepcopy(session.motion.head_size_transition.audit)
                        if session.motion is not None and session.motion.config['subject_mode']=='foreground_v2'
                        else None),
                    'body_line_width_pixels': line_width,
                    'motion_head_center_consistency': (deepcopy(session.motion.head_center_audit)
                        if session.motion is not None and session.motion.config['subject_mode']=='foreground_v2'
                        else None),
                    'motion_head_source': ('legacy_current_pose_compatibility'
                        if session.motion is not None and session.motion.config['subject_mode']=='foreground_v1'
                        else session.motion.prepared_head_source
                        if session.motion is not None else None),
                },
                'timestamps': {
                    'captured_at_ms': captured_at_ms,
                    'capture_clock': 'browser_performance_now',
                    'server_request_received_monotonic_ms': received_ns / 1_000_000,
                    'server_body_observed_monotonic_ms': observed_ns / 1_000_000,
                    'head_capture_ns_scope': 'server_request_received_monotonic; not browser capture time',
                    'inference_completed_monotonic_ms': inferred_at * 1000,
                    'output_monotonic_ms': produced_at * 1000,
                    'server_clock': 'python_monotonic',
                    'clocks_synchronized': False,
                },
                'capabilities': dict(CAPABILITIES),
            }
            if boundary_audit is not None:
                result['info']['boundary_observation'] = boundary_audit
            if selected_scope:
                # Global detection and tracking still see every original proposal.
                # These two audits describe only rows that actually ran RTMW.
                result['info']['pose_audit_scope'] = 'locked_subject_only' if raw_motion_rows else 'no_locked_subject'
                result['info']['pose_rows_evaluated'] = len(raw_motion_rows)
            with self.session_lock:
                if self._require_unlocked(token, owner) is not session:
                    raise AppRequestError(409, 'session_expired')
                if session.motion is not None:
                    measurement_started=time.monotonic()
                    result['motion_sample'] = session.motion.add(
                        rows, detected, width, height, frame_id, source_seconds,frame_bgr=frame)
                    if selected_scope:
                        if (self.local_motion and not self.limited_cpu and owner is None and session.motion.config['task'] == 'bodyweight_squat'
                                and session.motion.subject_samples):
                            subject = session.motion.subject_samples[-1]
                            if subject.get('status') == 'locked' and 'box' in subject:
                                result['twin_subject'] = deepcopy(subject)
                        preview = session.motion.squat_preview()
                        if preview is not None:
                            result['squat_preview'] = preview
                    result['info']['ground_and_measurement_duration_ms']=round((time.monotonic()-measurement_started)*1000,3)
                session.touched_at = time.monotonic()
            return result
        except AppRequestError:
            raise
        except Exception:
            # Never include source pixels, private paths or raw model errors.
            raise AppRequestError(503, 'processing_unavailable') from None
        finally:
            self.inference_gate.release()


STATIC_FILES = {
    '/motion-atlas.css': ('motion-atlas.css', 'text/css; charset=utf-8'),
    '/motion-atlas.js': ('motion-atlas.js', 'text/javascript; charset=utf-8'),
    '/motion-atlas-player.js': ('motion-atlas-player.js', 'text/javascript; charset=utf-8'),
    '/motion-atlas-model.js': ('motion-atlas-model.js', 'text/javascript; charset=utf-8'),
    **{'/assets/motion-atlas-' + figure + '.bin': ('assets/motion-atlas-' + figure + '.bin', 'application/octet-stream')
       for figure in ('male', 'female')},
    '/assets/motion-atlas.json': ('assets/motion-atlas.json', 'application/json; charset=utf-8'),
    **{'/assets/motion-atlas-' + part + '.webp': ('assets/motion-atlas-' + part + '.webp', 'image/webp')
       for part in ('icons', 'body', 'moves')},
    **{'/' + name: (name, kind) for kind, names in (
        ('text/html; charset=utf-8', ('squat-room.html',)),
        ('text/css; charset=utf-8', ('squat-room.css',)),
        ('text/javascript; charset=utf-8', ('squat-room.js', 'squat-room-boot.js', 'squat-room-data.js', 'squat-room-launch.js', 'squat-twin.js')),
        ('application/octet-stream', ('assets/squat-room.bin',)),
        ('application/json; charset=utf-8', ('assets/squat-sample-rig3d.json',)),
        ('text/html; charset=utf-8', ('motion-studio.html', 'motion-history.html')),
        ('text/css; charset=utf-8', ('motion-studio.css', 'motion-history.css', 'motion-session.css', 'motion-review-charts.css')),
        ('text/javascript; charset=utf-8', ('motion-studio.js', 'motion-history.js', 'motion-history-store.js', 'motion-review-charts.js', 'motion-review-desk.js')),
        ('application/json; charset=utf-8', ('assets/motion-sample.json',)),
        ('image/jpeg', ('assets/motion-sample-frames.jpg',)),
        ('image/webp', ('assets/motion-guide-front.webp', 'assets/motion-guide-side.webp')),
        ('text/javascript; charset=utf-8', ('motion-capture-guide.js',)),
    ) for name in names},
    '/appearance.js': ('appearance.js', 'text/javascript; charset=utf-8'),
    '/assets/motion-study.webp': ('assets/motion-study.webp', 'image/webp'),
    '/interface.css': ('interface.css', 'text/css; charset=utf-8'),
    '/interface-sheets.js': ('interface-sheets.js', 'text/javascript; charset=utf-8'),
    '/video-skeleton.html': ('video-skeleton.html', 'text/html; charset=utf-8'),
    '/video-skeleton.css': ('video-skeleton.css', 'text/css; charset=utf-8'),
    '/video-skeleton.js': ('video-skeleton.js', 'text/javascript; charset=utf-8'),
    '/video-avatar.js': ('video-avatar.js', 'text/javascript; charset=utf-8'),
    '/video-model-assets.js': ('video-model-assets.js', 'text/javascript; charset=utf-8'),
    '/motion-low-detail.js': ('motion-low-detail.js', 'text/javascript; charset=utf-8'),
    '/motion-quick-review.js': ('motion-quick-review.js', 'text/javascript; charset=utf-8'),
    '/motion-quick-state.js': ('motion-quick-state.js', 'text/javascript; charset=utf-8'),
    '/motion-quick-review.css': ('motion-quick-review.css', 'text/css; charset=utf-8'),
    '/model-studio.html': ('model-studio.html', 'text/html; charset=utf-8'),
    '/model-studio.css': ('model-studio.css', 'text/css; charset=utf-8'),
    '/model-entry.js': ('model-entry.js', 'text/javascript; charset=utf-8'),
    '/model-studio.js': ('model-studio.js', 'text/javascript; charset=utf-8'),
    '/model-rig.js': ('model-rig.js', 'text/javascript; charset=utf-8'),
    '/model-rig-state.js': ('model-rig-state.js', 'text/javascript; charset=utf-8'),
    '/workspace.html': ('workspace.html', 'text/html; charset=utf-8'),
    '/workspace.css': ('workspace.css', 'text/css; charset=utf-8'),
    '/workspace.js': ('workspace.js', 'text/javascript; charset=utf-8'),
    '/motion-workbench.css': ('motion-workbench.css', 'text/css; charset=utf-8'),
    '/motion-workbench.js': ('motion-workbench.js', 'text/javascript; charset=utf-8'),
    '/motion-boot.js': ('motion-boot.js', 'text/javascript; charset=utf-8'),
    '/motion-group-report.js': ('motion-group-report.js', 'text/javascript; charset=utf-8'),
    '/workbench-state.js': ('workbench-state.js', 'text/javascript; charset=utf-8'),
    '/studio-source.js': ('studio-source.js', 'text/javascript; charset=utf-8'),
    '/motion-player.js': ('motion-player.js', 'text/javascript; charset=utf-8'),
    **{'/vendor/media-chrome/' + p.relative_to(ROOT / 'web/app/vendor/media-chrome').as_posix():
       ('vendor/media-chrome/' + p.relative_to(ROOT / 'web/app/vendor/media-chrome').as_posix(), 'text/javascript; charset=utf-8')
       for p in sorted((ROOT / 'web/app/vendor/media-chrome').rglob('*.js'))},
    '/motion-analysis.html': ('motion-analysis.html', 'text/html; charset=utf-8'),
    '/motion-analysis.css': ('motion-analysis.css', 'text/css; charset=utf-8'),
    '/motion-evaluation.css': ('motion-evaluation.css', 'text/css; charset=utf-8'),
    '/motion-analysis.js': ('motion-analysis.js', 'text/javascript; charset=utf-8'),
    '/motion-analysis-state.js': ('motion-analysis-state.js', 'text/javascript; charset=utf-8'),
    '/motion.html': ('motion.html', 'text/html; charset=utf-8'),
    '/motion.css': ('motion.css', 'text/css; charset=utf-8'),
    '/motion.js': ('motion.js', 'text/javascript; charset=utf-8'),
    '/squat-trim.js': ('squat-trim.js', 'text/javascript; charset=utf-8'),
    '/motion-state.js': ('motion-state.js', 'text/javascript; charset=utf-8'),
    '/motion-subject-retry.js': ('motion-subject-retry.js', 'text/javascript; charset=utf-8'),
    '/motion-source-rate.js': ('motion-source-rate.js', 'text/javascript; charset=utf-8'),
    '/motion-review.js': ('motion-review.js', 'text/javascript; charset=utf-8'),
    '/motion-result.js': ('motion-result.js', 'text/javascript; charset=utf-8'),
    '/squat-assessment.js': ('squat-assessment.js', 'text/javascript; charset=utf-8'),
    '/assets/capture-guide-reference.png': ('assets/capture-guide-reference.png', 'image/png'),
    '/': ('index.html', 'text/html; charset=utf-8'),
    '/app.js': ('app.js', 'text/javascript; charset=utf-8'),
    '/state.js': ('state.js', 'text/javascript; charset=utf-8'),
    '/demo.js': ('demo.js', 'text/javascript; charset=utf-8'),
    '/style.css': ('style.css', 'text/css; charset=utf-8'),
    '/icons.svg': ('icons.svg', 'image/svg+xml'),
    '/icon.svg': ('icon.svg', 'image/svg+xml'),
    '/icon.ico': ('icon.ico', 'image/x-icon'),
    '/icon-256.png': ('icon-256.png', 'image/png'),
    '/manifest.webmanifest': ('manifest.webmanifest', 'application/manifest+json'),
    '/examples.html': ('examples.html', 'text/html; charset=utf-8'),
    '/examples.css': ('examples.css', 'text/css; charset=utf-8'),
    '/examples.js': ('examples.js', 'text/javascript; charset=utf-8'),
    '/examples-state.js': ('examples-state.js', 'text/javascript; charset=utf-8'),
    '/app-example-loader.js': ('app-example-loader.js', 'text/javascript; charset=utf-8'),
}


class AppHTTPServer(ThreadingHTTPServer):
    # Leave headroom for simultaneous module requests at startup.
    request_queue_size = 32


def create_server(port=4190, device='auto', *, state=None, example_catalog=None, demo_catalog=None, motion_history=None, hosted=None):
    """Bind only loopback. Tests may inject an in-memory fake model state."""
    app_state = state or AppState(device)
    live = None
    if hosted is None:
        from .app_live import AppLive, GESTURE_DEMO, PREFIX as LIVE_PREFIX
        from .app_video import RecordedVideo, MAX_VIDEO_BYTES
        from .app_video_models import VideoModelLibrary, MAX_MODEL_PACKAGE
        from . import app_dance_avatars
        from .squat_compute import SquatCompute
        squat_compute = SquatCompute()
        if state is None:
            app_state.local_motion = not squat_compute.port
        live = AppLive(app_state)
        video = RecordedVideo(app_state)
        video_models = VideoModelLibrary()
    video_prefix = '/api/app/video-skeleton'
    model_prefix = '/api/app/video-models'
    job_route = re.compile(re.escape(video_prefix) + r'/([a-f0-9]{32})(?:/(.*))?$')
    model_route = re.compile(re.escape(model_prefix) + r'/([a-f0-9]{64})/(asset|thumbnail)$')
    cached_motion = CachedMotion()
    history = motion_history if motion_history is not None else MotionHistory()
    if demo_catalog is None:
        try:demo_catalog=SquatDemos()
        except (OSError,ValueError,KeyError,TypeError):demo_catalog=None
    if example_catalog is None:
        try:
            example_catalog = ExampleCatalog()
        except (ExampleUnavailable, OSError, ValueError):
            # A missing/broken optional library must not break local processing.
            example_catalog = None

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.0'

        def setup(self):
            super().setup()
            self.connection.settimeout(15)

        def log_message(self, *_):
            pass

        def permitted(self):
            hosts = {f'127.0.0.1:{self.server.server_port}',
                     f'localhost:{self.server.server_port}'}
            origins = {f'http://{host}' for host in hosts}
            return (self.headers.get('Host') in hosts and
                    (self.headers.get('Origin') is None or
                     self.headers.get('Origin') in origins))

        def common_headers(self):
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Referrer-Policy', 'same-origin' if hosted else 'no-referrer')
            self.send_header('Permissions-Policy', 'camera=(self), microphone=()')
            if live is not None and self.path.startswith(LIVE_PREFIX):
                self.send_header('Content-Security-Policy',
                    "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; "
                    "style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; "
                    "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'; "
                    "object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'")
                return
            # Media Chrome creates shadow-root styles. Only this read-only
            # analysis page permits inline CSS; scripts/connections stay local.
            analysis_route = self.path.split('?',1)[0] == '/motion-analysis.html'
            graphics_page = self.path.split('?', 1)[0]
            graphic_routes = ('/model-studio.html', '/video-skeleton.html')
            has_import_map = not hosted and graphics_page in graphic_routes
            script_policy = "script-src 'self'; "
            if has_import_map:
                text = project_path('web/app' + graphics_page).read_text(encoding='utf-8')
                import_map = re.search(r'<script type="importmap">(.*?)</script>', text, re.S).group(1)
                digest = base64.b64encode(hashlib.sha256(import_map.encode()).digest()).decode()
                script_policy = "script-src 'self' 'sha256-" + digest + "'; "
            style_policy = ("style-src 'self' 'unsafe-inline'; "
                            if analysis_route or graphics_page == '/squat-room.html' else "style-src 'self'; ")
            self.send_header('Content-Security-Policy',
                "default-src 'self'; " + script_policy + style_policy +
                "img-src 'self' blob: data:; media-src 'self' blob:; " +
                ("connect-src 'self' blob:; " if has_import_map else "connect-src 'self'; ") + "object-src 'none'; base-uri 'none'; " +
                ("frame-ancestors 'self'; " if analysis_route or self.path in
                   ('/squat-room.html', '/motion-studio.html?workspace=1', '/motion.html?workspace=1', '/motion.html?workspace=1&studio=1', '/motion-history.html?embedded=1', '/privacy.html?workspace=1', '/model-studio.html?workspace=1',
                  '/video-skeleton.html?workspace=1')
                 else "frame-ancestors 'none'; ") + "form-action 'self'")

        def reply(self, status, data, kind='application/json; charset=utf-8', extra_headers=None):
            self.send_response(status)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(data)))
            self.common_headers()
            for name, value in (extra_headers or {}).items():
                self.send_header(name, value)
            self.end_headers()
            if self.command == 'HEAD':
                return
            try:
                self.wfile.write(data)
            except (ConnectionError, TimeoutError):
                pass

        def json_reply(self, status, value):
            self.reply(status, json.dumps(value, ensure_ascii=False,
                                          allow_nan=False).encode('utf-8'))

        def failure(self, status, code):
            self.json_reply(status, {'error': code})

        def media_reply(self, example_id, kind, *, cached=False, demo=False):
            if example_catalog is None and not cached and not demo:
                return self.failure(503, 'examples_unavailable')
            item = (demo_catalog.media(example_id,kind) if demo else (cached_motion.load(example_id)['source'], 'video/mp4') if cached
                    else example_catalog.media(example_id, kind))
            if item is None:
                return self.failure(404, 'not_found')
            return self.file_reply(*item)

        def file_reply(self, path, media_type, *, role_asset=False):
            try:
                # Open before sending headers so an absent asset yields a clean
                # JSON error. Read only the requested bounded slice in chunks.
                stream = path.open('rb')
            except OSError:
                return self.failure(404, 'not_found')
            with stream:
                try:
                    stat = os.fstat(stream.fileno())
                    size = stat.st_size
                    first, last, partial = byte_range(self.headers.get('Range'), size)
                except RangeNotSatisfiable:
                    return self.reply(416, b'', media_type, {'Content-Range': f'bytes */{size}', 'Accept-Ranges': 'bytes'})
                except OSError:
                    return self.failure(404, 'not_found')
                count = max(0, last - first + 1) if size else 0
                self.send_response(206 if partial else 200)
                self.send_header('Content-Type', media_type)
                self.send_header('Content-Length', str(count))
                self.send_header('Accept-Ranges', 'bytes')
                if role_asset:
                    self.send_header('X-Role-Revision', str(stat.st_mtime_ns))
                if partial:
                    self.send_header('Content-Range', f'bytes {first}-{last}/{size}')
                self.common_headers()
                self.end_headers()
                if self.command == 'HEAD':
                    return
                try:
                    stream.seek(first)
                    remaining = count
                    while remaining:
                        block = stream.read(min(64 * 1024, remaining))
                        if not block:
                            break
                        self.wfile.write(block)
                        remaining -= len(block)
                except (BrokenPipeError, ConnectionResetError, TimeoutError, OSError):
                    pass

        def read_body(self, limit):
            length = self.body_length(limit)
            body = self.rfile.read(length)
            if len(body) != length:
                raise AppRequestError(400, 'incomplete_body')
            return body

        def body_length(self, limit):
            if self.headers.get('Transfer-Encoding'):
                raise AppRequestError(400, 'invalid_body_length')
            raw_length = self.headers.get('Content-Length', '')
            if not raw_length.isdecimal():
                raise AppRequestError(400, 'invalid_body_length')
            length = int(raw_length)
            if not 0 < length <= limit:
                raise AppRequestError(413, 'body_too_large')
            return length

        def video_get(self):
            try:
                if self.path == model_prefix:
                    return self.json_reply(200, {'models': app_dance_avatars.presets() + video_models.list(),
                                                 'recent': video_models.recent()})
                model = model_route.fullmatch(self.path)
                if model:
                    model_id, kind = model.groups()
                    if kind == 'thumbnail':
                        if app_dance_avatars.installed(model_id):
                            return self.reply(200, app_dance_avatars.thumbnail(model_id), 'image/png')
                        return self.reply(200, video_models.thumbnail(model_id), 'image/png')
                    return self.file_reply(video_models.path(model_id), 'application/octet-stream', role_asset=True)
                matched = job_route.fullmatch(self.path)
                if not matched:
                    return self.failure(404, 'not_found')
                job_id, action = matched.groups()
                job = video.get(job_id)
                if not action:
                    return self.json_reply(200, job.status())
                if action == 'poses' and job.poses is not None:
                    return self.json_reply(200, {'poses': job.poses})
                if action == 'export':
                    return self.json_reply(200, video.export_status(job))
                output = re.fullmatch(r'output/([a-f0-9]{32})\.(mp4|blend)', action)
                if output:
                    with job.lock:
                        export = video.export_status(job)
                        if export['state'] == 'done' and export['id'] == output.group(1):
                            folder = job.folder / job.export['folder'].name
                            if output.group(2) == 'blend':
                                if export['kind'] == 'native-dance':
                                    return self.file_reply(folder / 'editable.blend', 'application/octet-stream')
                            else:
                                return self.file_reply(folder / 'output.mp4', 'video/mp4')
                frame = re.fullmatch(r'(bones|original|scene)/(\d{1,4})', action)
                if job.info and frame:
                    kind, index = frame.group(1), int(frame.group(2))
                    if index < job.count and (kind != 'scene' or (job.scene and job.scene['available'])):
                        return self.reply(200, job.frame(kind, index).read_bytes(),
                                          'image/png' if kind == 'bones' else 'image/jpeg')
                return self.failure(404, 'not_found')
            except AppRequestError as error:
                return self.failure(error.status, error.code)
            except (OSError, ValueError, KeyError, TypeError):
                return self.failure(404, 'not_found')

        def video_post(self):
            content_type = self.headers.get('Content-Type', '').split(';')[0].strip()
            try:
                if self.path == model_prefix + '/recent' and content_type == 'application/json':
                    model_id = json.loads(self.read_body(MAX_SESSION_BODY_BYTES))['id']
                    if not isinstance(model_id, str) or not (
                            app_dance_avatars.installed(model_id) or
                            any(role['id'] == model_id for role in video_models.list())):
                        return self.failure(404, 'not_found')
                    return self.json_reply(200, {'recent': video_models.remember(model_id)})
                if self.path == model_prefix and content_type == 'application/octet-stream':
                    length = self.body_length(MAX_MODEL_PACKAGE)
                    with tempfile.TemporaryFile() as package:
                        remaining = length
                        while remaining:
                            block = self.rfile.read(min(1024 * 1024, remaining))
                            if not block:
                                raise AppRequestError(400, 'incomplete_body')
                            package.write(block)
                            remaining -= len(block)
                        package.seek(0)
                        return self.json_reply(200, video_models.save(package, length))
                if self.path == video_prefix and content_type == 'application/octet-stream':
                    return self.json_reply(200, video.start(self.rfile, self.body_length(MAX_VIDEO_BYTES),
                        self.headers.get('X-Prepare-Avatar') == '1'))
                matched = job_route.fullmatch(self.path)
                if not matched:
                    return self.failure(404, 'not_found')
                job_id, action = matched.groups()
                job = video.get(job_id)
                frame = re.fullmatch(r'export/([a-f0-9]{32})/(\d{1,4})', action or '')
                if frame and content_type == 'image/jpeg':
                    jpeg = self.read_body(MAX_FRAME_BYTES)
                    return self.json_reply(200, video.add_export_frame(
                        job, frame.group(1), int(frame.group(2)), jpeg, _jpeg_dimensions(jpeg)))
                if content_type != 'application/json':
                    return self.failure(415, 'unsupported_content_type')
                body = json.loads(self.read_body(MAX_SESSION_BODY_BYTES))
                if action == 'prepare':
                    return self.json_reply(200, video.prepare(job))
                if action == 'cancel':
                    job.cancel.set()
                elif action == 'close':
                    video.close(job)
                elif action == 'export':
                    return self.json_reply(200, video.begin_export(job, body['view'], body.get('model'), body.get('revision')))
                elif action == 'cancel-export':
                    video.stop_export(job)
                else:
                    return self.failure(404, 'not_found')
                return self.json_reply(200, {'ok': True})
            except AppRequestError as error:
                return self.failure(error.status, error.code)
            except (OSError, ValueError, KeyError, TypeError):
                return self.failure(400, 'invalid_video_request')

        def do_GET(self):
            if hosted and not hosted.admit(self):
                return
            if not hosted and not self.permitted():
                return self.failure(403, 'request_not_allowed')
            if self.path == '/api/app/motion/coach-config':
                return self.json_reply(200, app_state.coach_config(owner=self.motion_account.id if hosted else None))
            if self.path == HISTORY_PREFIX or self.path.startswith(HISTORY_PREFIX + '/'):
                try:
                    records = hosted.account_history(self.motion_account, history) if hosted else history
                    if self.path == HISTORY_PREFIX:
                        return self.json_reply(200, {'results': records.list()})
                    return self.reply(200, records.read(self.path[len(HISTORY_PREFIX)+1:]), 'application/json; charset=utf-8')
                except AppRequestError as error:
                    return self.failure(error.status, error.code)
                except (OSError, HistoryDatabaseError):
                    return self.failure(503, 'history_storage_unavailable')
            if live is not None and self.path.startswith((video_prefix, model_prefix)):
                return self.video_get()
            if live is not None and self.path == LIVE_PREFIX + 'gesture-demo.webm':
                return self.file_reply(GESTURE_DEMO, 'video/webm')
            if live is not None and self.path.startswith(LIVE_PREFIX):
                try:
                    data, kind = live.get(self.path)
                    return self.reply(200, data, kind)
                except FileNotFoundError:
                    return self.failure(404, 'not_found')
                except (OSError, ValueError, KeyError):
                    return self.failure(503, 'live_assets_unavailable')
            if self.path in ('/api/status', '/api/app/status'):
                return self.json_reply(200, app_state.status(self.motion_account.id) if hosted else app_state.status())
            if self.path == '/api/app/motion/version':
                return self.json_reply(200, app_state.motion_version())
            if self.path == '/api/app/examples':
                if example_catalog is None:
                    return self.failure(503, 'examples_unavailable')
                return self.json_reply(200, example_catalog.public())
            if self.path == '/api/app/motion/reference':
                return self.json_reply(200, reference_library())
            if self.path == '/api/app/motion/demos':
                if hosted:
                    return self.json_reply(200, {'items': []})
                return self.json_reply(200, demo_catalog.public()) if demo_catalog else self.failure(503,'demos_unavailable')
            demo = DEMO_ROUTE.fullmatch(self.path)
            if demo:
                if demo_catalog is None:return self.failure(503,'demos_unavailable')
                cid,kind=demo.groups()
                try:
                    if kind in ('video','overlay','skeleton'):return self.media_reply(cid,kind,demo=True)
                    return self.reply(200,demo_catalog.bottom(cid),'image/jpeg')
                except (OSError,ValueError,KeyError,zipfile.BadZipFile):
                    return self.failure(404,'demo_unavailable')
            if self.path == '/api/app/motion/cached':
                if hosted:
                    return self.json_reply(200, {'results': []})
                return self.json_reply(200, cached_motion.public())
            cached = CACHE_ROUTE.fullmatch(self.path)
            if cached:
                cid, kind, index = cached.groups()
                try:
                    if kind == 'report':
                        return self.json_reply(200, cached_motion.report(cid))
                    if kind == 'original':
                        return self.media_reply(cid, kind, cached=True)
                    if kind.startswith('overlay/'):
                        return self.reply(200, cached_motion.overlay(cid, int(index)), 'image/png')
                    return self.reply(200, cached_motion.skeleton(cid, int(index)), 'image/jpeg')
                except (OSError, ValueError, KeyError, TypeError):
                    return self.failure(404, 'cached_result_unavailable')
            media = MEDIA_ROUTE.fullmatch(self.path)
            if media:
                return self.media_reply(*media.groups())
            route = self.path
            if route == '/assets/motion-sample.mp4':
                return self.file_reply(project_path('web/app/assets/motion-sample.mp4'), 'video/mp4')
            if route == '/assets/motion-sample.webm':
                return self.file_reply(project_path('web/app/assets/motion-sample.webm'), 'video/webm')
            if route == '/motion-history.html?embedded=1':
                route = '/motion-history.html'
            if route == '/motion-studio.html?workspace=1':
                route = '/motion-studio.html'
            if route == '/motion.html?workspace=1&studio=1' or re.fullmatch(r'/motion\.html\?(?:history=[0-9a-f]{64}|cache=clip[12])', route):
                route = '/motion.html'
            if route == '/motion-analysis.html?studio=1':
                route = '/motion-analysis.html'
            for prefix, base in (('/model-lib/three/', ROOT/'.research/avatar-runtime/three'),
                                 ('/model-lib/three-vrm/', ROOT/'.research/avatar-runtime/three-vrm')):
                if route.startswith(prefix):
                    target = (base / unquote(route[len(prefix):])).resolve()
                    if not target.is_relative_to(base.resolve()) or target.suffix != '.js':
                        return self.failure(404, 'not_found')
                    try:
                        if target.stat().st_size > 2_000_000:
                            return self.failure(404, 'not_found')
                        return self.reply(200, target.read_bytes(), 'text/javascript; charset=utf-8')
                    except OSError:
                        return self.failure(404, 'not_found')
            if route == '/model-studio.html?workspace=1':
                route = '/model-studio.html'
            if route == '/video-skeleton.html?workspace=1':
                route = '/video-skeleton.html'
            if route in ('/motion-analysis.html?embedded=1','/motion-analysis.html?embedded=1&quick=1'):
                route = '/motion-analysis.html'
            if route == '/motion.html?workspace=1':
                route = '/motion.html'
            if route == '/privacy.html?workspace=1':
                route = '/'
            if route.startswith('/?'):
                parsed = urlsplit(route)
                query = parse_qsl(parsed.query, keep_blank_values=True)
                if len(query) == 1 and query[0][0] == 'example' and EXAMPLE_ID.fullmatch(query[0][1]):
                    route = '/'
            item = STATIC_FILES.get(route)
            if item is None:
                return self.failure(404, 'not_found')
            filename, kind = item
            try:
                data = project_path('web/app/' + filename).read_bytes()
                if hosted:
                    data = hosted.adapt_page(filename, data, self.motion_account)
                return self.reply(200, data, kind)
            except OSError:
                return self.failure(404, 'not_found')

        def do_HEAD(self):
            self.do_GET()

        def do_POST(self):
            if hosted and not hosted.admit(self):
                return
            if not hosted and not self.permitted():
                return self.failure(403, 'request_not_allowed')
            if not hosted and self.path == '/api/app/motion/twin':
                if self.headers.get_content_type() != 'application/json':
                    return self.failure(415, 'unsupported_content_type')
                try:
                    status, result = squat_compute.request(self.read_body(10_000_000))
                except AppRequestError as exc:
                    return self.failure(exc.status, exc.code)
                return self.json_reply(status, result)
            if self.path in (HISTORY_PREFIX + '/save', HISTORY_PREFIX + '/remove',
                             HISTORY_PREFIX + '/compare-reference', HISTORY_PREFIX + '/explain-reference', HISTORY_PREFIX + '/set-reference'):
                try:
                    records = hosted.account_history(self.motion_account, history) if hosted else history
                    if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
                        return self.failure(415, 'unsupported_content_type')
                    if self.path.endswith(('/compare-reference', '/explain-reference', '/set-reference')):
                        try:
                            args = json.loads(self.read_body(4096))
                            if not isinstance(args, dict):
                                raise ValueError()
                            result = (records.set_squat_reference(args) if self.path.endswith('/set-reference')
                                      else records.compare_squat_reference(args))
                            if self.path.endswith('/explain-reference'):
                                owner = self.motion_account.id if hosted else None
                                result = app_state.interpret_saved(result, owner=owner, history=True)
                        except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
                            return self.failure(400, 'invalid_history_request')
                        return self.json_reply(200, result)
                    rid = self.headers.get('X-Review-Id', '')
                    if not HISTORY_ID.fullmatch(rid):
                        return self.failure(400, 'invalid_history_id')
                    if self.path.endswith('/save'):
                        data = self.read_body(REVIEW_LIMIT)
                        args = (rid, unquote(self.headers.get('X-Review-Title','')), self.headers.get('X-Review-Date',''),
                                self.headers.get('X-Review-Migration') == '1')
                        saved = hosted.save_history(records, data, *args) if hosted else records.save(data, *args)
                        return self.json_reply(200, {'id':rid, 'available':saved is not None})
                    else:
                        if self.read_body(16) != b'{}':
                            return self.failure(400, 'invalid_history_request')
                        records.remove(rid)
                    return self.json_reply(200, {'id':rid})
                except AppRequestError as error:
                    return self.failure(error.status, error.code)
                except (OSError, HistoryDatabaseError):
                    return self.failure(503, 'history_storage_unavailable')
            if live is not None and self.path.startswith((video_prefix, model_prefix)):
                return self.video_post()
            if live is not None and self.path in tuple(LIVE_PREFIX + name for name in ('start', 'infer', 'hand-proposals', 'hand-preview', 'pose', 'stop','fast','refine-infer','refine-pose','refine-hand-proposals','refine-discard','body-frame')):
                try:
                    action = self.path.removeprefix(LIVE_PREFIX)
                    content_type = self.headers.get('Content-Type', '').split(';', 1)[0].strip()
                    if action == 'hand-preview' and content_type == 'image/jpeg':
                        body = {'session_id': self.headers.get('X-Live-Session'),
                                'seconds': float(self.headers['X-Source-Seconds']),
                                'jpeg_bytes': self.read_body(200_000)}
                    elif content_type == 'application/json':
                        body = json.loads(self.read_body(MAX_FRAME_BYTES))
                    else:
                        return self.failure(415, 'unsupported_content_type')
                    return self.json_reply(200, live.request(action, body))
                except AppRequestError as error:
                    return self.failure(error.status, error.code)
                except (ValueError, KeyError, TypeError):
                    return self.failure(400, 'invalid_live_request')
                except Exception:
                    return self.failure(503, 'live_processing_unavailable')
            json_routes = {
                '/api/app/session': app_state.session_action,
                '/api/app/motion/prepare': app_state.motion_prepare,
                '/api/app/motion/report': app_state.motion_report,
                '/api/app/motion/review': app_state.review_saved,
                '/api/app/motion/interpret': app_state.interpret_saved,
                '/api/app/motion/coach-config': app_state.coach_config,
            }
            scan_route = self.path == '/api/app/motion/subject-scan'
            check_route = self.path == '/api/app/motion/subject-check'
            if self.path != '/api/app/frame' and not (scan_route or check_route) and self.path not in json_routes:
                return self.failure(404, 'not_found')
            try:
                if self.path in json_routes:
                    if self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
                        raise AppRequestError(415, 'unsupported_content_type')
                    try:
                        limit = MAX_REVIEW_BYTES if self.path.endswith(('/review', '/interpret')) else MAX_SESSION_BODY_BYTES
                        body = json.loads(self.read_body(limit))
                    except (ValueError, UnicodeError):
                        raise AppRequestError(400, 'invalid_session_request') from None
                    if (hosted and self.path == '/api/app/session' and isinstance(body, dict)
                            and body.get('action') in ('start', 'reset') and 'motion' not in body):
                        raise AppRequestError(400, 'invalid_motion_config')
                    owner = ({'owner': self.motion_account.id} if hosted and self.path in
                             ('/api/app/session', '/api/app/motion/report', '/api/app/motion/interpret',
                              '/api/app/motion/coach-config') else {})
                    return self.json_reply(200, json_routes[self.path](body, **owner))
                if self.headers.get('Content-Type') != 'image/jpeg':
                    raise AppRequestError(415, 'unsupported_content_type')
                raw_id = self.headers.get('X-Frame-Id', '')
                if not raw_id.isdecimal() or len(raw_id) > 16:
                    raise AppRequestError(400, 'invalid_frame_metadata')
                try:
                    captured = float(self.headers.get('X-Captured-At', ''))
                except ValueError:
                    raise AppRequestError(400, 'invalid_frame_metadata') from None
                raw = self.read_body(MAX_FRAME_BYTES)
                source_seconds = None
                if self.headers.get('X-Source-Seconds') is not None:
                    try:
                        source_seconds = float(self.headers['X-Source-Seconds'])
                    except ValueError:
                        raise AppRequestError(400, 'invalid_motion_source_time') from None
                result = app_state.infer(raw, self.headers.get('X-App-Session'),
                                         int(raw_id), captured, source_seconds=source_seconds,
                                         subject_scan=scan_route, subject_check=check_route,
                                         **({'owner': self.motion_account.id} if hosted else {}))
                return self.json_reply(200, result)
            except AppRequestError as error:
                return self.failure(error.status, error.code)
            except Exception:
                return self.failure(503, 'processing_unavailable')

    server = AppHTTPServer(('127.0.0.1', port), Handler)
    server.daemon_threads = True
    server.app_state = app_state
    server.live = live
    return server


def serve(port=4190, device='auto'):
    server = create_server(port, device)
    print(f'App ready: http://127.0.0.1:{server.server_port}/ ; camera remains off.', flush=True)
    print(f"READY {server.server_port} {server.app_state.version_metadata['app_revision']}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        with server.app_state.session_lock:
            server.app_state.active_session = None
        server.server_close()


def main():
    parser = argparse.ArgumentParser(description='Local skeleton-privacy App service')
    parser.add_argument('--port', type=int, default=4190)
    parser.add_argument('--device', choices=('auto', 'cpu', 'dml'), default='auto')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('port must be 1..65535')
    if args.device == 'cpu' and os.name == 'nt' and os.environ.get('MOTION_CPU_PAIR') == '1':
        from .motion_capacity import limit_local_cpu_pair
        limit_local_cpu_pair()
    serve(args.port, args.device)


if __name__ == '__main__':
    main()
