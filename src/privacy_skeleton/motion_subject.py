"""Opt-in motion subject association and current-frame leg qualification.

No source pixels, identity features, pose history or coordinate completion.
Engineering thresholds are not a visibility or anatomical certification.
"""
from collections import deque
from copy import deepcopy
import math
import statistics
import numpy as np
from .tracking_math import overlap

VERSION = 'motion-foreground-torso-legs-v2'
PARAMETERS = {'minimum_box_area_ratio': .08, 'maximum_center_x_offset': .28,
              'minimum_torso_pixels': 12., 'initial_area_dominance': 3.,
              'edge_margin': .01, 'central_offset': .15, 'edge_area_dominance': 1.25,
              'edge_overlap_max': .08, 'edge_bottom_gap_min': .15,
              'acquisition_seconds': .3, 'acquisition_samples': 6,
              'maximum_gap_seconds': .2, 'maximum_center_step_box_ratio': .35,
              'minimum_box_overlap': .35, 'ambiguous_overlap': .3,
              'leg_to_torso_limit': 1.8, 'narrow_shoulders_torso_ratio': .5}

def torso_length(row, width, height):
    xy=np.asarray(row.get('kpts_xy', []),float)
    flags=np.asarray(row.get('joint_eligibility',[]),bool)
    if xy.shape!=(17,2) or flags.shape!=(17,):return None
    if not all(flags[i] for i in (5,6,11,12)):return None
    points=xy[[5,6,11,12]]*[width,height]
    if not np.isfinite(points).all():return None
    lengths=[float(np.linalg.norm(points[0]-points[2])),float(np.linalg.norm(points[1]-points[3]))]
    if min(lengths)<PARAMETERS['minimum_torso_pixels'] or max(lengths)>2*min(lengths):return None
    return statistics.mean(lengths)

def box_value(row):
    box=np.asarray(row.get('box',[]),float)
    if box.shape!=(4,) or not np.isfinite(box).all() or (box[2:]<=box[:2]).any():return None
    return box


def _majority_covered(box, other):
    """A large rival can contain the selected box despite low intersection-over-union."""
    extent = np.maximum(0, np.minimum(box[2:], other[2:]) - np.maximum(box[:2], other[:2]))
    return 2 * np.prod(extent) >= np.prod(box[2:] - box[:2])


def _separate_edge_rival(box, other, width, height):
    """A cropped person outside the acquisition zone may still be a large box."""
    p = PARAMETERS
    offset = abs((other[0] + other[2]) / (2 * width) - .5)
    at_edge = min(other[0], width - other[2]) <= width * p['edge_margin']
    return (at_edge and offset > p['maximum_center_x_offset']
            and abs((box[0] + box[2]) / (2 * width) - .5) <= p['central_offset']
            and box[3] - other[3] >= p['edge_bottom_gap_min'] * height
            and np.prod(box[2:] - box[:2]) >= p['edge_area_dominance'] * np.prod(other[2:] - other[:2])
            and overlap(box, other) <= p['edge_overlap_max'])


def _selection_candidates(rows, width, height, roi):
    frame_size = np.tile([width, height], 2)
    region = np.asarray(roi) * frame_size
    candidates = []
    for row in rows:
        box = box_value(row)
        if box is None:
            continue
        visible = np.clip(box, 0, frame_size)
        center = (visible[:2] + visible[2:]) / 2
        if ((center >= region[:2]).all() and (center <= region[2:]).all()
                and overlap(region, visible) >= .25):
            candidates.append(row)
    return candidates


def partial_support_length(row, width, height):
    """Current qualified local points can associate a partial view.

    This only admits a candidate to tracking, and never grants joint validity
    or synthesizes a missing torso. Full-view callers retain torso_length.
    """
    xy = np.asarray(row.get('kpts_xy', []), float)
    good = np.asarray(row.get('joint_eligibility', []), bool).copy()
    if xy.shape != (17, 2) or good.shape != (17,):
        return None
    xy = xy * [width, height]
    good &= np.isfinite(xy).all(axis=1) & (xy > 0).all(axis=1) & (xy < [width, height]).all(axis=1)
    pairs = [(5, 6), (5, 7), (7, 9), (6, 8), (8, 10), (11, 13), (13, 15), (12, 14), (14, 16)]
    if good[:5].sum() >= 3:
        pairs += [(a, b) for a in range(5) for b in range(a + 1, 5)]
    lengths = [float(np.linalg.norm(xy[a] - xy[b])) for a, b in pairs if good[a] and good[b]]
    span = max(lengths, default=0.)
    return span if span >= PARAMETERS['minimum_torso_pixels'] else None

