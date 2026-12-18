"""Verify the soundtrack of the final encodes by analysis only (nothing is ever played).

    python tools/video/audio/verify.py --mp4 FILM.mp4 --webm FILM.webm [--wav tools/video/out/mix.wav]
      reads  tools/video/out/timeline.json, music-fit.json (+ music-fit.wav, the music bed),
             sfx-placed.json (planned click/tap levels), tools/video/audio/sfx/*.wav
      writes tools/video/out/audio-report.md, audio-report.json, audio-spectrogram.png
      exit 0 = every gate passed, 1 = a gate failed, 2 = could not run

Gates for every file given:
  - exactly one audio stream; MP4 = AAC-LC, WebM = Opus, WAV = 24-bit PCM; 48 kHz; stereo;
    average audio bitrate near the target (AAC 160k +/-15 %; Opus 128k -25/+40 %: libopus' default VBR
    spends ~160 kbps on this dense music at -b:a 128k)
  - audio length = the film's length within one frame
  - ffmpeg ebur128: integrated loudness -16 +/- 1 LUFS, true peak <= -1.5 dBTP; zero clipped samples
  - silencedetect (-50 dB, 0.3 s): no silence before contentEnd (the faded tail after it is fine)
  - onsets: the music bed (music-fit.wav, least-squares gain, global lag) is subtracted, the rest is
    high-passed at 600 Hz and matched-filtered with each sound's own waveform within +/-80 ms of its
    action time. Detected = normalised correlation >= 0.5 and level within -6/+3 dB of the plan in
    sfx-placed.json. Every click/tap must be detected, |delta| <= one frame, and no matching sound may
    appear anywhere else.
"""
import argparse
import datetime
import math
import os
import re
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from scipy.signal import butter, correlate, fftconvolve, sosfiltfilt  # noqa: E402

import config  # noqa: E402
from common import (AudioError, decode_audio, ffmpeg_r128, ffprobe_json, load_timeline, read_json,  # noqa: E402
                    read_wav, rel_to_video, run, sha256, write_json)

SPEC = {
    'mp4': {'name': 'MP4', 'codec': 'aac', 'profile': 'LC', 'kbps': 160, 'tol': (0.85, 1.15)},
    'webm': {'name': 'WebM', 'codec': 'opus', 'profile': None, 'kbps': 128, 'tol': (0.75, 1.40)},
    'wav': {'name': 'WAV', 'codec': 'pcm_s24le', 'profile': None, 'kbps': None, 'tol': None},
}
SOUND_KINDS = ('click', 'tap')
HP_HZ = 600.0
WIN_S = 0.080
DETECT_NCC = 0.5
LEVEL_TOL_DB = (-6.0, 3.0)
CANCEL_MAX_DB = -15.0       # the decoded audio must contain our music bed (AAC 160k ~ -31 dB, Opus ~ -25 dB)
SILENCE_DB, SILENCE_MIN_S = -50, 0.3
CLIP_AT = 1.0 - 2.0 ** -15  # a sample this close to full scale counts as clipped
FLOOR_DB = -100.0           # ignore matched-filter windows quieter than this (digital silence)


# ---------------------------------------------------------------- ffmpeg probes

def audio_bytes(path):
    """Sum of the first audio stream's packet sizes (bytes)."""
    r = run([config.FFPROBE, '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=size',
             '-of', 'csv=p=0', path], f'ffprobe packets {path}')
    return sum(int(v) for v in r.stdout.split() if v.strip().isdigit())


def astats(path):
    r = run([config.FFMPEG, '-hide_banner', '-nostdin', '-nostats', '-i', path, '-map', '0:a:0', '-af',
             'astats=measure_perchannel=none:measure_overall=all', '-f', 'null', '-'], f'astats {path}')
    text = r.stderr[r.stderr.rfind('Overall'):]
    out = {}
    for key in ('DC offset', 'Peak level dB', 'RMS level dB', 'RMS peak dB', 'Flat factor', 'Peak count',
                'Noise floor dB', 'Number of samples', 'Number of NaNs', 'Number of Infs'):
        m = re.search(re.escape(key) + r':\s*(-?inf|-?[\d.]+)', text)
        out[key] = None if not m else (-math.inf if m.group(1) == '-inf' else float(m.group(1)))
    return out


