"""Fixed, local-only example catalogue and bounded media range contracts.

The catalogue contains deliberately selected project media, never a directory
browser or a path supplied by an HTTP request. It does not run inference.
"""
from __future__ import annotations

from copy import deepcopy
import json
from pathlib import Path, PurePosixPath
import re

from .paths import ROOT


MAX_EXAMPLES = 11
MAX_MANIFEST_BYTES = 256 * 1024
MANIFEST_PATH = 'configs/app-examples.json'
EXAMPLE_ID = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*\Z')
MEDIA_ROUTE = re.compile(r'/api/app/examples/([a-z0-9]+(?:-[a-z0-9]+)*)/media/(original|skeleton|comparison|poster)\Z')
MEDIA_TYPES = {'.mp4': 'video/mp4', '.webm': 'video/webm',
               '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg'}
VIDEO_KINDS = ('original', 'skeleton', 'comparison')
RECORDING_BINDING_FIELDS = ('expected_engine_id', 'expected_body_policy_version', 'expected_head_sha256')
MODEL_TOKEN = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,159}\Z')


class ExampleUnavailable(Exception):
    """An intentionally non-specific public failure for a bad catalogue."""


class RangeNotSatisfiable(ValueError):
    pass


def byte_range(value: str | None, size: int):
    """Return an inclusive single range; malformed/multiple ranges are refused."""
    if not value:
        return 0, max(0, size - 1), False
    match = re.fullmatch(r'bytes=([0-9]*)-([0-9]*)', value)
    if not match or size <= 0:
        raise RangeNotSatisfiable()
    start, end = match.groups()
    # Bound integer parsing as well as file I/O, including adversarial headers.
    if not (start or end) or max(len(start), len(end)) > 20:
        raise RangeNotSatisfiable()
    if not start:
        suffix = int(end)
        if suffix <= 0:
            raise RangeNotSatisfiable()
        return max(0, size - suffix), size - 1, True
    first = int(start)
    last = int(end) if end else size - 1
    if first >= size or last < first:
        raise RangeNotSatisfiable()
    return first, min(last, size - 1), True


def _text(value, maximum=1200):
    if not isinstance(value, str) or len(value) > maximum or '\x00' in value:
        raise ExampleUnavailable()
    return value


def _text_list(value, maximum=20):
    if not isinstance(value, list) or len(value) > maximum:
        raise ExampleUnavailable()
    return [_text(item) for item in value]