class MotionSubjectLock:
    """Lock one session track after a uniquely dominant, central stable entry.

    Once lost or ambiguous, never substitute a different track automatically.
    Stored boxes only validate association; they never generate an output pose.
    """
    def __init__(self, *, maximum_gap_seconds=None, entry_requires_foreground=True, recovery_samples=0, observation_scope='full',
                 allow_edge_rivals=False):
        if observation_scope not in ('full', 'partial'):
            raise ValueError('invalid_observation_scope')
        self.observation_scope = observation_scope
        self.allow_edge_rivals = allow_edge_rivals
        if type(recovery_samples) is not int or recovery_samples not in (0, 2, 3, 4, 5, 6, 7, 8):
            raise ValueError('invalid_subject_recovery_samples')
        self.recovery_samples = recovery_samples
        self.recovery = None
        if not isinstance(entry_requires_foreground, bool):
            raise ValueError('invalid_subject_entry_mode')
        self.entry_requires_foreground = entry_requires_foreground
        self.parameters = dict(PARAMETERS)
        if maximum_gap_seconds is not None:
            if isinstance(maximum_gap_seconds, bool) or not isinstance(maximum_gap_seconds, (int, float)) or not 0 < maximum_gap_seconds <= 1.:
                raise ValueError('invalid_subject_gap_seconds')
            self.parameters['maximum_gap_seconds'] = float(maximum_gap_seconds)
        self.owner=None;self.pending=None;self.count=0;self.start=None
        self.last_box=None;self.last_time=None;self.last_seen=None
        self.selected_by_box=False;self.identity_uncertain=False
        self.owner_missing_last_sample = False
        self.guard_forward_reentry = True
        self.previous_rivals = {}
        self.last_trusted_rivals = {}
        self.contested_boxes = {}
        self.missing_samples = 0
        self.rival_during_gap = False
        self.last_match_overlap = 1.

    def anchor(self, rows, frame_width, frame_height, seconds, roi):
        candidates = _selection_candidates(rows, frame_width, frame_height, roi)
        if len(candidates) != 1:
            raise ValueError('motion_subject_ambiguous' if candidates else 'motion_subject_not_found')
        row = candidates[0]
        self.owner = row['track_id']
        self.last_box = box_value(row)
        self.last_seen = seconds
        self.selected_by_box = True
        self.owner_missing_last_sample = False
        self.previous_rivals = {r['track_id']:box_value(r) for r in rows if r is not row
                                and r.get('observed') is True and box_value(r) is not None}
        self.last_trusted_rivals = self.previous_rivals
        return self.status('locked')

    def status(self, reason):
        return dict(version=VERSION, track_id=self.owner, status=reason, quality_verified=False)

    def _selected_observation(self, eligible, seconds):
        """Compare the selected track with its last trusted position in either scan direction."""
        owner = next((r for r in eligible if r['track_id'] == self.owner), None)
        rivals = {r['track_id']:box_value(r) for r in eligible if r['track_id'] != self.owner}
        previous = self.previous_rivals
        self.previous_rivals = rivals
        missed = self.owner_missing_last_sample
        self.owner_missing_last_sample = owner is None
        if owner is None:
            self.missing_samples += 1
            nearby = list(self.last_trusted_rivals.values()) + list(rivals.values())
            self.rival_during_gap |= any(overlap(self.last_box,b) >= self.parameters['ambiguous_overlap']
                                         or _majority_covered(self.last_box,b) for b in nearby)
            self.contested_boxes.update({identity:other for identity,other in rivals.items()
                                         if overlap(self.last_box,other) >= .70})
            return [], self.status('foreground_missing')
        elapsed = seconds - self.last_seen
        extended = elapsed > self.parameters['maximum_gap_seconds']
        if not 0 < elapsed <= .5 or (extended and self.missing_samples > 2):
            return [], self.status('foreground_gap')
        box = box_value(owner)
        prior = self.last_box
        fit = overlap(prior, box)
        size = np.linalg.norm(prior[2:] - prior[:2])
        center_step = np.linalg.norm(box[:2]+box[2:] - prior[:2]-prior[2:])/2
        if fit < self.parameters['minimum_box_overlap'] or center_step > self.parameters['maximum_center_step_box_ratio'] * size:
            return [], self.status('foreground_discontinuity')
        contact = {identity:other for identity,other in rivals.items()
                   if overlap(box,other) >= self.parameters['ambiguous_overlap']}
        if missed and self.guard_forward_reentry and any(_majority_covered(box,other) for other in rivals.values()):
            self.identity_uncertain = True
            return [], self.status('ambiguous_foreground')
        if contact or self.contested_boxes or self.rival_during_gap or extended:
            # The old owner must match its current observation better in both
            # directions than any alternative. The detector's ID alone cannot
            # resolve an overlap or resume a dropped observation.
            others = list(previous.values()) + list(self.last_trusted_rivals.values()) + list(self.contested_boxes.values())
            alternative = max([0.] + [overlap(prior,b) for b in rivals.values()]
                              + [overlap(b,box) for b in others])
            if fit < .70 or fit - alternative < .15 or (contact and self.last_match_overlap < .70):
                self.contested_boxes.update(contact)
                return [], self.status('ambiguous_foreground' if self.contested_boxes else 'foreground_gap')
        self.last_box = box.copy()
        self.last_seen = seconds
        self.last_match_overlap = fit
        self.missing_samples = 0
        self.rival_during_gap = False
        self.contested_boxes.clear()
        self.last_trusted_rivals = rivals
        return [owner], self.status('locked')

    def select(self, rows, width, height, seconds):
        if self.identity_uncertain:
            return [], self.status('ambiguous_foreground')
        p=self.parameters
        support_length = partial_support_length if self.observation_scope == 'partial' else torso_length
        eligible=[r for r in rows if r.get('observed') is True and type(r.get('track_id')) is int and r['track_id']>0 and box_value(r) is not None]
        if self.selected_by_box and not self.recovery_samples:
            return self._selected_observation(eligible, seconds)
        reason='acquiring_foreground';chosen=None
        if self.owner is None:
            candidates=[]
            for r in eligible:
                box=box_value(r);area=float(np.prod(box[2:]-box[:2]))
                requires_position = self.entry_requires_foreground or len(eligible) != 1
                if ((requires_position and (area/(width*height)<p['minimum_box_area_ratio'] or
                    abs((box[0]+box[2])/2/width-.5)>p['maximum_center_x_offset'])) or
                    support_length(r,width,height) is None):continue
                rivals = [box_value(x) for x in eligible if x is not r]
                if any(area < p['initial_area_dominance'] * np.prod(other[2:] - other[:2])
                       and not (self.allow_edge_rivals and _separate_edge_rival(box, other, width, height))
                       for other in rivals):
                    continue
                candidates.append(r)
            if len(candidates)==1:
                r=candidates[0];box=box_value(r)
                continuous=(self.pending==r['track_id'] and self.last_time is not None and 0<seconds-self.last_time<=p['maximum_gap_seconds'] and
                            self.last_box is not None and overlap(self.last_box,box)>=p['minimum_box_overlap'])
                if not continuous:self.pending=r['track_id'];self.count=0;self.start=seconds
                self.count+=1;self.last_box=box.copy();self.last_time=seconds
                if self.count>=p['acquisition_samples'] and seconds-self.start>=p['acquisition_seconds']:
                    self.owner=r['track_id'];self.last_seen=seconds;chosen=r;reason=None
            else:
                self.pending=None;self.count=0;self.start=None
                reason='ambiguous_foreground' if eligible else 'no_person'
        else:
            matches=[r for r in eligible if r['track_id']==self.owner]
            reason='foreground_missing'
            if len(matches)==1:
                r=matches[0];box=box_value(r)
                if self.last_seen is None or not 0<seconds-self.last_seen<=p['maximum_gap_seconds']:
                    reason='foreground_gap'
                else:
                    center=(box[:2]+box[2:])/2;old_center=(self.last_box[:2]+self.last_box[2:])/2
                    scale=float(np.linalg.norm(self.last_box[2:]-self.last_box[:2]))
                    coherent=(overlap(self.last_box,box)>=p['minimum_box_overlap'] and
                              np.linalg.norm(center-old_center)<=p['maximum_center_step_box_ratio']*scale)
                    rivals = [box_value(x) for x in eligible if x is not r]
                    ambiguous=any(overlap(box,other)>=p['ambiguous_overlap'] for other in rivals)
                    if (self.selected_by_box and self.guard_forward_reentry and self.owner_missing_last_sample
                            and coherent and not ambiguous):
                        # The track had no current detection in the previous sample.
                        # A returning ID contained in a rival is insufficient to resume ownership.
                        ambiguous = any(_majority_covered(box, other) for other in rivals)
                    if self.selected_by_box and ambiguous:
                        self.identity_uncertain=True
                    if not coherent:reason='foreground_discontinuity'
                    elif ambiguous:reason='ambiguous_foreground'
                    else:chosen=r;reason=None;self.last_box=box.copy();self.last_seen=seconds
            # Losing evidence never clears owner to silently select a passerby.
        if chosen is None and self.owner is not None and self.recovery_samples and reason == 'foreground_gap':
            current = [r for r in eligible if r['track_id'] == self.owner and support_length(r,width,height) is not None]
            if len(current) == 1:
                r = current[0]; box = box_value(r)
                ambiguous = any(x is not r and overlap(box,box_value(x)) >= p['ambiguous_overlap'] for x in eligible)
                prior = self.recovery
                continuous = prior is not None and 0 < seconds-prior['time'] <= p['maximum_gap_seconds'] and overlap(box,prior['box']) >= p['minimum_box_overlap']
                self.recovery = None if ambiguous else {'time':seconds,'box':box.copy(),'count':prior['count']+1 if continuous else 1}
                if self.recovery is not None and self.recovery['count'] >= self.recovery_samples:
                    chosen = r; reason = None; self.last_seen = seconds; self.last_box = box.copy(); self.recovery = None
            else:
                self.recovery = None
        elif reason != 'foreground_gap' or chosen is not None:
            self.recovery = None
        self.owner_missing_last_sample = reason == 'foreground_missing'
        return ([chosen] if chosen is not None else []),self.status(reason or 'locked')


