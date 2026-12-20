"""Fit the song to the film: remove or repeat whole bars on bar lines so the song's real final hit
lands on the end card, then pick the film's duration (the end card stretches to fill).

    python tools/video/audio/fit_music.py --timeline tools/video/out/timeline.json
      -> tools/video/out/music-fit.wav (48 kHz stereo float32, exactly `duration` long)
      -> tools/video/out/music-fit.json

Rules (from the brief):
- edits only on bar lines, whole bars, equal-power crossfade (config.XFADE_SEC) that ends 5 ms before
  the downbeat: a cut skips bars i..j-1 (leave at bar line i, go on from j), a repeat plays them
  twice (leave at bar line j, go back to i) — a film longer than the song needs repeats. Either goes
  where the music repeats (the same bar similarity: bar i-1 ~ j-1 and i ~ j), never in the intro or
  in the last PROTECT_END_BARS bars before the final hit;
- the final hit lands at or after contentEnd; duration within [contentEnd+minCard, contentEnd+maxCard]
  and a whole number of frames; natural decay preferred, a fade only when the decay is longer than
  the end card allows (it ends exactly at duration);
- no time-stretch unless no bar-aligned edit fits, never more than --max-stretch (at most
  config.MAX_STRETCH; rubberband); film.mjs passes 0: the film never stretches the song;
- 44.1 -> 48 kHz with soxr. Exits non-zero with a reason when nothing fits.
The song comes only from config.MUSIC (FL_MUSIC overrides it).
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
from scipy.ndimage import maximum_filter1d  # noqa: E402

import config  # noqa: E402
from beatgrid import Song, _mel_fb, _peak_near, _stft_mag  # noqa: E402
from common import (AudioError, fail, integrated_lufs, load_timeline, read_wav, rel_to_video,  # noqa: E402
                    resample_to_48k, run, sha256, true_peak_dbtp, write_json, write_wav_f32)

MIN_RING = 1.0          # the final hit keeps at least 1 s of its own decay before the film ends
PROTECT_END_BARS = 2    # the bars just before the final hit are the ending: never cut there
MIN_LEAD_BARS = 2       # and never in the first 2 bars
XFADE_PRE = 0.005       # the crossfade ends 5 ms before the bar line (the downbeat attack starts on it)
MIN_SIM = 0.75          # a splice below this similarity is a last resort
HIT_MARGIN = 0.001      # when stretching, aim the final hit 1 ms after contentEnd


def frames_ceil(t, fps):
    return math.ceil(t * fps - 1e-6)


def frames_floor(t, fps):
    return math.floor(t * fps + 1e-6)


def edit_of(song, kind, i, m):
    """One bar-line edit over bars i..i+m-1 as (leave bar, resume bar, splice): a 'cut' leaves at bar
    line i and goes on from i+m; a 'repeat' leaves at bar line i+m and goes back to i. Both splice
    the same two bar lines, so Song.splice(i, i+m) scores both."""
    sp = song.splice(i, i + m)
    return (i, i + m, sp) if kind == 'cut' else (i + m, i, sp)


def best_cuts(song, n, lo_i, hi_j):
    """n > 0: remove n bars; n < 0: repeat -n bars. The best single edit; if that splice is poor,
    the best pair of edits of the same kind adding up to n."""
    kind, m = ('cut', n) if n > 0 else ('repeat', -n)
    best = None
    for i in range(lo_i, hi_j - m + 1):
        e = edit_of(song, kind, i, m)
        if best is None or e[2]['similarity'] > best['score']:
            best = {'cuts': [e], 'score': e[2]['similarity']}
    if best is not None and best['score'] >= MIN_SIM:
        return best
    for m1 in range(1, m):  # fallback: two edits, scored by the weaker splice
        m2 = m - m1
        for i1 in range(lo_i, hi_j - m + 1):
            e1 = edit_of(song, kind, i1, m1)
            for i2 in range(i1 + m1 + 1, hi_j - m2 + 1):
                e2 = edit_of(song, kind, i2, m2)
                sc = min(e1[2]['similarity'], e2[2]['similarity'])
                if best is None or sc > best['score']:
                    best = {'cuts': [e1, e2], 'score': sc}
    return best


def closest_to_one(lo, hi):
    return min(max(1.0, lo), hi)


def plan(song, tl, max_stretch, max_hit_delay=None):
    """Every bar count that can work, best first: no stretch, a clean splice, the final hit as close
    after contentEnd as possible, as little decay faded as possible. With max_hit_delay, a candidate
    whose hit lands later than that after contentEnd is only used if none lands sooner (and may use
    up to max_stretch to get there)."""
    fps, C = tl['fps'], tl['contentEnd']
    B = 4 * song.P
    dmin_f = frames_ceil(C + tl['minCard'], fps)
    dmax_f = frames_floor(C + tl['maxCard'], fps)
    if dmin_f > dmax_f:
        raise AudioError(f'no whole frame between contentEnd+minCard ({C + tl["minCard"]:.3f}) and '
                         f'contentEnd+maxCard ({C + tl["maxCard"]:.3f})')
    dmax = dmax_f / fps
    lo_i = max(song.intro_end_bar() + 1, MIN_LEAD_BARS)
    hi_j = song.final_hit_bar - PROTECT_END_BARS
    nmax = max(0, hi_j - lo_i)
    ring = song.decay_end - song.final_hit
    cands = []
    for n in range(-nmax, nmax + 1):  # n < 0: -n bars repeated (a film longer than the song)
        cut = best_cuts(song, n, lo_i, hi_j) if n else {'cuts': [], 'score': 1.0}
        if cut is None:
            continue
        f0 = song.final_hit - n * B  # final hit after removing (n > 0) or repeating (n < 0) bars, before any stretch
        s_lo = max(C / f0, 1 - max_stretch)                  # hit at or after contentEnd
        s_hi = min((dmax - MIN_RING) / f0, 1 + max_stretch)  # keep >= MIN_RING of decay in the card
        row = {'barsRemoved': n, 'edit': 'cut' if n > 0 else 'repeat' if n < 0 else 'none',
               'finalHitNoStretch': round(f0, 4), 'similarity': round(cut['score'], 4)}
        if s_lo > s_hi + 1e-12:
            why = ('final hit before contentEnd' if f0 * (1 + max_stretch) < C else
                   'final hit too late to keep 1 s of decay inside the card')
            row.update(valid=False, reason=f'{why} even with {max_stretch:.0%} stretch')
            cands.append((row, None))
            continue
        s = closest_to_one(s_lo, s_hi)
        meets = True
        if max_hit_delay is not None:
            p_hi = min(s_hi, (C + max_hit_delay) / f0)
            if s_lo <= p_hi + 1e-12:
                s = closest_to_one(s_lo, p_hi)
            else:
                meets = False
        if s > 1.0 and abs(s - s_lo) < 1e-12:  # stretched just enough: land 1 ms after contentEnd
            s = min(s_hi, (C + HIT_MARGIN) / f0)
        f = f0 * s
        d_nat_f = frames_ceil(f + ring * s, fps)
        d_f = min(max(d_nat_f, dmin_f), dmax_f)
        d = d_f / fps
        row.update(valid=True, stretch=round(s, 6), finalHit=round(f, 4), hitDelay=round(f - C, 4),
                   durationFrames=d_f, duration=round(d, 4), decayCut=round(max(0.0, f + ring * s - d), 3))
        if max_hit_delay is not None:
            row['meetsMaxHitDelay'] = meets
        cands.append((row, {'n': n, 'cut': cut, 'stretch': s, 'finalHit': f, 'durationFrames': d_f,
                            'meets': meets}))
    valid = [(r, c) for r, c in cands if c is not None]
    if not valid:
        reach = song.final_hit * (1 + max_stretch)
        if reach < C:
            why = (f'the song is too short: its final hit is at {song.final_hit:.3f} s and even a '
                   f'{max_stretch:.0%} stretch only brings it to {reach:.3f} s')
        else:
            why = 'no bar count puts the final hit inside the card with 1 s of its decay; ' + '; '.join(
                f"{r['barsRemoved']} bars: {r['reason']}" for r, _ in cands[:4])
        raise AudioError(f'no bar-aligned edit fits contentEnd {C} (card {tl["minCard"]}-{tl["maxCard"]} s): {why}')
    key = lambda rc: (not rc[1]['meets'], round(abs(rc[0]['stretch'] - 1.0), 9),
                      rc[0]['similarity'] < MIN_SIM, rc[0]['hitDelay'], rc[0]['decayCut'], -rc[0]['similarity'])
    valid.sort(key=key)
    chosen = valid[0]
    for r, _ in cands:
        r['chosen'] = r is chosen[0]
    return chosen[1], [r for r, _ in cands], {'dminFrames': dmin_f, 'dmaxFrames': dmax_f, 'allowedCutBars':
                                             [lo_i, hi_j], 'naturalRing': round(ring, 3),
                                             'maxHitDelay': max_hit_delay}


def rubberband(x, sr, stretch, tmpdir):
    src, dst = os.path.join(tmpdir, 'rb-in.wav'), os.path.join(tmpdir, 'rb-out.wav')
    write_wav_f32(src, sr, x)
    run([config.FFMPEG, '-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', src, '-af',
         f'rubberband=tempo={1.0 / stretch:.8f}:pitch=1:transients=crisp:detector=compound:'
         f'phase=laminar:window=standard:pitchq=quality:channels=together',
         '-c:a', 'pcm_f32le', dst], 'rubberband time-stretch')
    return read_wav(dst)[1]


def render(song, plan_c, tl, tmpdir):
    """Returns (48 kHz stereo float array of exactly duration, details)."""
    src48 = os.path.join(tmpdir, 'song-48k.wav')
    resample_to_48k(config.MUSIC, src48)
    sr, x = read_wav(src48)
    if sr != config.SR or x.shape[1] != 2:
        raise AudioError(f'resampled song is {sr} Hz / {x.shape[1]} ch, expected {config.SR} Hz stereo')
    L = int(round(config.XFADE_SEC * sr))
    pre = int(round(XFADE_PRE * sr))
    u = (np.arange(L) + 0.5) / L
    g_out, g_in = np.cos(u * np.pi / 2)[:, None], np.sin(u * np.pi / 2)[:, None]
    pieces, pos, removed, cuts = [], 0, 0, []
    # (i, j) = (the bar line it leaves at, the bar line it goes on from): j > i skips bars, j < i
    # plays them again; in playback order (the edits never overlap)
    for i, j, sp in sorted(plan_c['cut']['cuts'], key=lambda e: min(e[0], e[1])):
        a = int(round(song.bar_times[i] * sr))
        b = int(round(song.bar_times[j] * sr))
        e1, e2 = a - pre, b - pre
        if e1 - L <= pos:
            raise AudioError(f'edits overlap at bar {i}: {plan_c["cut"]["cuts"]}')
        pieces.append(x[pos:e1 - L])
        pieces.append(x[e1 - L:e1] * g_out + x[e2 - L:e2] * g_in)
        pos = e2
        out_at = (a - removed) / sr
        cuts.append({'kind': 'cut' if j > i else 'repeat', 'fromSec': round(a / sr, 4), 'toSec': round(b / sr, 4), 'bars': abs(j - i),
                     'fromBar': i, 'toBar': j, 'similarity': sp['similarity'],
                     'before': sp['before'], 'after': sp['after'],
                     'atOutputSec': round(out_at * plan_c['stretch'], 4),
                     'crossfade': {'shape': 'equal-power (cos/sin)', 'ms': round(L / sr * 1000, 1),
                                   'endsMsBeforeBarLine': round(pre / sr * 1000, 1)}})
        removed += b - a
    pieces.append(x[pos:])
    y = np.concatenate(pieces, axis=0)
    s = plan_c['stretch']
    if abs(s - 1.0) > 1e-9:
        y = rubberband(y, sr, s, tmpdir)
    hit = (song.final_hit - removed / sr) * s
    n_out = plan_c['durationFrames'] * (sr // tl['fps'])
    natural_end = (song.decay_end - removed / sr) * s
    if len(y) >= n_out:
        y = y[:n_out].copy()
    else:
        y = np.concatenate([y, np.zeros((n_out - len(y), 2))], axis=0)
    dur = n_out / sr
    decay_cut = max(0.0, natural_end - dur)
    if decay_cut > 0:  # the decay runs past the card: fade it, never before 0.3 s after the hit
        fade_len = min(max(2 * decay_cut, 0.25), 1.5, max(0.05, dur - hit - 0.3))
        kind = 'fade over the end of the decay (it runs past the end card)'
    else:
        fade_len = 0.05
        kind = 'natural decay; 50 ms safety fade at the very end'
    nf = int(round(fade_len * sr))
    v = (np.arange(nf) + 0.5) / nf
    y[n_out - nf:] *= (np.cos(v * np.pi / 2) ** 2)[:, None]
    lvl_at_fade = song.level_db((dur - fade_len) / s + removed / sr - 0.025,
                                (dur - fade_len) / s + removed / sr + 0.025)
    fade = {'kind': kind, 'startSec': round(dur - fade_len, 4), 'endSec': round(dur, 4),
            'seconds': round(fade_len, 3), 'levelAtStartDb': round(lvl_at_fade, 1),
            'levelAtStartBelowBodyDb': round(song.body_db - lvl_at_fade, 1),
            'decayCutSec': round(decay_cut, 3)}
    return y, {'cuts': cuts, 'finalHitAt': hit, 'removedSec': removed / sr, 'fade': fade, 'source48k': x}


def transition_flux(mono, sr, t):
    """Positive spectral change (dB summed over 40 mel bands, SuperFlux-style) in the 48 ms before the
    downbeat at t - where a splice's crossfade sits. A click or a mismatch there raises it."""
    n_fft, hop = 1024, 128
    a = int(round((t - 0.1) * sr))
    seg = mono[max(0, a): int(round((t + 0.01) * sr))]
    mag = _stft_mag(seg, n_fft, hop).astype(np.float64)
    fb, _ = _mel_fb(sr, n_fft, n_mels=40)
    mdb = 10 * np.log10(np.maximum((mag ** 2) @ fb.T, 1e-10))
    ref = maximum_filter1d(mdb, size=3, axis=1)
    d = np.maximum(0, mdb[2:] - ref[:-2]).sum(axis=1)
    centres = (np.arange(2, len(mdb)) * hop) / sr + max(0, a) / sr
    sel = (centres >= t - 0.060) & (centres <= t - 0.012)  # frames that end before the attack
    return float(d[sel].mean()) if sel.any() else float('nan')


