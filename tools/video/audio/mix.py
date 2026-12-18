"""Mix the fitted song with a click/tap sound on every pressed frame, then set the loudness.

    python tools/video/audio/mix.py
      reads  tools/video/out/timeline.json, tools/video/out/music-fit.json (+ music-fit.wav),
             tools/video/audio/sfx/click.wav and tap.wav
      writes tools/video/out/mix.wav (48 kHz stereo 24-bit PCM, exactly `duration` long)
             tools/video/out/sfx-placed.json

- placement: every "click" event gets sfx/click.wav and every "tap" event sfx/tap.wav, the attack on the
  event's frame (sample-exact: frame * 48000/fps), the same signal in both channels (centred). Other kinds
  (typing, keys, ...) get no sound and are listed under "skipped".
- level (by analysis, per event): the sound's brightest 5 ms in the 1-10 kHz presence band is set level
  with the music's own accents there (99th percentile of the music's 5 ms presence level within +/-1 s,
  i.e. its drum/hi-hat transients); each sound stays within -RIDE_DOWN/+RIDE_UP dB of that sound's median
  gain, and its broadband peak at least PEAK_HEADROOM_DB under the music's local peak.
  Masking repair: a sound that lands on a loud chord (under half of its energy clearly above the music)
  is raised in 1 dB steps until it is clear, but never past +REPAIR_UP dB over the median, never brighter
  than the music's loudest local transient, never past the peak cap.
  sfx-placed.json reports, per event, how much of the sound is unmasked by the music and how it compares
  with the music's loudest local transient.
- loudness: one static gain to config.LUFS_TARGET (BS.1770-4 integrated); a true-peak limiter
  (4x oversampled, 5 ms look-ahead, 80 ms release) only if the true peak would pass config.TP_WAV_TARGET.
- codec check: mix.wav is trial-encoded (AAC 160k, Opus 128k, in a temp folder) and its true peak
  measured; if either would come within CODEC_MARGIN_DB of config.TP_MAX, the WAV ceiling is lowered by
  the excess and the loudness step is redone.
"""
import argparse
import math
import os
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from scipy.ndimage import minimum_filter1d, uniform_filter1d  # noqa: E402
from scipy.signal import butter, resample_poly, sosfiltfilt  # noqa: E402

import config  # noqa: E402
from common import (AudioError, db, fail, ffmpeg_r128, integrated_lufs, load_timeline, read_json,  # noqa: E402
                    read_wav, rel_to_video, run, sha256, true_peak_dbtp, write_json, write_wav_s24)

SOUND_KINDS = ('click', 'tap')
PRESENCE_BAND = (1000.0, 10000.0)   # Hz, where the ear is most sensitive and the sounds carry their "tick"
ENV_WIN = 0.005                     # 5 ms RMS envelope
LOCAL = 1.0                         # +/- 1 s of music around each event
ACCENT_PCT = 99                     # the music's accents = 99th percentile of its 5 ms presence level
ACCENT_MARGIN_DB = 0.0              # sound presence peak vs those accents (sweep: 0 dB = clear, not harsh)
RIDE_DOWN, RIDE_UP = 4.0, 3.0       # per-event gain stays within this of the median for that sound
PEAK_HEADROOM_DB = 3.0              # sound peak <= music's local peak - this
MASK_BANDS = 1000 * 2 ** (np.arange(-3, 12) / 3)  # 1/3-octave centres, 500 Hz - 8 kHz
CLEAR_DB = 6.0                      # "clearly above the music" in a band cell
CLEAR_TARGET = 0.5                  # masking repair aims for half of the sound's energy clearly above
REPAIR_UP = 6.0                     # masking repair: at most this over the sound's median gain
LIMIT_ATTACK, LIMIT_RELEASE = 0.005, 0.080
CODEC_TRIALS = (('aac', ['-c:a', 'aac', '-b:a', '160k'], '.m4a'),
                ('opus', ['-c:a', 'libopus', '-b:a', '128k', '-vbr', 'constrained'], '.webm'))
CODEC_MARGIN_DB = 0.3               # trial encodes must stay this far under config.TP_MAX


