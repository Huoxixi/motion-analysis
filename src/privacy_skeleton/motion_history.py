"""User-saved portable skeleton reviews, shared by local application launch ports."""
import base64
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import math
import re
import sqlite3

from .app_errors import AppRequestError
from .paths import ROOT
from .squat_reference_group import compare_groups, summarize_record

HISTORY_PREFIX = '/api/app/motion/history'
HISTORY_ID = re.compile(r'[a-f0-9]{64}')
REVIEW_LIMIT = 64 * 1024 * 1024
DISK_LIMIT = 2 * 1024 * 1024 * 1024
SCHEMA = 'skeleton-practice-result-v1'
TASKS = {'bodyweight_squat', 'goblet_squat', 'lat_pulldown', 'treadmill_run', 'outdoor_run', 'other'}


def invalid():
    raise AppRequestError(400, 'invalid_history_result')


def no_media(value):
    """Allow derived measurements and text outside the explicitly permitted skeleton frames."""
    if isinstance(value, dict):
        for key, child in value.items():
            if key in ('jpeg', 'png', 'audio', 'video', 'base64', 'source_pixels', 'original_pixels', 'image_bytes'):
                invalid()
            no_media(child)
    elif isinstance(value, list):
        for child in value:
            no_media(child)
    elif isinstance(value, str):
        if len(value) > 16 * 1024 or value.lower().startswith(('data:', 'blob:')):
            invalid()


def validate(raw, rid):
    if not HISTORY_ID.fullmatch(rid) or hashlib.sha256(raw).hexdigest() != rid:
        raise AppRequestError(400, 'history_checksum_failed')
    payload = json.loads(raw)
    if not isinstance(payload, dict) or payload.keys() - {'report', 'review', 'original_review',
            'source_identity', 'presentation', 'inference', 'frames'}:
        invalid()
    frames, report = payload.get('frames'), payload.get('report')
    if not isinstance(report, dict) or not isinstance(frames, list) or not 1 <= len(frames) <= 1800:
        invalid()
    if report.get('contains_source_pixels') or report.get('contains_audio') or payload.get('presentation', {}).get('contains_source_pixels') is not False:
        invalid()
    task = report.get('config', {}).get('task')
    rows = report.get('samples')
    if task not in TASKS or not isinstance(rows, list) or len(rows) != len(frames):
        invalid()
    # Verify the saved frame association without assuming the two arrays are sorted alike.
    samples = {s['frame_id']:s['source_seconds'] for s in rows}
    previous = -1
    for frame in frames:
        if not isinstance(frame, dict) or set(frame) != {'frame_id', 'source_seconds', 'jpeg'}:
            invalid()
        t = frame['source_seconds']
        if type(t) not in (int, float) or not math.isfinite(t) or t <= previous or t < 0 or samples.pop(frame['frame_id'], None) != t:
            invalid()
        previous = t
        jpeg = frame['jpeg']
        if jpeg is not None:
            if not isinstance(jpeg, str) or len(jpeg) > 4 * 1024 * 1024 or not jpeg.startswith('/9j/'):
                invalid()
            base64.b64decode(jpeg, validate=True)
    no_media({k:v for k,v in payload.items() if k != 'frames'})
    return task