def level_step(mono, sr, t):
    """dB change between the 200 ms before the bar line and the 200 ms after it."""
    def lv(a, b):
        seg = mono[max(0, int(a * sr)): int(b * sr)]
        v = float(np.sqrt(np.mean(seg ** 2))) if len(seg) else 0.0
        return 20 * math.log10(max(v, 1e-10))
    return lv(t, t + 0.2) - lv(t - 0.2, t)


def env_db(mono, sr, times, win=0.004):
    """RMS level (dB) of 4 ms windows centred on the given times."""
    c = np.concatenate([[0.0], np.cumsum(mono ** 2)])
    h = int(round(win * sr / 2))
    idx = np.round(np.asarray(times) * sr).astype(int)
    a, b = np.clip(idx - h, 0, len(mono)), np.clip(idx + h, 0, len(mono))
    return 10 * np.log10(np.maximum((c[b] - c[a]) / np.maximum(1, b - a), 1e-12))


def locate(src, t_src, y, t_out, stretch, sr):
    """Where the song's moment t_src really sits in the output (expected t_out): the lag that best
    lines up the two level envelopes over +/- 0.6 s (works for a hit and for a stop)."""
    rel = np.arange(-0.6, 0.6, 0.001)
    ref = env_db(src, sr, t_src + rel)
    best = (-2.0, 0.0)
    for lag in np.arange(-0.06, 0.06001, 0.0005):
        r = float(np.corrcoef(ref, env_db(y, sr, t_out + rel * stretch + lag))[0, 1])
        if r > best[0]:
            best = (r, float(lag))
    return best