def env5(x, sr, hop):
    """5 ms RMS level (dB) every `hop` samples; returns (levels, start indices)."""
    w = int(round(ENV_WIN * sr))
    c = np.concatenate([[0.0], np.cumsum(x ** 2)])
    idx = np.arange(0, max(1, len(x) - w), hop)
    return 10 * np.log10(np.maximum((c[idx + w] - c[idx]) / w, 1e-20)), idx


def masking(sfx_seg, music_seg, sr):
    """Share of the sound's energy (1/3-octave x 5.3 ms cells) that is louder than the music in the same
    cell: (>= 0 dB = audible share, >= CLEAR_DB = clearly-above share)."""
    n_fft, hop = 256, 64
    L = len(sfx_seg)
    a = np.concatenate([sfx_seg, np.zeros(n_fft)])
    b = np.concatenate([music_seg[:L], np.zeros(L - len(music_seg[:L]) + n_fft)])
    n = 1 + (len(a) - n_fft) // hop
    idx = (np.arange(n) * hop)[:, None] + np.arange(n_fft)[None, :]
    win = np.hanning(n_fft + 1)[:-1]
    fa = np.abs(np.fft.rfft(a[idx] * win, axis=1)) ** 2
    fb = np.abs(np.fft.rfft(b[idx] * win, axis=1)) ** 2
    freqs = np.fft.rfftfreq(n_fft, 1 / sr)
    ea, eb = [], []
    for c in MASK_BANDS:
        sel = (freqs >= c / 2 ** (1 / 6)) & (freqs < c * 2 ** (1 / 6))
        ea.append(fa[:, sel].sum(axis=1))
        eb.append(fb[:, sel].sum(axis=1))
    ea, eb = np.stack(ea, axis=1), np.stack(eb, axis=1)
    tot = ea.sum()
    if tot <= 0:
        return 0.0, 0.0
    return float(ea[ea > eb].sum() / tot), float(ea[ea > eb * 10 ** (CLEAR_DB / 10)].sum() / tot)


def tp_limit(y, sr, ceiling_db):
    """One pass of a look-ahead true-peak limiter. need = gain that brings each 4x-oversampled peak to the
    ceiling; spread +/-attack (min filter), exponential release, then smoothed over the attack time so the
    gain is already down when a peak arrives. Returns (y, info or None if nothing to do)."""
    thr = 10 ** (ceiling_db / 20)
    pk = np.zeros(len(y))
    for c in range(y.shape[1]):
        up = np.abs(resample_poly(y[:, c], 4, 1, window=('kaiser', 10.0)))[: 4 * len(y)]
        pk = np.maximum(pk, up.reshape(len(y), 4).max(axis=1))
    need = np.minimum(0.0, 20 * np.log10(thr / np.maximum(pk, 1e-12)))
    if need.min() >= 0.0:
        return y, None
    A = int(round(LIMIT_ATTACK * sr))
    h = minimum_filter1d(need, size=2 * A + 1, mode='nearest')
    r = h.copy()
    a = math.exp(-1.0 / (LIMIT_RELEASE * sr))
    i, n = int(np.argmax(h < 0)), len(h)
    while i < n:                       # release: r[i] = min(h[i], a * r[i-1]), only where it is active
        prev = r[i - 1] if i else 0.0
        r[i] = min(h[i], a * prev)
        if r[i] > -1e-4 and h[i] >= 0.0:
            r[i] = 0.0
            nxt = np.flatnonzero(h[i + 1:] < 0)
            if not len(nxt):
                break
            i = i + 1 + int(nxt[0])
            continue
        i += 1
    g_db = np.minimum(uniform_filter1d(r, size=A + 1 if A % 2 == 0 else A, mode='nearest'), need)
    red = g_db < -1e-3
    return y * (10 ** (g_db / 20))[:, None], {
        'maxReductionDb': round(float(-g_db.min()), 2), 'secondsReduced': round(float(red.sum()) / sr, 3)}


