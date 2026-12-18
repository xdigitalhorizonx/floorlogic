"""Shared helpers for the audio pipeline: WAV I/O, ffmpeg/ffprobe, BS.1770 loudness, timeline."""
import hashlib
import json
import math
import os
import re
import struct
import subprocess
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import lfilter, resample_poly

import config


class AudioError(Exception):
    """A clear, user-facing failure (the CLIs print it and exit non-zero)."""


# ---------------------------------------------------------------- files

def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def read_json(path):
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


def write_json(path, data):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write('\n')


def rel_to_video(path):
    """'out/x.wav' style path when inside tools/video, else the absolute path (forward slashes)."""
    p = os.path.abspath(path)
    try:
        r = os.path.relpath(p, config.VIDEO_DIR)
    except ValueError:  # other drive
        r = None
    if r is None or r.startswith('..'):
        return p.replace('\\', '/')
    return r.replace('\\', '/')


def read_wav(path):
    """(sr, float64 array of shape (n, channels)) in [-1, 1)."""
    sr, x = wavfile.read(path)
    if x.ndim == 1:
        x = x[:, None]
    if x.dtype == np.int16:
        y = x.astype(np.float64) / 32768.0
    elif x.dtype == np.int32:  # scipy returns 24-bit PCM left-justified in int32
        y = x.astype(np.float64) / 2147483648.0
    elif x.dtype == np.uint8:
        y = (x.astype(np.float64) - 128.0) / 128.0
    else:
        y = x.astype(np.float64)
    return sr, y


def write_wav_f32(path, sr, x):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    wavfile.write(path, sr, np.ascontiguousarray(x, dtype=np.float32))


def write_wav_s24(path, sr, x):
    """24-bit PCM WAV (WAVE_FORMAT_EXTENSIBLE). Values are rounded; anything past full scale is an
    error (the caller must leave headroom) - nothing is silently clipped."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[:, None]
    ch = x.shape[1]
    q = np.round(x * 8388608.0)
    over = int(np.count_nonzero((q > 8388607) | (q < -8388608)))
    if over:
        raise AudioError(f'{path}: {over} samples past 24-bit full scale - refusing to clip')
    q = q.astype(np.int32).reshape(-1)
    b = q.astype('<i4').view(np.uint8).reshape(-1, 4)[:, :3].reshape(-1).tobytes()
    block = ch * 3
    mask = 0x3 if ch == 2 else (0x4 if ch == 1 else 0)
    guid_pcm = bytes.fromhex('0100000000001000800000aa00389b71')
    fmt = struct.pack('<HHIIHHHHI', 0xFFFE, ch, sr, sr * block, block, 24, 22, 24, mask) + guid_pcm
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', 4 + (8 + len(fmt)) + (8 + len(b)) + (len(b) & 1)) + b'WAVE')
        f.write(b'fmt ' + struct.pack('<I', len(fmt)) + fmt)
        f.write(b'data' + struct.pack('<I', len(b)) + b)
        if len(b) & 1:
            f.write(b'\0')


# ---------------------------------------------------------------- ffmpeg

def run(cmd, what):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
    if r.returncode != 0:
        tail = '\n'.join(r.stderr.strip().splitlines()[-12:])
        raise AudioError(f'{what} failed (exit {r.returncode}):\n{tail}')
    return r


def ffprobe_json(path):
    r = run([config.FFPROBE, '-v', 'error', '-show_streams', '-show_format', '-of', 'json', path],
            f'ffprobe {path}')
    return json.loads(r.stdout)


def resample_to_48k(src, dst):
    """Any WAV -> 48 kHz float32 WAV with soxr (time-aligned, no delay)."""
    run([config.FFMPEG, '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', src,
         '-af', f'aresample={config.SR}:resampler=soxr:precision=28', '-c:a', 'pcm_f32le', dst],
        'soxr resample')


def decode_audio(src, dst):
    """First audio stream of any file -> float32 WAV at its own rate (no resampling)."""
    run([config.FFMPEG, '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', src,
         '-map', '0:a:0', '-c:a', 'pcm_f32le', dst], f'decode audio of {src}')


_R128 = {
    'I': re.compile(r'Integrated loudness:\s*I:\s*(-?[\d.]+|-inf)\s*LUFS', re.S),
    'LRA': re.compile(r'Loudness range:\s*LRA:\s*(-?[\d.]+)\s*LU', re.S),
    'TP': re.compile(r'True peak:\s*Peak:\s*(-?[\d.]+|-inf)\s*dBFS', re.S),
    'SP': re.compile(r'Sample peak:\s*Peak:\s*(-?[\d.]+|-inf)\s*dBFS', re.S),
}


def ffmpeg_r128(path):
    """ffmpeg ebur128 summary of the first audio stream: I (LUFS), LRA (LU), TP (dBTP), SP (dBFS)."""
    r = run([config.FFMPEG, '-hide_banner', '-nostdin', '-nostats', '-i', path, '-map', '0:a:0',
             '-af', 'ebur128=peak=true+sample:framelog=quiet', '-f', 'null', '-'], f'ebur128 {path}')
    text = r.stderr[r.stderr.rfind('Summary:'):]
    out = {}
    for k, rx in _R128.items():
        m = rx.search(text)
        if not m:
            raise AudioError(f'could not read {k} from the ebur128 summary of {path}')
        out[k] = -math.inf if m.group(1) == '-inf' else float(m.group(1))
    return out


# ---------------------------------------------------------------- BS.1770-4 (numpy, 48 kHz)

_KW = (  # K-weighting at 48 kHz: shelving pre-filter, then RLB high-pass (ITU-R BS.1770-4)
    ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585]),
    ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621]),
)


def k_weight(x, sr):
    if sr != 48000:
        raise AudioError('BS.1770 helper expects 48 kHz')
    y = np.asarray(x, dtype=np.float64)
    for b, a in _KW:
        y = lfilter(b, a, y, axis=0)
    return y


def block_powers(x, sr, block_s=0.4, step_s=0.1):
    """Sum over channels of the K-weighted mean square of each 400 ms block (75 % overlap)."""
    y = k_weight(x, sr) ** 2
    s = y.sum(axis=1) if y.ndim == 2 else y
    c = np.concatenate([[0.0], np.cumsum(s)])
    bl, st = int(round(block_s * sr)), int(round(step_s * sr))
    starts = np.arange(0, len(s) - bl + 1, st)
    return (c[starts + bl] - c[starts]) / bl, starts / sr


def integrated_lufs(x, sr):
    z, _ = block_powers(x, sr)
    with np.errstate(divide='ignore'):
        l = -0.691 + 10 * np.log10(z)
    z1 = z[l > -70]
    if len(z1) == 0:
        return -math.inf
    rel = -0.691 + 10 * np.log10(z1.mean()) - 10
    z2 = z[(l > -70) & (l > rel)]
    return -0.691 + 10 * np.log10(z2.mean())


def short_term_lufs(x, sr, centers, window_s=3.0):
    """Loudness (LUFS) of K-weighted windows centred on the given times (clipped to the file)."""
    y = k_weight(x, sr) ** 2
    s = y.sum(axis=1) if y.ndim == 2 else y
    c = np.concatenate([[0.0], np.cumsum(s)])
    half = int(round(window_s * sr / 2))
    out = []
    for t in centers:
        a = max(0, int(round(t * sr)) - half)
        b = min(len(s), int(round(t * sr)) + half)
        p = (c[b] - c[a]) / max(1, b - a)
        out.append(-0.691 + 10 * math.log10(p) if p > 0 else -math.inf)
    return np.array(out)


def true_peak_dbtp(x):
    """Max |x| after 4x polyphase oversampling, in dBTP (per BS.1770-4 annex 2)."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[:, None]
    peak = 0.0
    for ch in range(x.shape[1]):
        up = resample_poly(x[:, ch], 4, 1, window=('kaiser', 10.0))
        peak = max(peak, float(np.max(np.abs(up))))
    return 20 * math.log10(peak) if peak > 0 else -math.inf