def silences(path):
    r = run([config.FFMPEG, '-hide_banner', '-nostdin', '-nostats', '-i', path, '-map', '0:a:0', '-af',
             f'silencedetect=noise={SILENCE_DB}dB:d={SILENCE_MIN_S}', '-f', 'null', '-'], f'silencedetect {path}')
    out, start = [], None
    for line in r.stderr.splitlines():
        m = re.search(r'silence_start:\s*(-?[\d.]+)', line)
        if m:
            start = float(m.group(1))
        m = re.search(r'silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)', line)
        if m:
            out.append({'start': start, 'end': float(m.group(1)), 'seconds': float(m.group(2))})
            start = None
    if start is not None:
        out.append({'start': start, 'end': None, 'seconds': None})
    return out


def spectrogram(path, png):
    run([config.FFMPEG, '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', path, '-filter_complex',
         '[0:a:0]showspectrumpic=s=1800x600:legend=1:mode=combined:color=intensity:scale=log:'
         'fscale=log:start=40:stop=20000:win_func=hann:drange=110[v]', '-map', '[v]', '-frames:v', '1',
         '-update', '1', png],
        f'spectrogram of {path}')


# ---------------------------------------------------------------- onsets

def templates(sos):
    out = {}
    for kind in SOUND_KINDS:
        sr, x = read_wav(config.SFX[kind])
        if sr != config.SR or x.shape[1] != 1:
            raise AudioError(f'{config.SFX[kind]}: expected {config.SR} Hz mono')
        pad = np.zeros(4800)
        out[kind] = sosfiltfilt(sos, np.concatenate([pad, x[:, 0], pad]))[len(pad):len(pad) + len(x)]
    return out