def load_inputs(timeline_path, fit_path):
    tl = load_timeline(timeline_path)
    if not os.path.isfile(fit_path):
        raise AudioError(f'{fit_path} not found: run fit_music.py first')
    fit = read_json(fit_path)
    for key in ('fps', 'contentEnd'):
        if abs(float(fit[key]) - float(tl[key])) > 1e-9:
            raise AudioError(f'music-fit.json was made for {key}={fit[key]} but the timeline says {tl[key]}: '
                             're-run fit_music.py')
    wav = fit['wav'] if os.path.isabs(fit['wav']) else os.path.join(config.VIDEO_DIR, fit['wav'])
    if not os.path.isfile(wav):
        raise AudioError(f'{wav} not found: re-run fit_music.py')
    if 'wavSha256' in fit and sha256(wav) != fit['wavSha256']:
        raise AudioError(f'{wav} does not match music-fit.json (stale file?): re-run fit_music.py')
    sr, music = read_wav(wav)
    n_total = int(fit['frames']) * (config.SR // tl['fps'])
    if sr != config.SR or music.shape[1] != 2 or len(music) != n_total:
        raise AudioError(f'{wav}: expected {config.SR} Hz stereo, {n_total} samples; got {sr} Hz, '
                         f'{music.shape[1]} ch, {len(music)} samples: re-run fit_music.py')
    return tl, fit, wav, music


def load_sounds(sr, sos, hop):
    sounds = {}
    for kind in SOUND_KINDS:
        path = config.SFX[kind]
        if not os.path.isfile(path):
            raise AudioError(f'{path} not found: run make_sfx.py')
        s_sr, x = read_wav(path)
        if s_sr != sr or x.shape[1] != 1:
            raise AudioError(f'{path}: expected {sr} Hz mono')
        x = x[:, 0]
        pad = np.zeros(2400)
        xb = sosfiltfilt(sos, np.concatenate([pad, x, pad]))[len(pad):len(pad) + len(x)]
        e, _ = env5(xb, sr, hop)
        sounds[kind] = {'x': x, 'presence': float(e.max()), 'peak': db(float(np.abs(x).max())),
                        'file': rel_to_video(path), 'sha256': sha256(path)}
    return sounds


def plan_levels(music, sr, tl, sounds, sos, hop, trim_db):
    """Per-event gain (dB, at the music's own scale) from the level rule in the module docstring."""
    mono = music.mean(axis=1)
    menv, midx = env5(sosfiltfilt(sos, mono), sr, hop)
    spf, n_total, w = sr // tl['fps'], len(music), int(LOCAL * sr)
    placed, skipped = [], []
    for ev in tl['events']:
        if ev['kind'] not in SOUND_KINDS:
            skipped.append({'kind': ev['kind'], 'label': ev['label'], 'action': ev['action'], 't': ev['t'],
                            'reason': f'no sound for kind "{ev["kind"]}" (only click and tap get one)'})
            continue
        n = ev['frame'] * spf
        if n >= n_total:
            raise AudioError(f'event #{ev["index"]} at {ev["t"]} s is past the end of the music '
                             f'({n_total / sr:.3f} s)')
        sel = (midx >= n - w) & (midx < n + w)
        placed.append({
            'kind': ev['kind'], 'label': ev['label'], 'action': ev['action'], 't': ev['t'], 'frame': ev['frame'],
            'tExact': round(ev['tExact'], 6), 'sample': int(n),
            '_accent': float(np.percentile(menv[sel], ACCENT_PCT)), '_localMax': float(menv[sel].max()),
            '_musicPeak': db(float(np.abs(mono[max(0, n - w): n + w]).max()))})
    for p in placed:
        p['_ideal'] = ACCENT_MARGIN_DB + p['_accent'] - sounds[p['kind']]['presence']
    medians = {}
    for kind in SOUND_KINDS:
        v = [p['_ideal'] for p in placed if p['kind'] == kind]
        medians[kind] = float(np.median(v)) if v else None
    for p in placed:
        snd, med = sounds[p['kind']], medians[p['kind']]
        g = min(max(p['_ideal'], med - RIDE_DOWN), med + RIDE_UP)
        peak_cap = p['_musicPeak'] - PEAK_HEADROOM_DB - snd['peak']
        p['_capped'] = g > peak_cap
        g = g0 = min(g, peak_cap)
        # masking repair (see the module docstring)
        seg = mono[p['sample']:p['sample'] + len(snd['x'])]
        x = snd['x'][:len(seg)]
        cap = min(med + REPAIR_UP, p['_localMax'] - snd['presence'], peak_cap)
        clear = masking(x * 10 ** (g / 20), seg, sr)[1]
        while clear < CLEAR_TARGET and g < cap - 1e-9:
            g = min(g + 1.0, cap)
            clear = masking(x * 10 ** (g / 20), seg, sr)[1]
        p['_repair'] = g - g0
        p['_g'] = g + trim_db
    return placed, skipped, medians


def normalise(y0, sr, ceiling_db):
    """Static gain to the LUFS target; true-peak limiting only if the peak passes ceiling_db.
    Returns (y, info)."""
    lufs0 = integrated_lufs(y0, sr)
    G = config.LUFS_TARGET - lufs0
    tp_static = None
    for _ in range(4):
        y = y0 * 10 ** (G / 20)
        tp = true_peak_dbtp(y)
        if tp_static is None:
            tp_static = tp
        limiter = None
        if tp > ceiling_db:
            ceiling = ceiling_db - 0.1
            for p in range(6):
                y, info = tp_limit(y, sr, ceiling)
                if info:
                    limiter = {**info, 'passes': p + 1, 'ceilingDbtp': round(ceiling, 2)} if limiter is None else \
                        {**limiter, 'passes': p + 1, 'ceilingDbtp': round(ceiling, 2),
                         'maxReductionDb': round(max(limiter['maxReductionDb'], info['maxReductionDb']), 2)}
                if true_peak_dbtp(y) <= ceiling_db:
                    break
                ceiling -= 0.1
        L = integrated_lufs(y, sr)
        if abs(L - config.LUFS_TARGET) <= 0.02:
            break
        G += config.LUFS_TARGET - L
    tp1 = true_peak_dbtp(y)
    if tp1 > ceiling_db + 1e-6:
        raise AudioError(f'true peak {tp1:.2f} dBTP is still above {ceiling_db:.2f} after limiting')
    return y, {'beforeGainLufs': round(lufs0, 2), 'staticGainDb': round(G, 2), 'integratedLufs': round(L, 2),
               'truePeakDbtp': round(tp1, 2), 'truePeakStaticOnlyDbtp': round(tp_static, 2),
               'wavCeilingDbtp': round(ceiling_db, 2), 'limiter': limiter}


def codec_true_peaks(wav, tmpdir):
    """True peak (dBTP, ffmpeg ebur128) of trial AAC/Opus encodes of the mix."""
    out = {}
    for name, codec_args, ext in CODEC_TRIALS:
        dst = os.path.join(tmpdir, 'trial' + ext)
        run([config.FFMPEG, '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', wav, *codec_args,
             '-ar', str(config.SR), '-ac', '2', dst], f'trial {name} encode')
        out[name] = ffmpeg_r128(dst)['TP']
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--timeline', default=os.path.join(config.OUT_DIR, 'timeline.json'))
    ap.add_argument('--fit', default=None, help='music-fit.json (default: <out-dir>/music-fit.json)')
    ap.add_argument('--out-dir', default=config.OUT_DIR)
    ap.add_argument('--sfx-trim-db', type=float, default=0.0,
                    help='taste trim added to every click/tap after the analysis (default 0)')
    args = ap.parse_args()
    fit_path = args.fit or os.path.join(args.out_dir, 'music-fit.json')
    try:
        tl, fit, music_wav, music = load_inputs(args.timeline, fit_path)
        sr = config.SR
        sos = butter(4, PRESENCE_BAND, btype='bandpass', fs=sr, output='sos')
        hop = int(0.001 * sr)
        sounds = load_sounds(sr, sos, hop)
        placed, skipped, medians = plan_levels(music, sr, tl, sounds, sos, hop, args.sfx_trim_db)
        bed = np.zeros(len(music))
        for p in placed:
            x = sounds[p['kind']]['x'] * 10 ** (p['_g'] / 20)
            n = p['sample']
            m = min(len(x), len(bed) - n)
            bed[n:n + m] += x[:m]
            p['truncated'] = m < len(x)
        os.makedirs(args.out_dir, exist_ok=True)
        out_wav = os.path.join(args.out_dir, 'mix.wav')
        ceiling, trials, tmpdir = config.TP_WAV_TARGET, [], tempfile.mkdtemp(prefix='fl-mix-')
        try:
            for _ in range(4):
                y, loud = normalise(music + bed[:, None], sr, ceiling)
                write_wav_s24(out_wav, sr, y)
                tps = codec_true_peaks(out_wav, tmpdir)
                trials.append({'wavCeilingDbtp': round(ceiling, 2), **{f'{n}TruePeakDbtp': v for n, v in tps.items()}})
                excess = max(tps.values()) - (config.TP_MAX - CODEC_MARGIN_DB)
                if excess <= 0:
                    break
                ceiling -= excess + 0.1
            else:
                raise AudioError(f'trial encodes still peak at {max(tps.values())} dBTP after lowering the WAV '
                                 f'ceiling to {ceiling + excess + 0.1:.2f} dBTP')
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)
        loud['codecTrials'] = trials
        k = 10 ** (loud['staticGainDb'] / 20)
        loud['sfxAddLu'] = round(loud['beforeGainLufs'] - integrated_lufs(music, sr), 2)  # before gain/limiter
        loud['ffmpegEbur128'] = ffmpeg_r128(out_wav)
        # per-event numbers, in the scale of the final mix (static gain applied)
        mono = music.mean(axis=1) * k
        G = loud['staticGainDb']
        for p in placed:
            snd, n = sounds[p['kind']], p['sample']
            x = snd['x'] * 10 ** ((p['_g'] + G) / 20)
            seg = mono[n:n + len(x)]
            aud, clear = masking(x[:len(seg)], seg, sr)
            rms = float(np.sqrt(np.mean(mono[max(0, n - int(0.2 * sr)): n + int(0.2 * sr)] ** 2)))
            p.update({
                'gainDb': round(p['_g'], 2), 'sfxPeakDbfs': round(snd['peak'] + p['_g'] + G, 2),
                'presenceOverMusicAccentsDb': round(snd['presence'] + p['_g'] - p['_accent'], 2),
                'presenceVsMusicLoudestDb': round(snd['presence'] + p['_g'] - p['_localMax'], 2),
                'peakUnderMusicPeakDb': round(p['_musicPeak'] - snd['peak'] - p['_g'], 2),
                'peakOverMusicRmsDb': round(snd['peak'] + p['_g'] + G - db(rms), 2),
                'audiblePct': round(100 * aud, 1), 'clearPct': round(100 * clear, 1),
                'maskRepairDb': round(p['_repair'], 2), 'cappedByMusicPeak': p['_capped']})
            for key in ('_accent', '_localMax', '_musicPeak', '_ideal', '_g', '_capped', '_repair'):
                del p[key]
        stats = {}
        for kind in SOUND_KINDS:
            ps = [p for p in placed if p['kind'] == kind]
            if not ps:
                continue
            med = lambda key: round(float(np.median([p[key] for p in ps])), 2)  # noqa: E731
            stats[kind] = {
                'count': len(ps), 'gainDbMedian': med('gainDb'),
                'gainDbRange': [min(p['gainDb'] for p in ps), max(p['gainDb'] for p in ps)],
                'sfxPeakDbfsMedian': med('sfxPeakDbfs'), 'peakOverMusicRmsDbMedian': med('peakOverMusicRmsDb'),
                'presenceVsMusicLoudestDbMax': max(p['presenceVsMusicLoudestDb'] for p in ps),
                'peakUnderMusicPeakDbMin': min(p['peakUnderMusicPeakDb'] for p in ps),
                'audiblePctMedian': med('audiblePct'), 'clearPctMedian': med('clearPct'),
                'maskRepaired': sum(1 for p in ps if p['maskRepairDb'] > 0),
                'mostlyMasked': [{'t': p['t'], 'label': p['label'], 'clearPct': p['clearPct'],
                                  'audiblePct': p['audiblePct'], 'maskRepairDb': p['maskRepairDb']}
                                 for p in ps if p['clearPct'] < 100 * CLEAR_TARGET]}
        summary = {
            'mix': rel_to_video(out_wav), 'sampleRate': sr, 'channels': 2, 'format': 'PCM 24-bit',
            'samples': len(y), 'duration': round(len(y) / sr, 6), 'frames': int(fit['frames']),
            'fps': tl['fps'], 'contentEnd': tl['contentEnd'],
            'music': fit['music'], 'musicFit': rel_to_video(fit_path), 'musicFitWav': rel_to_video(music_wav),
            'timeline': rel_to_video(args.timeline), 'loudness': loud,
            'levelRule': {
                'presenceBandHz': list(PRESENCE_BAND), 'envelopeMs': ENV_WIN * 1000,
                'musicAccents': f'{ACCENT_PCT}th percentile of the music 5 ms presence level within +/-{LOCAL} s',
                'marginDb': ACCENT_MARGIN_DB, 'rideDb': [-RIDE_DOWN, RIDE_UP],
                'peakHeadroomUnderMusicPeakDb': PEAK_HEADROOM_DB, 'trimDb': args.sfx_trim_db,
                'maskRepair': {'clearTargetPct': 100 * CLEAR_TARGET, 'maxOverMedianDb': REPAIR_UP,
                               'neverBrighterThan': "the music's loudest 5 ms presence level within +/-1 s"},
                'medianGainDb': {kd: (None if v is None else round(v, 2)) for kd, v in medians.items()},
                'audiblePct': 'share of the sound energy louder than the music (1/3-octave x 5 ms cells)',
                'clearPct': f'share of the sound energy at least {CLEAR_DB} dB louder than the music'},
            'sounds': {kd: {'file': v['file'], 'sha256': v['sha256'], 'peakDbfs': round(v['peak'], 2),
                            'presencePeakDbfs': round(v['presence'], 2)} for kd, v in sounds.items()},
            'sfxStats': stats,
        }
        write_json(os.path.join(args.out_dir, 'sfx-placed.json'),
                   {'summary': summary, 'events': placed, 'skipped': skipped})
    except AudioError as e:
        fail(str(e))
    r = loud['ffmpegEbur128']
    lim = loud['limiter']
    print(f"mix: {out_wav}  {len(y) / sr:.4f} s = {fit['frames']} frames, 48 kHz stereo 24-bit")
    print(f"loudness {loud['integratedLufs']} LUFS (static gain {loud['staticGainDb']:+.2f} dB), true peak "
          f"{loud['truePeakDbtp']} dBTP (ceiling {loud['wavCeilingDbtp']}), limiter: "
          f"{'not needed' if lim is None else lim}; ffmpeg ebur128: I {r['I']} LUFS, LRA {r['LRA']} LU, "
          f"TP {r['TP']} dBTP; sounds add {loud['sfxAddLu']} LU")
    print('trial encodes (true peak dBTP): ' + '; '.join(
        f"WAV ceiling {t['wavCeilingDbtp']}: AAC 160k {t['aacTruePeakDbtp']}, Opus 128k {t['opusTruePeakDbtp']}"
        for t in loud['codecTrials']))
    for kind, s in stats.items():
        print(f"{kind}: {s['count']} placed, gain {s['gainDbMedian']} dB {s['gainDbRange']}, peak "
              f"{s['sfxPeakDbfsMedian']} dBFS ({s['peakOverMusicRmsDbMedian']:+} dB vs music RMS), "
              f"audible {s['audiblePctMedian']} %, clearly above the music {s['clearPctMedian']} % (median); "
              f"presence vs the music's loudest local transient <= {s['presenceVsMusicLoudestDbMax']} dB; "
              f"{s['maskRepaired']} raised by the masking repair")
        for mm in s['mostlyMasked']:
            why = (f"already at its level cap (masking repair +{mm['maskRepairDb']} dB)" if not args.sfx_trim_db
                   else f"after the {args.sfx_trim_db:+} dB trim")
            print(f"  NOTE {kind} at {mm['t']} s ({mm['label']}): partly masked by the music "
                  f"(clear {mm['clearPct']} %, audible {mm['audiblePct']} %); {why}")
    if skipped:
        print(f"skipped {len(skipped)} event(s) with no sound: kinds {sorted(set(s['kind'] for s in skipped))}")
    print(f"wrote {out_wav} and sfx-placed.json")


if __name__ == '__main__':
    main()