class ExampleCatalog:
    def __init__(self, root=None, *, document=None):
        self.root = Path(root).resolve() if root is not None else ROOT.resolve()
        self._items = []
        self._media = {}
        if document is None:
            path = self.root / MANIFEST_PATH
            try:
                if path.stat().st_size > MAX_MANIFEST_BYTES:
                    raise ExampleUnavailable()
                with path.open('rb') as stream:
                    raw = stream.read(MAX_MANIFEST_BYTES + 1)
                if len(raw) > MAX_MANIFEST_BYTES:
                    raise ExampleUnavailable()
                document = json.loads(raw)
            except (OSError, ValueError, UnicodeError):
                raise ExampleUnavailable() from None
        self._read(document)

    def _media_path(self, relative):
        if not isinstance(relative, str) or len(relative) > 500 or '\\' in relative or '\x00' in relative:
            raise ExampleUnavailable()
        # Reject navigation, drive-qualified paths, and alternate data streams
        # before resolving. Only these two existing project asset trees qualify.
        parts = PurePosixPath(relative).parts
        allowed = parts[:1] == ('outputs',) or parts[:2] == ('data', 'public')
        if not allowed or any(part in ('.', '..') or ':' in part for part in parts):
            raise ExampleUnavailable()
        lexical = self.root.joinpath(*parts)
        resolved = lexical.resolve()
        if not resolved.is_relative_to(self.root):
            raise ExampleUnavailable()
        # A local alias must not turn an approved output into another project
        # location (or point from outputs into data/private).
        if resolved != lexical:
            raise ExampleUnavailable()
        return resolved

    def _read(self, document):
        if not isinstance(document, dict) or type(document.get('schema_version')) is not int or document.get('schema_version') != 1:
            raise ExampleUnavailable()
        items = document.get('examples')
        if not isinstance(items, list) or len(items) > MAX_EXAMPLES:
            raise ExampleUnavailable()
        ids = set()
        for item in items:
            if not isinstance(item, dict):
                raise ExampleUnavailable()
            example_id = _text(item.get('id'), 64)
            if not EXAMPLE_ID.fullmatch(example_id) or example_id in ids:
                raise ExampleUnavailable()
            ids.add(example_id)
            public = {'id': example_id, 'title': _text(item.get('title'), 120)}
            for field in ('summary', 'people_hint', 'source_label', 'license_note'):
                if field in item:
                    public[field] = _text(item[field])
            if 'source_url' in item:
                source = _text(item['source_url'], 1000)
                if not source.startswith('https://'):
                    raise ExampleUnavailable()
                public['source_url'] = source
            for field in ('tags', 'focus'):
                if field in item:
                    public[field] = _text_list(item[field])
            if 'duration_seconds' in item:
                duration = item['duration_seconds']
                if isinstance(duration, bool) or not isinstance(duration, (float, int)) or not 0 < duration <= 60:
                    raise ExampleUnavailable()
                public['duration_seconds'] = duration
            analysis = item.get('analysis', {})
            if not isinstance(analysis, dict):
                raise ExampleUnavailable()
            public['analysis'] = {}
            if 'overview' in analysis:
                public['analysis']['overview'] = _text(analysis['overview'])
            if 'limitations' in analysis:
                public['analysis']['limitations'] = _text_list(analysis['limitations'])
            watch_for = analysis.get('watch_for', [])
            if not isinstance(watch_for, list) or len(watch_for) > 20:
                raise ExampleUnavailable()
            public['analysis']['watch_for'] = []
            for mark in watch_for:
                if not isinstance(mark, dict):
                    raise ExampleUnavailable()
                at = mark.get('at_seconds')
                if isinstance(at, bool) or not isinstance(at, (int, float)) or not 0 <= at <= 60:
                    raise ExampleUnavailable()
                public['analysis']['watch_for'].append({
                    'at_seconds': at, 'label': _text(mark.get('label'), 120),
                    'detail': _text(mark.get('detail', '')),
                })
            recording = item.get('recording', {})
            if not isinstance(recording, dict):
                raise ExampleUnavailable()
            public['recording'] = {field: _text(recording[field])
                                   for field in ('label', 'notes', 'model_label', 'created_at')
                                   if field in recording}
            bound = [field for field in RECORDING_BINDING_FIELDS if field in recording]
            if (any(field.startswith('expected_') and field not in RECORDING_BINDING_FIELDS for field in recording) or
                    (bound and len(bound) != len(RECORDING_BINDING_FIELDS))):
                raise ExampleUnavailable()
            if bound:
                for field in RECORDING_BINDING_FIELDS:
                    value = _text(recording[field], 160)
                    pattern = r'[0-9a-f]{64}' if field == 'expected_head_sha256' else MODEL_TOKEN
                    if not re.fullmatch(pattern, value):
                        raise ExampleUnavailable()
                    public['recording'][field] = value
            media = item.get('media')
            if not isinstance(media, dict) or not media or any(kind not in (*VIDEO_KINDS, 'poster') for kind in media):
                raise ExampleUnavailable()
            public['media'] = {}
            for kind, media_item in media.items():
                if not isinstance(media_item, dict):
                    raise ExampleUnavailable()
                relative = media_item.get('path')
                resolved = self._media_path(relative)
                extension = resolved.suffix.lower()
                if extension not in MEDIA_TYPES or ((kind == 'poster') != (extension in ('.png', '.jpg', '.jpeg'))):
                    raise ExampleUnavailable()
                self._media[(example_id, kind)] = (relative, MEDIA_TYPES[extension])
                public['media'][kind] = f'/api/app/examples/{example_id}/media/{kind}'
            self._items.append(public)

    def media(self, example_id, kind):
        registered = self._media.get((example_id, kind))
        if registered is None:
            return None
        relative, media_type = registered
        try:
            path = self._media_path(relative)
            if not path.is_file():
                return None
            return path, media_type
        except (OSError, ExampleUnavailable):
            return None

    def public(self):
        items = deepcopy(self._items)
        for item in items:
            item['media'] = {kind: url for kind, url in item['media'].items()
                             if self.media(item['id'], kind) is not None}
            item['available'] = any(kind in item['media'] for kind in VIDEO_KINDS)
            if not item['available']:
                item['message'] = '示例文件暂不可用，请检查本机素材。'
        return {'schema_version': 1, 'max_examples': MAX_EXAMPLES,
                'local_only': True, 'examples': items}