def self_check(y, sr, details, song, stretch):
    """Re-measure the rendered file: tempo, grid continuity through each splice, how much spectral
    change each splice adds compared with the song's own transitions it replaces, the final hit."""
    s2 = Song(y, sr)
    s2.tempo_phase()
    P = song.P * stretch
    out = {'bpm': round(s2.bpm, 3), 'bpmDiff': round(s2.bpm - song.bpm, 3)}
    src = details['source48k'].mean(axis=1)
    ymono = y.mean(axis=1)
    r, lag = locate(src, song.final_hit, ymono, details['finalHitAt'], stretch, sr)
    out['finalHitMeasured'] = round(details['finalHitAt'] + lag, 4)
    out['finalHitErrorMs'] = round(lag * 1000, 2)
    out['finalHitMatch'] = round(r, 4)
    out['finalHitMethod'] = 'level-envelope cross-correlation with the song around its final hit'
    splices = []
    for c in details['cuts']:
        at = c['atOutputSec']
        devs = []
        for k in range(-4, 5):  # beats around the splice, on the output grid
            g = at + k * P
            t, h = _peak_near(s2.fine_onset, s2.fine_fps, g, 0.035)
            if h > 0.05:
                devs.append(round((t - g) * 1000, 2))
        fx = transition_flux(ymono, sr, at)
        fi, fj = transition_flux(src, sr, c['fromSec']), transition_flux(src, sr, c['toSec'])
        splices.append({
            'atOutputSec': at, 'beatDeviationMs': devs,
            'maxBeatDeviationMs': max((abs(d) for d in devs), default=None),
            'spliceFlux': round(fx, 2), 'songFluxAtFromBar': round(fi, 2), 'songFluxAtToBar': round(fj, 2),
            'fluxRatio': round(fx / max(1e-9, 0.5 * (fi + fj)), 2),
            'levelStepDb': round(level_step(ymono, sr, at), 2),
            'songLevelStepAtFromBarDb': round(level_step(src, sr, c['fromSec']), 2),
            'songLevelStepAtToBarDb': round(level_step(src, sr, c['toSec']), 2),
        })
    out['splices'] = splices
    tail = y[-int(0.1 * sr):]
    out['last100msPeakDb'] = round(20 * math.log10(max(1e-12, float(np.max(np.abs(tail))))), 1)
    out['lastSampleAbsMax'] = float(np.max(np.abs(y[-1])))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--timeline', default=os.path.join(config.OUT_DIR, 'timeline.json'))
    ap.add_argument('--out-dir', default=config.OUT_DIR, help='where music-fit.wav/.json go (default tools/video/out)')
    ap.add_argument('--max-stretch', type=float, default=config.MAX_STRETCH,
                    help=f'largest time-stretch allowed (0..{config.MAX_STRETCH}); stretch is only used when no '
                         'bar count fits without it')
    ap.add_argument('--max-hit-delay', type=float, default=None,
                    help='optional: prefer a final hit at most this many seconds after contentEnd, using up to '
                         '--max-stretch if needed (default: no stretch whenever a bar count fits)')
    ap.add_argument('--strict', action='store_true',
                    help='exit 3 if the fit has warnings (e.g. a splice where the song does not repeat)')
    args = ap.parse_args()
    if not (0 <= args.max_stretch <= config.MAX_STRETCH):
        fail(f'--max-stretch must be within 0..{config.MAX_STRETCH}')
    if args.max_hit_delay is not None and args.max_hit_delay < 0:
        fail('--max-hit-delay must be >= 0')
    try:
        tl = load_timeline(args.timeline)
        if not os.path.isfile(config.MUSIC):
            raise AudioError(f'song not found: {config.MUSIC} (set FL_MUSIC or config.MUSIC_DEFAULT)')
        sr0, x0 = read_wav(config.MUSIC)
        if x0.shape[1] != 2:
            raise AudioError(f'{config.MUSIC}: expected stereo, got {x0.shape[1]} channel(s)')
        song = Song(x0, sr0)
        try:
            ending = song.analyse()
        except ValueError as e:
            raise AudioError(f'{config.MUSIC}: {e}')
        chosen, cands, limits = plan(song, tl, args.max_stretch, args.max_hit_delay)
        tmpdir = tempfile.mkdtemp(prefix='fl-fit-')
        try:
            y, det = render(song, chosen, tl, tmpdir)
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)
        sr = config.SR
        check = self_check(y, sr, det, song, chosen['stretch'])
        del det['source48k']
        os.makedirs(args.out_dir, exist_ok=True)
        wav = os.path.join(args.out_dir, 'music-fit.wav')
        write_wav_f32(wav, sr, y)
        dur_f = chosen['durationFrames']
        out = {
            'music': config.MUSIC.replace('\\', '/'),
            'musicSha256': sha256(config.MUSIC),
            'bpm': round(song.bpm, 3),
            'barSeconds': round(4 * song.P, 5),
            'firstDownbeat': round(float(song.bar_times[0]), 4),
            'cuts': det['cuts'],
            'stretch': round(chosen['stretch'], 6),
            'stretchMethod': None if chosen['stretch'] == 1.0 else 'rubberband (ffmpeg), pitch kept',
            'finalHitAt': round(det['finalHitAt'], 4),
            'finalHitInSong': round(song.final_hit, 4),
            'duration': round(dur_f / tl['fps'], 6),
            'frames': dur_f,
            'fps': tl['fps'],
            'contentEnd': tl['contentEnd'],
            'cardSeconds': round(dur_f / tl['fps'] - tl['contentEnd'], 4),
            'samples': len(y),
            'sampleRate': sr,
            'wav': rel_to_video(wav),
            'wavSha256': sha256(wav),
            'fade': det['fade'],
            'grid': {**song.grid_stats, 'beatPhase0': round(song.phase, 4), 'beatSeconds': round(song.P, 6)},
            'downbeat': song.downbeat_evidence,
            'ending': ending,
            'limits': limits,
            'candidates': cands,
            'selfCheck': check,
            'levels': {'integratedLufs': round(integrated_lufs(y, sr), 2),
                       'truePeakDbtp': round(true_peak_dbtp(y), 2)},
            'timeline': rel_to_video(args.timeline),
            'resampler': 'soxr (ffmpeg aresample, precision 28)',
        }
        out['warnings'] = warnings_for(out)
        write_json(os.path.join(args.out_dir, 'music-fit.json'), out)
    except AudioError as e:
        fail(str(e))
    cut_txt = ', '.join(f"{c['kind']} {c['bars']} bar(s) {c['fromSec']:.3f}->{c['toSec']:.3f} s (sim {c['similarity']:.3f})"
                        for c in out['cuts']) or 'none'
    print(f"music: {out['music']}  {out['bpm']} BPM, bar {out['barSeconds']} s, first downbeat {out['firstDownbeat']} s")
    print(f"edits: {cut_txt}; stretch {out['stretch']}")
    print(f"final {out['ending']['finalHitKind']} {out['finalHitAt']:.3f} s (contentEnd {out['contentEnd']}); "
          f"duration {out['duration']:.4f} s = {out['frames']} frames; card {out['cardSeconds']:.3f} s; "
          f"fade {out['fade']['seconds']} s")
    print(f"wrote {wav} and music-fit.json")
    for w in out['warnings']:
        print(f'WARNING: {w}')
    if args.strict and out['warnings']:
        print('FIT FAILED (--strict): see the warnings above', file=sys.stderr)
        sys.exit(3)