class MotionSubjectScan:
    """Retain only tracked detection boxes through the selected source frame."""

    def __init__(self, selection, lock, maximum_frames):
        self.selection = selection
        self.lock = lock
        self.maximum_frames = maximum_frames
        self.prefix = deque()
        self.ready = False
        self.anchor_failed = False

    def has_unique_candidate(self, rows, width, height):
        return len(_selection_candidates(rows, width, height, self.selection['box'])) == 1

    def validate(self, frame_id, seconds):
        if (self.ready or frame_id != len(self.prefix) or frame_id >= self.maximum_frames
                or seconds > self.selection['seconds'] + 1e-6
                or (self.prefix and seconds <= self.prefix[-1][1])):
            raise ValueError('invalid_motion_subject_scan')

    def add(self, frame_id, seconds, width, height, rows, detected):
        self.prefix.append((frame_id, seconds, width, height, rows, detected))
        if abs(seconds - self.selection['seconds']) > 1e-6:
            return False
        try:
            anchor = self.lock.anchor(rows, width, height, seconds, self.selection['box'])
        except ValueError:
            self.anchor_failed = True
            raise
        reverse = deepcopy(self.lock)
        # This pass starts at a later user-confirmed identity and walks back
        # through the prefix. The covered-return guard applies after selection.
        reverse.guard_forward_reentry = False
        reverse.last_seen = 0.
        # Evaluate backwards from the explicit selection. Leave uncertain
        # frames unassigned independently of the forward direction.
        anchor_entry = self.prefix.pop()
        selected = deque([(*anchor_entry, anchor)])
        for entry in reversed(self.prefix):
            _, status = reverse.select(entry[4], entry[2], entry[3], seconds - entry[1])
            selected.appendleft((*entry, status))
        self.prefix = selected
        self.ready = True
        return True

    def take(self, frame_id, seconds, width, height):
        if not self.ready:
            raise ValueError('invalid_motion_subject_scan')
        if not self.prefix:
            return None
        entry = self.prefix[0]
        if (entry[0] != frame_id or abs(entry[1] - seconds) > 1e-6
                or entry[2:4] != (width, height)):
            raise ValueError('invalid_motion_subject_scan')
        return self.prefix.popleft()[4:]

