"""Two explicitly registered local practice results; never inference or discovery.

Old selected samples/events remain original. Both-side values are a separately
labelled calculation from the same cached qualified coordinates. No RGB cache.
"""
from copy import deepcopy
import hashlib
import json
import re
import threading
import time

import cv2
import numpy as np

from .paths import ROOT
from .motion import measure
from .motion_summary import phase_tempo_summary
from .composition import skeleton_canvas, draw_skeleton
from .motion_upper_body import make_profile_head_drawer
from .squat_assessment import capture_observation, assess_squat

BASE = 'outputs/02-运动分析/motion-side-measurement-v1'
CACHE_ROUTE = re.compile(r'/api/app/motion/cached/(clip[12])/(report|original|(?:skeleton|overlay)/(\d{1,4})\.(?:jpg|png))\Z')
REGISTERED = {
    'clip1': ('第一段练习（动作末尾不完整）', '1532a3ae8fa35a8a918e118b878c568a.mp4',
              '6ff6adf811555a7e7c5829e7a2c66013fe1cbad8b1b611f6ad802adde28fd055', 301),
    'clip2': ('第二段练习（含完整候选）', '332d947f90d1bcf5c1aa4991808b0d99.mp4',
              'c0f280ff6c476f8d6b309ac00588501c39b70da71b25c233fd5e055a1c4cde3b', 379),
}


