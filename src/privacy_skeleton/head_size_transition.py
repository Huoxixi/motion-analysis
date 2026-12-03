"""Causal, size-only head artwork transition; never a model observation.

Only one current subject's previous displayed radius and source timestamp are
retained. Missing current geometry clears the state and emits no head.
"""
from copy import deepcopy
import math

VERSION = 'motion-head-radius-causal-transition-v1'
PARAMETERS = {'time_constant_seconds': .12,
              'maximum_log_radius_per_second': 2.,
              'maximum_gap_seconds': .2}


class HeadSizeTransition:
    def __init__(self):
        self._last = None
        self.audit = {'version': VERSION, 'status': 'not_observed'}

    def clear(self, reason='missing_current_head'):
        self._last = None
        self.audit = {'version': VERSION, 'status': reason,
                      'raw_radius_pixels': None, 'display_radius_pixels': None,
                      'lookahead_frames': 0, 'retained_scalar_states': 0}

    def update(self, geometry, owner, seconds, width, height):
        if geometry is None or type(owner) is not int or owner <= 0:
            self.clear()
            return None
        radius = geometry.get('display_radius_pixels')
        if (type(seconds) not in (int, float) or not math.isfinite(seconds) or seconds < 0 or
                type(width) is not int or type(height) is not int or min(width, height) <= 0 or
                type(radius) not in (int, float) or not math.isfinite(radius) or radius <= 0):
            self.clear('invalid_current_head_metadata')
            return None
        shape = (width, height)
        log_radius = math.log(radius)
        shown, reason = log_radius, 'initialized_current_head'
        previous = self._last
        if previous is not None:
            old_owner, old_shape, old_time, old_radius = previous
            dt = seconds-old_time
            if owner != old_owner:
                reason = 'reset_subject_changed'
            elif shape != old_shape:
                reason = 'reset_dimensions_changed'
            elif dt <= 0:
                reason = 'reset_nonmonotonic_source_time'
            elif dt > PARAMETERS['maximum_gap_seconds'] + 1e-9:
                reason = 'reset_observation_gap'
            else:
                alpha = -math.expm1(-dt/PARAMETERS['time_constant_seconds'])
                desired_change = alpha*(log_radius-old_radius)
                limit = PARAMETERS['maximum_log_radius_per_second']*dt
                shown = old_radius+max(-limit, min(limit, desired_change))
                reason = 'current_head_size_transition'
        displayed = math.exp(shown)
        # Do not accumulate center, neck, landmarks or outline history. Scale
        # this frame's actual qualified artwork about this frame's center.
        result = deepcopy(geometry)
        if abs(displayed-radius) > 1e-12:
            center = geometry['center']
            factor = displayed/radius
            result['outline'] = [[center[j]+factor*(point[j]-center[j]) for j in (0, 1)]
                                 for point in geometry['outline']]
        else:
            displayed = radius
        result['display_radius_pixels'] = displayed
        self._last = (owner, shape, seconds, math.log(displayed))
        self.audit = {'version': VERSION, 'status': reason,
                      'raw_radius_pixels': radius, 'display_radius_pixels': displayed,
                      'lookahead_frames': 0, 'retained_scalar_states': 1}
        return result