def restore_motion_legs(raw_rows, guarded_rows, width, height, owner):
    """Recover only current raw-qualified knees/ankles rejected by shoulder scale.

    Heads, arms, hands, feet and nonselected rows remain exactly the legacy
    result. No threshold reduction, coordinate change or missing joint fill.
    """
    result=deepcopy(guarded_rows);restored=0
    for raw,row in zip(raw_rows,result):
        if owner is None or raw.get('observed') is not True or raw.get('track_id')!=owner or row.get('track_id')!=owner:continue
        torso=torso_length(raw,width,height)
        if torso is None:continue
        xy=np.asarray(raw['kpts_xy'],float)*[width,height]
        scores=np.asarray(raw['kpts_score'],float);box=box_value(raw)
        if box is None or scores.shape!=(17,):continue
        shoulder=float(np.linalg.norm(xy[5]-xy[6]))
        if not 8<=shoulder<PARAMETERS['narrow_shoulders_torso_ratio']*torso:continue
        size=box[2:]-box[:2]
        base=(np.asarray(raw['joint_eligibility'],bool)&np.isfinite(xy).all(axis=1)&np.isfinite(scores)&(scores>=.5)&
              (xy>0).all(axis=1)&(xy<[width,height]).all(axis=1)&
              (xy>=box[:2]-.25*size).all(axis=1)&(xy<=box[2:]+.25*size).all(axis=1))
        flags=row['joint_eligibility']
        for hip,knee,ankle in ((11,13,15),(12,14,16)):
            # Full chain requires all three current qualified points, not a
            # guessed leg inferred from a lone reliable joint.
            if not all(base[i] for i in (hip,knee,ankle)) or not flags[hip]:continue
            if max(np.linalg.norm(xy[hip]-xy[knee]),np.linalg.norm(xy[knee]-xy[ankle]))>PARAMETERS['leg_to_torso_limit']*torso:continue
            for i in (knee,ankle):
                if not flags[i]:flags[i]=True;restored+=1
    return result,restored
