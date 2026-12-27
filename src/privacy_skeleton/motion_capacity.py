"""CPU allocation and bounded admission for the motion analysis path."""
from collections import deque
import os
from pathlib import Path
import sys
import threading
import time


def limit_local_cpu_pair():
    """Limit this Windows child process only, within its inherited CPU mask."""
    import ctypes
    kernel = ctypes.windll.kernel32
    handle = ctypes.c_void_p(-1)
    process, system = ctypes.c_size_t(), ctypes.c_size_t()
    if not kernel.GetProcessAffinityMask(handle, ctypes.byref(process), ctypes.byref(system)):
        raise ctypes.WinError()
    bits = [1 << i for i in range(process.value.bit_length()) if process.value & (1 << i)]
    # Prefer alternating logical processors on this laptop (SMT siblings).
    mask = bits[0] | bits[min(2, len(bits) - 1)]
    if not kernel.SetProcessAffinityMask(handle, ctypes.c_size_t(mask)):
        raise ctypes.WinError()


def cpu_budget():
    """Respect the current process mask, container quota and optional lower cap."""
    counts = [os.cpu_count() or 1]
    try:
        if sys.platform == 'win32':
            import ctypes
            process, system = ctypes.c_size_t(), ctypes.c_size_t()
            if ctypes.windll.kernel32.GetProcessAffinityMask(
                    ctypes.c_void_p(-1), ctypes.byref(process), ctypes.byref(system)):
                counts.append(process.value.bit_count())
        elif hasattr(os, 'sched_getaffinity'):
            counts.append(len(os.sched_getaffinity(0)))
    except (OSError, AttributeError):
        pass
    if sys.platform.startswith('linux'):
        try:
            quota, period = Path('/sys/fs/cgroup/cpu.max').read_text().split()
            if quota != 'max':
                counts.append(int(quota) // int(period))
        except (ValueError, OSError, ZeroDivisionError):
            pass
    setting = os.environ.get('MOTION_CPU_LIMIT', '')
    if setting.isdecimal() and len(setting) <= 4 and int(setting) > 0:
        counts.append(int(setting))
    return max(1, min(counts))


class MotionTurns:
    """Wait for at most one operation per account, with no image or pose storage."""
    def __init__(self):
        self.changed = threading.Condition()
        self.waiting = deque()

    def acquire(self, gate, owner, timeout=15.0):
        if owner is None:
            return gate.acquire(blocking=False)
        deadline = time.monotonic() + timeout
        with self.changed:
            if len(self.waiting) >= 8 or owner in self.waiting:
                return False
            self.waiting.append(owner)
        try:
            with self.changed:
                while self.waiting[0] != owner:
                    slack = deadline - time.monotonic()
                    if slack <= 0:
                        return False
                    self.changed.wait(slack)
            # Don't hold either the admission or session lock while the model runs.
            return gate.acquire(timeout=max(0.,deadline-time.monotonic()))
        finally:
            with self.changed:
                self.waiting.remove(owner)
                self.changed.notify_all()


# Offline, machine-specific derivatives. Always verify the original weights first.
_GRAPHS = {
    'detector': ('332e09ea9696e3401049b6c5314851db020b6430f85da159e65f37034ab3aee8',
                 'fd007644f0885f4110db6923a81907edd6aa3173123e82c2c960469b78efe7ba'),
    'rtmw': ('bd033156e5104c4f5d2edfe0453e02661e30a2f3da453ec93c8764d561b83054',
             '16ec4d32e8c3cbe2cb16c976245e740393e0d17c61f59727a67fbf9f2d21c41d'),
}


# Derived strictly from the registered detector above. The invariant suffix
# is generated from constant 114 padding, never from a user's camera pixels.
_PADDING = {
    'band3': '4adc644c9d6516455b195e9a174a13983f59f224a29b96bfcb91a96b9d3d6c97',
    'band2': '126444cf6a555c09c59b5c4e63420a85cd3f52d9caf5ce15d4858f34b5c49ac0',
}


def cpu_graph(name, manifest):
    import hashlib
    import numpy as np
    import onnxruntime as ort
    from .paths import ROOT
    if sys.platform != 'win32' or ort.__version__ != '1.20.1':
        return None
    # NCHWc packing is ISA-specific. Never load this pack on a different backend.
    features = getattr(getattr(getattr(np, '_core', None), '_multiarray_umath', None), '__cpu_features__', {})
    if not features.get('AVX512_SKX'):
        return None
    source_name = 'detector' if name in _PADDING else name
    source, digest = _GRAPHS[source_name]
    digest = _PADDING.get(name, digest)
    if not any(r['file'] == source_name+'.onnx' and r['sha256'] == source for r in manifest['files']):
        return None
    path = ROOT/'.cache/motion-cpu-graphs'/(name+'-'+digest+'.onnx')
    try:
        if path.resolve() != path:
            return None
        with path.open('rb') as stream:
            return path if hashlib.file_digest(stream,'sha256').hexdigest() == digest else None
    except OSError:
        return None