def db(v):
    return 20 * math.log10(v) if v > 0 else -math.inf


# ---------------------------------------------------------------- timeline contract

def load_timeline(path):
    """Validate out/timeline.json (the video side's contract) and snap event times to frames."""
    if not os.path.isfile(path):
        raise AudioError(f'timeline not found: {path}')
    tl = read_json(path)
    for key in ('fps', 'contentEnd', 'minCard', 'maxCard', 'events'):
        if key not in tl:
            raise AudioError(f'{path}: missing "{key}"')
    fps = tl['fps']
    if not isinstance(fps, (int, float)) or fps <= 0 or abs(fps - round(fps)) > 1e-9:
        raise AudioError(f'{path}: fps must be a positive integer (got {fps!r})')
    fps = int(round(fps))
    if config.SR % fps:
        raise AudioError(f'{path}: {config.SR} Hz is not a whole number of samples per frame at {fps} fps')
    c_end, mn, mx = float(tl['contentEnd']), float(tl['minCard']), float(tl['maxCard'])
    if not (c_end > 0 and 0 <= mn <= mx):
        raise AudioError(f'{path}: need contentEnd > 0 and 0 <= minCard <= maxCard')
    events = []
    for i, e in enumerate(tl['events']):
        for key in ('t', 'kind'):
            if key not in e:
                raise AudioError(f'{path}: event #{i} has no "{key}"')
        t = float(e['t'])
        f = round(t * fps)
        if abs(t * fps - f) > 0.01:
            raise AudioError(f'{path}: event #{i} t={t} is not on a frame (1/{fps} s)')
        events.append({'index': i, 'kind': str(e['kind']), 'label': e.get('label', ''),
                       'action': e.get('action'), 't': t, 'frame': int(f), 'tExact': f / fps})
    return {'path': path, 'fps': fps, 'contentEnd': c_end, 'minCard': mn, 'maxCard': mx,
            'events': events, 'raw': tl}


def fail(msg, code=2):
    print(f'ERROR: {msg}', file=sys.stderr)
    sys.exit(code)