def onsets(mono, bed, tl, plan, tmpl, sos, sr):
    """Bed-cancelled, high-passed matched filter around every click/tap (see the module docstring)."""
    # global lag of the decoded audio vs the bed (first 20 s, +/-0.5 s), then the least-squares bed gain
    n20 = min(len(mono), len(bed), 20 * sr)
    c = correlate(mono[:n20], bed[:n20], mode='full', method='fft')
    rng, mid = int(0.5 * sr), n20 - 1
    lag = int(np.argmax(c[mid - rng: mid + rng + 1])) - rng
    b = np.zeros(len(mono))
    src = bed[max(0, -lag):]
    m = min(len(src), len(mono) - max(0, lag))
    b[max(0, lag): max(0, lag) + m] = src[:m]
    g = float(np.dot(mono, b) / max(np.dot(b, b), 1e-30))
    longest = max(len(t) for t in tmpl.values())
    # zero tail so a sound cut off by the end of the film can still be matched
    s = np.concatenate([sosfiltfilt(sos, mono - g * b), np.zeros(longest)])
    c2 = np.concatenate([[0.0], np.cumsum(s ** 2)])
    spf = sr // tl['fps']
    evs = [e for e in tl['events'] if e['kind'] in SOUND_KINDS]
    W = int(WIN_S * sr)
    zone = np.zeros(len(s), bool)
    for e in evs:
        n = e['frame'] * spf + lag
        zone[max(0, n - W - longest): max(0, n + W + longest)] = True
    rest = mono - g * b
    rest = rest[~zone[:len(rest)]]
    tot = mono[~zone[:len(mono)]]
    cancel_db = 10 * math.log10(max(np.sum(rest ** 2), 1e-30) / max(np.sum(tot ** 2), 1e-30))
    rows = []
    starts = [e['frame'] * spf for e in evs]
    for i, e in enumerate(evs):
        h = tmpl[e['kind']]
        L, hn = len(h), float(np.dot(h, h))
        n0 = starts[i]
        lo = W if i == 0 else min(W, max(48, (n0 - starts[i - 1]) // 2))
        hi = W if i == len(evs) - 1 else min(W, max(48, (starts[i + 1] - n0) // 2))
        a, z = max(0, n0 - lo), min(len(s) - L, n0 + hi)
        p = plan.get((n0, e['kind']))
        row = {'n': i + 1, 'kind': e['kind'], 'label': e['label'], 'action': e['action'], 't': e['t'],
               'tExact': round(e['tExact'], 6), 'windowMs': [round(-lo / sr * 1000, 1), round(hi / sr * 1000, 1)],
               'plannedLevelDb': None if p is None else p}
        if z <= a:
            rows.append({**row, 'detected': False, 'measured': None, 'deltaMs': None, 'ncc': None,
                         'levelDb': None, 'levelVsPlanDb': None, 'why': 'window outside the audio'})
            continue
        num = np.correlate(s[a:z + L], h, mode='valid')
        en = c2[a + L: z + L + 1] - c2[a: z + 1]
        ncc = num / (math.sqrt(hn) * np.sqrt(np.maximum(en, 1e-30)))
        ncc[en / L < 10 ** (FLOOR_DB / 10)] = 0.0
        k = int(np.argmax(ncc))
        amp = num[k] / hn
        lvl = 20 * math.log10(abs(amp)) if amp != 0 else -math.inf
        vs = None if p is None else lvl - p
        ok_level = vs is not None and LEVEL_TOL_DB[0] <= vs <= LEVEL_TOL_DB[1]
        det = bool(ncc[k] >= DETECT_NCC and amp > 0 and ok_level)
        why = None if det else ('no plan for this event in sfx-placed.json' if p is None else
                                f'correlation {ncc[k]:.2f} < {DETECT_NCC}' if ncc[k] < DETECT_NCC else
                                f'level {vs:+.1f} dB vs plan' if not ok_level else 'inverted polarity')
        meas = (a + k) / sr
        rows.append({**row, 'detected': det, 'measured': round(meas, 5),
                     'deltaMs': round((meas - e['tExact']) * 1000, 2), 'ncc': round(float(ncc[k]), 3),
                     'levelDb': round(lvl, 2), 'levelVsPlanDb': None if vs is None else round(vs, 2), 'why': why})
    # stray sounds: the same test anywhere outside the event windows
    stray = []
    for kind, h in tmpl.items():
        planned = [v for (_, kd), v in plan.items() if kd == kind]
        if not planned:
            continue
        L, hn = len(h), float(np.dot(h, h))
        num = fftconvolve(s, h[::-1], mode='full')[L - 1: len(s)]
        en = c2[L:] - c2[:-L]
        ncc = num / (math.sqrt(hn) * np.sqrt(np.maximum(en, 1e-30)))
        amp_db = 20 * np.log10(np.maximum(np.abs(num / hn), 1e-30))
        hit = (ncc >= DETECT_NCC) & (num > 0) & (amp_db >= min(planned) + LEVEL_TOL_DB[0]) & \
              (en / L >= 10 ** (FLOOR_DB / 10)) & ~zone[:len(ncc)]
        idx = np.flatnonzero(hit)
        if len(idx):  # one entry per cluster (hits closer than 50 ms), at the cluster's best lag
            breaks = np.flatnonzero(np.diff(idx) > int(0.05 * sr)) + 1
            for grp in np.split(idx, breaks):
                j = int(grp[np.argmax(ncc[grp])])
                stray.append({'kind': kind, 't': round(j / sr, 4), 'ncc': round(float(ncc[j]), 3),
                              'levelDb': round(float(amp_db[j]), 2)})
    return {'lagMs': round(lag / sr * 1000, 3), 'bedGainDb': round(20 * math.log10(max(g, 1e-12)), 2),
            'bedCancellationDb': round(cancel_db, 1), 'rows': rows, 'stray': stray}


# ---------------------------------------------------------------- one file

def gate(gates, name, ok, value, want):
    gates.append({'gate': name, 'pass': bool(ok), 'value': value, 'want': want})


def check_file(kind, path, ctx, tmpdir):
    spec = SPEC[kind]
    sr = config.SR
    gates = []
    info = {'file': rel_to_video(path), 'kind': spec['name'], 'bytes': os.path.getsize(path)}
    pj = ffprobe_json(path)
    streams = pj.get('streams', [])
    aud = [s for s in streams if s.get('codec_type') == 'audio']
    vid = [s for s in streams if s.get('codec_type') == 'video']
    gate(gates, 'exactly one audio stream', len(aud) == 1, len(aud), 1)
    if not aud:
        return {**info, 'gates': gates}
    a = aud[0]
    info['audio'] = {key: a.get(key) for key in ('codec_name', 'profile', 'sample_rate', 'channels',
                                                 'channel_layout', 'bit_rate', 'duration', 'sample_fmt')}
    if vid:
        v = vid[0]
        dur = v.get('duration') or (v.get('tags') or {}).get('DURATION')
        info['video'] = {'codec_name': v.get('codec_name'), 'size': f"{v.get('width')}x{v.get('height')}",
                         'r_frame_rate': v.get('r_frame_rate'), 'nb_frames': v.get('nb_frames'), 'duration': dur}
    codec_ok = a.get('codec_name') == spec['codec'] and (spec['profile'] is None or a.get('profile') == spec['profile'])
    gate(gates, 'codec', codec_ok, f"{a.get('codec_name')} {a.get('profile') or ''}".strip(),
         f"{spec['codec']} {spec['profile'] or ''}".strip())
    gate(gates, 'sample rate', str(a.get('sample_rate')) == str(sr), a.get('sample_rate'), sr)
    gate(gates, 'stereo', a.get('channels') == 2, a.get('channels'), 2)
    # decode once, then everything below works on the same samples
    wav = os.path.join(tmpdir, f'{kind}.wav')
    if str(a.get('sample_rate')) == str(sr) and a.get('channels') == 2:
        decode_audio(path, wav)
    else:  # the gates above already failed; convert only so the remaining checks can still run
        run([config.FFMPEG, '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', path, '-map', '0:a:0',
             '-af', f'aresample={sr}:resampler=soxr', '-ac', '2', '-c:a', 'pcm_f32le', wav], f'decode {path}')
        info['analysedAfterConverting'] = f'{a.get("sample_rate")} Hz {a.get("channels")} ch -> {sr} Hz stereo'
    dsr, x = read_wav(wav)
    if dsr != sr or x.ndim != 2 or x.shape[1] != 2:
        raise AudioError(f'{path}: decoded to {dsr} Hz, {x.shape[1]} ch')
    secs = len(x) / sr
    info['decodedSamples'] = len(x)
    if spec['kbps']:
        kbps = audio_bytes(path) * 8 / secs / 1000
        lo, hi = spec['kbps'] * spec['tol'][0], spec['kbps'] * spec['tol'][1]
        gate(gates, 'audio bitrate (kbps, average)', lo <= kbps <= hi, round(kbps, 1), f'{lo:.0f}-{hi:.0f}')
    want_n = ctx['samples']
    gate(gates, 'audio length (s)', abs(len(x) - want_n) <= sr // ctx['fps'], round(secs, 4),
         f"{want_n / sr:.4f} +/- 1 frame")
    r = ffmpeg_r128(path)
    info['ebur128'] = r
    gate(gates, 'integrated loudness (LUFS)', abs(r['I'] - config.LUFS_TARGET) <= config.LUFS_TOL, r['I'],
         f'{config.LUFS_TARGET} +/- {config.LUFS_TOL}')
    gate(gates, 'true peak (dBTP)', r['TP'] <= config.TP_MAX, r['TP'], f'<= {config.TP_MAX}')
    st = astats(path)
    info['astats'] = st
    clipped = int(np.count_nonzero(np.abs(x) >= CLIP_AT))
    info['clippedSamples'] = clipped
    gate(gates, 'clipped samples', clipped == 0 and not st.get('Number of NaNs') and not st.get('Number of Infs'),
         clipped, 0)
    sil = silences(path)
    info['silences'] = sil
    early = [q for q in sil if q['start'] is not None and q['start'] < ctx['contentEnd']]
    gate(gates, f'no silence before contentEnd ({ctx["contentEnd"]} s)', not early,
         ', '.join(f"{q['start']:.2f}-{q['end'] if q['end'] is not None else 'end'}" for q in sil) or 'none',
         f'none starting before {ctx["contentEnd"]} s')
    on = onsets(x.mean(axis=1), ctx['bed'], ctx['tl'], ctx['plan'], ctx['tmpl'], ctx['sos'], sr)
    info['onsets'] = on
    rows = on['rows']
    gate(gates, 'music bed matches music-fit.wav (cancellation dB)', on['bedCancellationDb'] <= CANCEL_MAX_DB,
         on['bedCancellationDb'], f'<= {CANCEL_MAX_DB}')
    det = [q for q in rows if q['detected']]
    gate(gates, 'click/tap sounds detected', len(det) == len(rows), f'{len(det)}/{len(rows)}', f'{len(rows)}/{len(rows)}')
    frame_ms = 1000 / ctx['fps']
    worst = max((abs(q['deltaMs']) for q in det), default=None)
    gate(gates, 'max |delta| (ms)', worst is not None and worst <= frame_ms + 1e-9 or (not rows),
         None if worst is None else round(worst, 2), f'<= {frame_ms:.1f}')
    gate(gates, 'no stray click/tap sounds', not on['stray'], len(on['stray']), 0)
    info['gates'] = gates
    info['pass'] = all(q['pass'] for q in gates)
    return info


# ---------------------------------------------------------------- report

def fmt(v):
    """Markdown-table-safe text for a value."""
    if v is None:
        return '-'
    if isinstance(v, float):
        return f'{v:g}'
    return str(v).replace('|', '\\|')


def write_report(results, ctx, out_md, png_rel):
    ok = all(r['pass'] for r in results)
    L = [f"# Audio report: {'PASS' if ok else 'FAIL'}", '',
         f"- generated {datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')} by tools/video/audio/verify.py "
         '(analysis only, nothing was played)',
         f"- timeline `{ctx['timelineRel']}`: {len(ctx['tl']['events'])} events, contentEnd {ctx['contentEnd']} s, "
         f"{ctx['fps']} fps",
         f"- music `{ctx['fit']['music']}` fitted to {ctx['fit']['duration']} s ({ctx['fit']['frames']} frames); "
         f"bed `{ctx['bedRel']}`",
         f"- spectrogram: `{png_rel}`", '', '## Gates', '']
    names = []
    for r in results:
        for g in r['gates']:
            if g['gate'] not in names:
                names.append(g['gate'])
    L.append('| gate | want | ' + ' | '.join(r['kind'] for r in results) + ' |')
    L.append('|---|---|' + '---|' * len(results))
    for n in names:
        gs = [next((q for q in r['gates'] if q['gate'] == n), None) for r in results]
        wants = {fmt(g['want']) for g in gs if g is not None}
        same = len(wants) == 1
        cells = ['n/a' if g is None else f"{'PASS' if g['pass'] else '**FAIL**'} {fmt(g['value'])}" +
                 ('' if same else f" (want {fmt(g['want'])})") for g in gs]
        L.append(f"| {fmt(n)} | {wants.pop() if same else 'per file'} | " + ' | '.join(cells) + ' |')
    for r in results:
        a = r.get('audio', {})
        L += ['', f"## {r['kind']}: `{r['file']}`", '']
        L.append(f"- audio: {a.get('codec_name')} {a.get('profile') or ''}, {a.get('sample_rate')} Hz, "
                 f"{a.get('channels')} ch, stream bit_rate {a.get('bit_rate')}, {r.get('decodedSamples')} samples")
        if r.get('video'):
            v = r['video']
            L.append(f"- video: {v['codec_name']} {v['size']} @ {v['r_frame_rate']}, frames {v['nb_frames']}, "
                     f"duration {v['duration']}")
        e = r.get('ebur128', {})
        L.append(f"- ebur128: I {fmt(e.get('I'))} LUFS, LRA {fmt(e.get('LRA'))} LU, TP {fmt(e.get('TP'))} dBTP, "
                 f"sample peak {fmt(e.get('SP'))} dBFS")
        s = r.get('astats', {})
        L.append(f"- astats: peak {fmt(s.get('Peak level dB'))} dBFS, RMS {fmt(s.get('RMS level dB'))} dBFS, "
                 f"RMS peak {fmt(s.get('RMS peak dB'))} dBFS, DC offset {fmt(s.get('DC offset'))}, flat factor "
                 f"{fmt(s.get('Flat factor'))}, peak count {fmt(s.get('Peak count'))}; clipped samples "
                 f"{r.get('clippedSamples')}")
        sil = r.get('silences', [])
        L.append('- silence (-50 dB, 0.3 s): ' + (', '.join(
            f"{q['start']:.3f}-{fmt(q['end'])} s" for q in sil) or 'none'))
        on = r.get('onsets')
        if not on:
            continue
        det = [q for q in on['rows'] if q['detected']]
        worst = max((abs(q['deltaMs']) for q in det), default=None)
        L.append(f"- onsets: {len(det)}/{len(on['rows'])} detected, max |delta| {fmt(worst)} ms; audio lag vs "
                 f"the bed {on['lagMs']} ms, bed gain {on['bedGainDb']} dB, bed cancellation "
                 f"{on['bedCancellationDb']} dB; stray sounds: {len(on['stray'])}")
        for q in on['stray']:
            L.append(f"  - stray {q['kind']} at {q['t']} s (correlation {q['ncc']}, level {q['levelDb']} dB)")
        L += ['', '| # | kind | label | action time (s) | measured onset (s) | Δ ms | correlation | level vs plan (dB) |',
              '|---|---|---|---|---|---|---|---|']
        for q in on['rows']:
            lab = fmt(q['label'])
            meas = fmt(q['measured']) if q['detected'] else f"not detected ({q['why']})"
            L.append(f"| {q['n']} | {q['kind']} | {lab} | {q['t']:.4f} | {meas} | "
                     f"{fmt(q['deltaMs']) if q['detected'] else '-'} | {fmt(q['ncc'])} | {fmt(q['levelVsPlanDb'])} |")
    with open(out_md, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(L) + '\n')
    return ok


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--mp4')
    ap.add_argument('--webm')
    ap.add_argument('--wav')
    ap.add_argument('--timeline', default=os.path.join(config.OUT_DIR, 'timeline.json'))
    ap.add_argument('--fit', default=None, help='music-fit.json (default: <out-dir>/music-fit.json)')
    ap.add_argument('--placed', default=None, help='sfx-placed.json (default: <out-dir>/sfx-placed.json)')
    ap.add_argument('--out-dir', default=config.OUT_DIR)
    args = ap.parse_args()
    files = [(k, getattr(args, k)) for k in ('mp4', 'webm', 'wav') if getattr(args, k)]
    if not files:
        ap.error('give at least one of --mp4, --webm, --wav')
    fit_path = args.fit or os.path.join(args.out_dir, 'music-fit.json')
    placed_path = args.placed or os.path.join(args.out_dir, 'sfx-placed.json')
    tmpdir = tempfile.mkdtemp(prefix='fl-verify-')
    try:
        for k, p in files:
            if not os.path.isfile(p):
                raise AudioError(f'--{k} {p}: file not found')
        tl = load_timeline(args.timeline)
        for p, what in ((fit_path, 'fit_music.py'), (placed_path, 'mix.py')):
            if not os.path.isfile(p):
                raise AudioError(f'{p} not found: run {what} first')
        fit, placed = read_json(fit_path), read_json(placed_path)
        if abs(float(fit['contentEnd']) - tl['contentEnd']) > 1e-9 or int(fit['fps']) != tl['fps']:
            raise AudioError('music-fit.json does not belong to this timeline (contentEnd/fps differ)')
        bed_path = fit['wav'] if os.path.isabs(fit['wav']) else os.path.join(config.VIDEO_DIR, fit['wav'])
        if 'wavSha256' in fit and sha256(bed_path) != fit['wavSha256']:
            raise AudioError(f'{bed_path} does not match music-fit.json: re-run fit_music.py and mix.py')
        bsr, bed = read_wav(bed_path)
        if bsr != config.SR:
            raise AudioError(f'{bed_path}: expected {config.SR} Hz')
        G = placed['summary']['loudness']['staticGainDb']
        plan = {(p['sample'], p['kind']): round(p['gainDb'] + G, 2) for p in placed['events']}
        sos = butter(4, HP_HZ, btype='highpass', fs=config.SR, output='sos')
        ctx = {'tl': tl, 'fit': fit, 'fps': tl['fps'], 'contentEnd': tl['contentEnd'],
               'samples': int(fit['frames']) * (config.SR // tl['fps']), 'bed': bed.mean(axis=1), 'plan': plan,
               'tmpl': templates(sos), 'sos': sos, 'timelineRel': rel_to_video(args.timeline),
               'bedRel': rel_to_video(bed_path)}
        results = [check_file(k, p, ctx, tmpdir) for k, p in files]
        os.makedirs(args.out_dir, exist_ok=True)
        png = os.path.join(args.out_dir, 'audio-spectrogram.png')
        spectrogram(files[0][1], png)
        md = os.path.join(args.out_dir, 'audio-report.md')
        ok = write_report(results, ctx, md, rel_to_video(png))
        write_json(os.path.join(args.out_dir, 'audio-report.json'), {
            'pass': ok, 'generated': datetime.datetime.now().isoformat(timespec='seconds'),
            'timeline': ctx['timelineRel'], 'musicFit': rel_to_video(fit_path), 'bed': ctx['bedRel'],
            'sfxPlaced': rel_to_video(placed_path), 'spectrogram': rel_to_video(png),
            'settings': {'highPassHz': HP_HZ, 'windowMs': WIN_S * 1000, 'detectCorrelation': DETECT_NCC,
                         'levelTolDb': list(LEVEL_TOL_DB), 'bedCancellationMaxDb': CANCEL_MAX_DB,
                         'silence': {'db': SILENCE_DB, 'minSeconds': SILENCE_MIN_S},
                         'lufs': [config.LUFS_TARGET, config.LUFS_TOL], 'truePeakMax': config.TP_MAX},
            'files': results})
    except AudioError as e:
        fail_msg = str(e)
        shutil.rmtree(tmpdir, ignore_errors=True)
        print(f'ERROR: {fail_msg}', file=sys.stderr)
        sys.exit(2)
    shutil.rmtree(tmpdir, ignore_errors=True)
    for r in results:
        bad = [g for g in r['gates'] if not g['pass']]
        on = r.get('onsets') or {'rows': []}
        det = [q for q in on['rows'] if q['detected']]
        worst = max((abs(q['deltaMs']) for q in det), default=None)
        e = r.get('ebur128', {})
        print(f"{r['kind']} {r['file']}: {'PASS' if not bad else 'FAIL'}  I {e.get('I')} LUFS, LRA {e.get('LRA')} LU, "
              f"TP {e.get('TP')} dBTP, clipped {r.get('clippedSamples')}, onsets {len(det)}/{len(on['rows'])} "
              f"max |delta| {worst} ms")
        for g in bad:
            print(f"  FAIL {g['gate']}: got {g['value']}, want {g['want']}")
    print(f"wrote {md}, audio-report.json, {png}")
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