class MotionHistory:
    def __init__(self, directory=None, *, disk_limit=None):
        self.directory = directory or ROOT / 'data' / 'private' / 'motion-history'
        self.path = self.directory / 'reviews.sqlite3'
        self.disk_limit = disk_limit

    def connect(self):
        self.directory.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=10)
        try:
            db.execute('CREATE TABLE IF NOT EXISTS reviews '
                       '(id TEXT PRIMARY KEY, title TEXT NOT NULL, saved TEXT NOT NULL, task TEXT NOT NULL, body BLOB NOT NULL)')
            db.execute('CREATE TABLE IF NOT EXISTS removed (id TEXT PRIMARY KEY)')
            db.execute('CREATE TABLE IF NOT EXISTS squat_reference (slot INTEGER PRIMARY KEY CHECK(slot=1), review_id TEXT NOT NULL)')
        except Exception:
            db.close()
            raise
        return db

    def list(self):
        if not self.path.exists():
            return []
        with closing(self.connect()) as db:
            rows = db.execute('SELECT id,title,saved,task,ref.review_id IS NOT NULL FROM reviews '
                              'LEFT JOIN squat_reference AS ref ON ref.review_id=reviews.id ORDER BY saved DESC').fetchall()
        return [dict(id=rid, title=title, dateTime=date, task=task, kind='personal', available=True,
                     **({'squatReference': True} if pinned else {}))
                for rid,title,date,task,pinned in rows]

    def compare_squat_reference(self, body):
        ids, side = body.get('ids'), body.get('side')
        if (body.keys() != {'ids', 'side', 'confirmed'} or body['confirmed'] is not True
                or side not in ('left', 'right') or not isinstance(ids, list) or not 2 <= len(ids) <= 12
                or not all(isinstance(i, str) and HISTORY_ID.fullmatch(i) for i in ids) or len(set(ids)) != len(ids)):
            invalid()
        groups = []
        if not self.path.exists():
            raise AppRequestError(404, 'history_not_found')
        with closing(self.connect()) as db:
            db.execute('BEGIN')
            ref = db.execute('SELECT review_id FROM squat_reference WHERE slot=1').fetchone()
            for rid in ids:
                row = db.execute('SELECT body,saved FROM reviews WHERE id=? AND task=?', (rid, 'bodyweight_squat')).fetchone()
                if not row:
                    raise AppRequestError(404, 'history_not_found')
                groups.append({'id': rid, 'saved': row[1], **summarize_record(json.loads(row[0])['payload'], side)})
        groups.sort(key=lambda g:g['saved'])
        return compare_groups(groups, ref[0] if ref else None)

    def set_squat_reference(self, body):
        rid, previous = body.get('id'), body.get('previous')
        if (body.keys() != {'id', 'previous'} or not isinstance(rid, str) or not HISTORY_ID.fullmatch(rid)
                or (previous is not None and (not isinstance(previous, str) or not HISTORY_ID.fullmatch(previous)))):
            invalid()
        with closing(self.connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT 1 FROM reviews WHERE id=? AND task=?',(rid,'bodyweight_squat')).fetchone():
                raise AppRequestError(404, 'history_not_found')
            active = db.execute('SELECT review_id FROM squat_reference WHERE slot=1').fetchone()
            current = active[0] if active else None
            if current != rid:
                if previous != current:
                    raise AppRequestError(409, 'reference_changed')
                db.execute('INSERT OR REPLACE INTO squat_reference VALUES (1,?)', (rid,))
        return {'reference_id': rid}

    def read(self, rid):
        if not self.path.is_file() or not HISTORY_ID.fullmatch(rid):
            raise AppRequestError(404, 'history_not_found')
        with closing(self.connect()) as db:
            row = db.execute('SELECT body FROM reviews WHERE id=?', (rid,)).fetchone()
        if row is None:
            raise AppRequestError(404, 'history_not_found')
        return row[0]

    def save(self, raw, rid, title, created, migration=False):
        if len(raw) > REVIEW_LIMIT:
            raise AppRequestError(413, 'body_too_large')
        try:
            task = validate(raw, rid)
        except (ValueError, UnicodeError, KeyError, TypeError, AttributeError, RecursionError):
            invalid()
        try:
            saved = datetime.fromisoformat(created.replace('Z','+00:00'))
            if saved.tzinfo is None:
                raise ValueError()
            saved = saved.astimezone(timezone.utc).isoformat()
        except (OverflowError, ValueError):
            saved = datetime.now(timezone.utc).isoformat()
            created = saved
        # Reassemble a canonical portable file without changing the exact payload bytes.
        envelope = json.dumps(dict(schema=SCHEMA,created_at=created,sha256=rid),separators=(',',':')).encode()
        body = envelope[:-1] + b',"payload":' + raw + b'}'
        if len(body) > REVIEW_LIMIT:
            raise AppRequestError(413, 'body_too_large')
        label = ''.join(c for c in title.rsplit('/',1)[-1].rsplit(chr(92),1)[-1] if c.isprintable()).strip()[:100]
        with closing(self.connect()) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if db.execute('SELECT 1 FROM reviews WHERE id=?',(rid,)).fetchone():
                return rid
            if migration and db.execute('SELECT 1 FROM removed WHERE id=?',(rid,)).fetchone():
                return None
            total = db.execute('SELECT COALESCE(SUM(length(body)),0) FROM reviews').fetchone()[0]
            if total + len(body) > (DISK_LIMIT if self.disk_limit is None else self.disk_limit):
                raise AppRequestError(507, 'history_storage_full')
            db.execute('INSERT INTO reviews VALUES (?,?,?,?,?)',(rid,label or '训练复盘',saved,task,body))
            db.execute('DELETE FROM removed WHERE id=?',(rid,))
        return rid

    def remove(self, rid):
        if not HISTORY_ID.fullmatch(rid):
            invalid()
        if self.path.exists():
            with closing(self.connect()) as db, db:
                if db.execute('DELETE FROM reviews WHERE id=?',(rid,)).rowcount:
                    db.execute('DELETE FROM squat_reference WHERE review_id=?', (rid,))
                    db.execute('INSERT OR IGNORE INTO removed VALUES (?)',(rid,))