def warnings_for(out):
    w = []
    for c in out['cuts']:
        if c['similarity'] < MIN_SIM:
            w.append(f"splice at {c['atOutputSec']:.3f} s (song bars {c['fromBar']}->{c['toBar']}) has similarity "
                     f"{c['similarity']:.3f} < {MIN_SIM}: the song does not repeat there; the cut may be heard")
    for s in out['selfCheck']['splices']:
        if s['fluxRatio'] is not None and s['fluxRatio'] > 2.0:
            w.append(f"splice at {s['atOutputSec']:.3f} s adds {s['fluxRatio']}x the spectral change of the song's "
                     f"own bar lines")
        if s['maxBeatDeviationMs'] is not None and s['maxBeatDeviationMs'] > 25 and out['grid']['residual90Ms'] < 10:
            w.append(f"beat grid moves {s['maxBeatDeviationMs']} ms around the splice at {s['atOutputSec']:.3f} s")
    sc = out['selfCheck']
    if abs(sc['finalHitErrorMs']) > 5 or sc['finalHitMatch'] < 0.9:
        w.append(f"final hit measured {sc['finalHitErrorMs']} ms from plan (match {sc['finalHitMatch']})")
    if out['stretch'] == 1.0 and abs(sc['bpmDiff']) > 0.1:
        w.append(f"tempo of the output differs by {sc['bpmDiff']} BPM")
    if out['downbeat']['margin'] < 0.15:
        w.append(f"downbeat phase is uncertain (margin {out['downbeat']['margin']})")
    if out['grid']['residualMedianMs'] > 15:
        w.append(f"loose beat grid (median onset deviation {out['grid']['residualMedianMs']} ms)")
    return w


if __name__ == '__main__':
    main()