class CachedMotion:
    def __init__(self, root=None):
        self.root = (root or ROOT).resolve()
        self.lock = threading.Lock()
        self.loaded = {}  # fixed two numerical results, no image history
        self.render_gate = threading.BoundedSemaphore(2)
        self.decode_lock = threading.Lock()
        self.decoders = {}  # at most two bounded codec contexts; no RGB history

    def path(self, relative):
        path = (self.root / relative).resolve()
        if not path.is_relative_to(self.root):
            raise ValueError('cached_result_unavailable')
        return path

    def public(self):
        return {'local_only': True, 'inference': False, 'results': [
            {'id': cid, 'title': data[0], 'source_sha256': data[2], 'available': self.available(cid)}
            for cid, data in REGISTERED.items()]}

    def available(self, cid):
        return all(self.path(p).is_file() for p in (
            f'{BASE}/{cid}-formal-report.json', f'{BASE}/{cid}-formal-rows.json',
            f'data/private/phone/{REGISTERED[cid][1]}'))

    def load(self, cid):
        if cid not in REGISTERED:
            raise ValueError('cached_result_unavailable')
        with self.lock:
            if cid in self.loaded:
                return self.loaded[cid]
            title, name, expected, count = REGISTERED[cid]
            source = self.path(f'data/private/phone/{name}')
            digest = hashlib.sha256()
            with source.open('rb') as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b''):
                    digest.update(block)
            if digest.hexdigest() != expected:
                raise ValueError('cached_source_changed')
            content_hashes = {}
            def read(suffix, limit):
                path = self.path(f'{BASE}/{cid}-{suffix}.json')
                if path.stat().st_size > limit:
                    raise ValueError('cached_result_too_large')
                raw = path.read_bytes()
                content_hashes[suffix] = hashlib.sha256(raw).hexdigest()
                return json.loads(raw)
            original = read('formal-report', 5 * 1024 * 1024)
            rows = read('formal-rows', 20 * 1024 * 1024)
            if len(rows) != count or len(original['samples']) != count:
                raise ValueError('cached_result_incomplete')
            report = deepcopy(original)
            for row, sample in zip(rows, report['samples']):
                if row['frame_id'] != sample['frame_id']:
                    raise ValueError('cached_frame_mismatch')
                subject = row['subject']
                sample['side_measurements'] = {}
                for side in ('left', 'right'):
                    value = measure([subject] if subject else [], int(subject is not None),
                                    405, 720, {'view': 'side', 'side': side}, row['subject_id'])
                    value.pop('angle_geometry', None)
                    sample['side_measurements'][side] = value
                sample['side_selection_state'] = 'resolved' if sample['view'] == 'side' else 'not_applicable'
            report['action_summary'] = phase_tempo_summary(report['config']['task'],
                report['samples'], report['events'], report['candidate_cycles'])
            report['measurement_consistency'] = {'both_side_values_preserved': True,
                'anatomical_side_verified': False,
                'note': '原最终侧与原指标未改；两侧补表由缓存合格坐标按共享公式计算。'}
            report['cache_provenance'] = {'id': cid, 'title': title,
                'original_app_revision': original['app_revision'],
                'original_analysis_version': original['analysis_version'],
                'source_sha256': expected, 'new_inference': False,
                'cache_sha256': content_hashes,
                'preview': '旧坐标与旧头部几何由共享绘制器重绘；未调用当前模型重新推理。',
                'overlay_available': True,
                'overlay_policy': 'on_request_native_and_input_sha256_verified_RAM_only_old_coordinates'}
            report['squat_assessment'] = assess_squat(report, native_observations={
                row['frame_id']: capture_observation([row['subject']] if row['subject'] else [],
                    int(row['subject'] is not None), 405, 720, row['subject_id']) for row in rows})
            report['squat_assessment']['derivation'] = {'new_inference': False,
                'source': 'registered_original_native_coordinate_cache',
                'coordinate_cache_sha256': content_hashes['formal-rows']}
            result = {'report': report, 'rows': rows, 'source': source}
            self.loaded[cid] = result
            return result

    def report(self, cid):
        result = self.load(cid)
        return {'report': result['report'], 'width': 405, 'height': 720,
                'original_url': f'/api/app/motion/cached/{cid}/original',
                'frames': [{'source_seconds': s['source_seconds'], 'sample': s,
                    'jpeg_url': f'/api/app/motion/cached/{cid}/skeleton/{s["frame_id"]}.jpg',
                    'overlay_url': f'/api/app/motion/cached/{cid}/overlay/{s["frame_id"]}.png'}
                    for s in result['report']['samples']]}

    def skeleton(self, cid, index):
        result = self.load(cid)
        if not 0 <= index < len(result['rows']):
            raise ValueError('cached_frame_unavailable')
        with self.render_gate:
            row = result['rows'][index]
            drawer = make_profile_head_drawer(row['subject_id'], prepared_geometry=row['head_geometry'])
            canvas = skeleton_canvas((720, 405, 3), [row['subject']] if row['subject'] else [], head_drawer=drawer)
            ok, encoded = cv2.imencode('.jpg', canvas, [cv2.IMWRITE_JPEG_QUALITY, 90])
            if not ok:
                raise ValueError('cached_frame_unavailable')
            return encoded.tobytes()

    def close(self):
        with self.decode_lock:
            for decoder in self.decoders.values():
                decoder['cap'].release()
            self.decoders.clear()

    def _native_at(self, cid, index, result):
        # iPhone B-frame random seeking can produce a different decoded frame.
        # Read the original sequence, advancing a bounded decoder for playback;
        # a repeated/backward request starts again, never substitutes a neighbor.
        with self.decode_lock:
            now = time.monotonic()
            for key in list(self.decoders):
                d = self.decoders[key]
                if now-d['used'] > 30 or key == cid and index <= d['index']:
                    d['cap'].release()
                    del self.decoders[key]
            if cid not in self.decoders:
                self.decoders[cid] = {'cap': cv2.VideoCapture(str(result['source'])), 'index': -1, 'used': now}
            d = self.decoders[cid]
            try:
                native = None
                while d['index'] < index:
                    ok, native = d['cap'].read()
                    if not ok:
                        raise ValueError('cached_native_frame_unavailable')
                    d['index'] += 1
                row = result['rows'][index]
                if native is None or hashlib.sha256(native.tobytes()).hexdigest() != row.get('native_frame_sha256'):
                    raise ValueError('cached_native_frame_mismatch')
                d['used'] = now
                return native
            except Exception:
                d['cap'].release()
                self.decoders.pop(cid, None)
                raise

    def overlay(self, cid, index):
        """Opt-in local review, exact original input; never inference or RGB storage."""
        result = self.load(cid)
        if not 0 <= index < len(result['rows']):
            raise ValueError('cached_frame_unavailable')
        with self.render_gate:
            row = result['rows'][index]
            native = self._native_at(cid, index, result)
            ok, jpeg = cv2.imencode('.jpg', cv2.resize(native, (405, 720)), [cv2.IMWRITE_JPEG_QUALITY, 90])
            if not ok or hashlib.sha256(jpeg.tobytes()).hexdigest() != row.get('input_jpeg_sha256'):
                raise ValueError('cached_input_frame_mismatch')
            source = cv2.imdecode(np.frombuffer(jpeg.tobytes(), np.uint8), cv2.IMREAD_COLOR)
            drawer = make_profile_head_drawer(row['subject_id'], prepared_geometry=row['head_geometry'])
            image = draw_skeleton(source, [row['subject']] if row['subject'] else [], head_drawer=drawer)
            ok, encoded = cv2.imencode('.png', image)
            if not ok:
                raise ValueError('cached_frame_unavailable')
            return encoded.tobytes()
