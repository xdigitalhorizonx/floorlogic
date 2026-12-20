"""Beat grid, bar lines, ending and bar similarity of a song - measured from the audio itself.

Method (numpy/scipy only):
- onset envelope: log-mel (64 bands) spectral flux with SuperFlux-style max filtering,
  2048-pt STFT, hop 256 (5.8 ms at 44.1 kHz);
- tempo: autocorrelation of the envelope, then a comb search over tempo and phase
  (mean envelope on the grid, 80-160 BPM so one octave is allowed), then a weighted least-squares
  fit of the grid to the per-beat onset peaks of a finer envelope (512-pt, hop 64 = 1.5 ms);
- downbeats: which of the 4 beat phases starts the bar, scored by harmonic change (beat-synchronous
  chroma novelty), low-frequency (kick/bass) onsets and where the final decay starts;
- ending: the downbeat at or just before the song's final decay (its last hit), and when that
  decay falls 45 dB below the song's body level;
- bar features: per beat chroma (12) + log-mel (64) for every bar, to score splices.
"""
import math

import numpy as np
from scipy.ndimage import maximum_filter1d, uniform_filter1d

BPM_LO, BPM_HI = 80.0, 160.0  # one octave: a 118 BPM song can only read as 118 here


def _stft_mag(x, n_fft, hop):
    pad = n_fft // 2
    xp = np.pad(x, (pad, pad))
    win = np.hanning(n_fft + 1)[:-1]
    n = 1 + (len(xp) - n_fft) // hop
    out = np.empty((n, n_fft // 2 + 1), np.float32)
    step = max(1, (1 << 22) // n_fft)
    for s in range(0, n, step):
        e = min(n, s + step)
        idx = (np.arange(s, e) * hop)[:, None] + np.arange(n_fft)[None, :]
        out[s:e] = np.abs(np.fft.rfft(xp[idx] * win, axis=1))
    return out  # frame k is centred on sample k*hop


def _mel_fb(sr, n_fft, n_mels=64, fmin=30.0, fmax=16000.0):
    hz2mel = lambda f: 2595 * np.log10(1 + f / 700.0)
    mel2hz = lambda m: 700 * (10 ** (m / 2595.0) - 1)
    pts = mel2hz(np.linspace(hz2mel(fmin), hz2mel(min(fmax, sr / 2 - 1)), n_mels + 2))
    freqs = np.fft.rfftfreq(n_fft, 1 / sr)
    fb = np.zeros((n_mels, len(freqs)))
    for i in range(n_mels):
        l, c, r = pts[i], pts[i + 1], pts[i + 2]
        fb[i] = np.maximum(0, np.minimum((freqs - l) / (c - l), (r - freqs) / (r - c)))
    return fb, pts[1:-1]


def _superflux(mel_db, lag, fps):
    ref = maximum_filter1d(mel_db, size=3, axis=1)
    d = np.zeros_like(mel_db)
    d[lag:] = mel_db[lag:] - ref[:-lag]
    flux = np.maximum(0, d).sum(axis=1)
    o = np.maximum(0, flux - uniform_filter1d(flux, size=max(3, int(0.4 * fps))))
    return o / (o.max() + 1e-12)


def _interp(env, fps, times):
    return np.interp(np.asarray(times) * fps, np.arange(len(env)), env, left=0.0, right=0.0)


def _peak_near(env, fps, t, half):
    """Time (parabolic sub-frame) and height of the envelope's max within t +/- half seconds."""
    a = max(1, int(math.floor((t - half) * fps)))
    b = min(len(env) - 2, int(math.ceil((t + half) * fps)))
    if b <= a:
        return t, 0.0
    k = a + int(np.argmax(env[a:b + 1]))
    y0, y1, y2 = env[k - 1], env[k], env[k + 1]
    den = y0 - 2 * y1 + y2
    off = 0.5 * (y0 - y2) / den if den < 0 else 0.0
    return (k + off) / fps, float(y1)


class Song:
    def __init__(self, x, sr):
        self.sr = sr
        self.stereo = x
        self.mono = x.mean(axis=1)
        self.duration = len(self.mono) / sr
        # coarse analysis (tempo, features)
        self.n_fft, self.hop = 2048, 256
        self.fps = sr / self.hop
        mag = _stft_mag(self.mono, self.n_fft, self.hop)
        fb, self.mel_centers = _mel_fb(sr, self.n_fft)
        melpow = (mag.astype(np.float64) ** 2) @ fb.T
        floor = melpow.max() * 1e-8
        self.mel_db = 10 * np.log10(np.maximum(melpow, floor))
        self.onset = _superflux(self.mel_db, 2, self.fps)
        lf = self.mel_centers < 150
        dl = np.zeros(len(self.mel_db))
        dl[1:] = np.maximum(0, self.mel_db[1:, lf] - self.mel_db[:-1, lf]).sum(axis=1)
        self.lf_onset = dl
        # chroma (55 Hz - 5 kHz, equal temperament, A440)
        freqs = np.fft.rfftfreq(self.n_fft, 1 / sr)
        ok = (freqs > 55) & (freqs < 5000)
        pc = np.full(len(freqs), -1)
        pc[ok] = np.round(12 * np.log2(freqs[ok] / 440.0)).astype(int) % 12
        p2 = mag.astype(np.float64) ** 2
        self.chroma = np.stack([p2[:, pc == p].sum(axis=1) for p in range(12)], axis=1)
        # fine envelope for timing (512-pt, hop 64)
        self.fine_hop = 64
        self.fine_fps = sr / self.fine_hop
        magf = _stft_mag(self.mono, 512, self.fine_hop)
        fbf, _ = _mel_fb(sr, 512, n_mels=40)
        mpf = (magf.astype(np.float64) ** 2) @ fbf.T
        self.fine_onset = _superflux(10 * np.log10(np.maximum(mpf, mpf.max() * 1e-8)), 2, self.fine_fps)
        # 10 ms RMS (dBFS) for levels
        w = int(round(0.01 * sr))
        n = len(self.mono) // w
        self.rms10 = np.sqrt((self.mono[: n * w].reshape(n, w) ** 2).mean(axis=1))

    # ------------------------------------------------------------ levels
    def level_db(self, t0, t1):
        a, b = max(0, int(t0 * self.sr)), min(len(self.mono), int(t1 * self.sr))
        if b <= a:
            return -math.inf
        v = float(np.sqrt(np.mean(self.mono[a:b] ** 2)))
        return 20 * math.log10(v) if v > 0 else -200.0

    # ------------------------------------------------------------ tempo / phase
    def tempo_phase(self):
        o, fps = self.onset, self.fps
        active = np.nonzero(self.rms10 > 10 ** (-40 / 20))[0]
        t_lo = max(0.0, active[0] * 0.01) if len(active) else 0.0
        t_hi = (active[-1] * 0.01) if len(active) else self.duration
        oc = o - o.mean()
        ac = np.correlate(oc, oc, mode='full')[len(oc) - 1:]
        ac /= ac[0] + 1e-12
        bpms = np.arange(BPM_LO, BPM_HI, 0.05)
        best = None
        for bpm in bpms:  # comb: best phase for each tempo
            P = 60.0 / bpm
            ph = np.arange(0, P, 0.002)
            k = np.arange(int((t_hi - t_lo) / P))
            sc = _interp(o, fps, t_lo + ph[:, None] + k[None, :] * P).mean(axis=1)
            j = int(np.argmax(sc))
            if best is None or sc[j] > best[0]:
                best = (float(sc[j]), bpm, t_lo + ph[j])
        comb_score, bpm0, phase0 = best
        # refine on the fine envelope: per-beat peaks -> weighted least squares
        P = 60.0 / bpm0
        for _ in range(3):
            k0 = math.ceil((t_lo - phase0) / P)
            ks = np.arange(k0, int((t_hi - phase0) / P) + 1)
            grid = phase0 + ks * P
            pk = [_peak_near(self.fine_onset, self.fine_fps, g, 0.035) for g in grid]
            tt = np.array([p[0] for p in pk])
            hh = np.array([p[1] for p in pk])
            res = tt - grid
            keep = (hh > 0.15 * np.percentile(hh, 90)) & (np.abs(res) < 0.025)
            A = np.stack([np.ones(keep.sum()), ks[keep]], axis=1)
            wts = hh[keep]
            sol, *_ = np.linalg.lstsq(A * wts[:, None], tt[keep] * wts, rcond=None)
            phase0, P = float(sol[0]), float(sol[1])
        grid = phase0 + ks * P
        res = (tt - grid)[keep]
        # strength on the grid vs half a beat off it (sanity check of the grid)
        on = _interp(o, fps, grid[(grid > t_lo) & (grid < t_hi)]).mean()
        off = _interp(o, fps, grid[(grid > t_lo) & (grid < t_hi)] + P / 2).mean()
        self.P = P
        self.bpm = 60.0 / P
        self.phase = phase0 % P  # first beat time >= 0
        self.t_active = (t_lo, t_hi)
        self.beat_times = np.arange(self.phase, self.duration, P)
        lag_ac = float(np.interp(P * fps, np.arange(len(ac)), ac))
        self.grid_stats = {
            'bpm': round(self.bpm, 4), 'combScore': round(comb_score, 4), 'meanOnset': round(float(o.mean()), 4),
            'onsetOnBeat': round(float(on), 4), 'onsetOffBeat': round(float(off), 4),
            'onBeatToOffBeat': round(float(on / (off + 1e-12)), 2),
            'autocorrAtBeat': round(lag_ac, 3),
            'beatsFitted': int(keep.sum()), 'beatsTotal': int(len(ks)),
            'residualMedianMs': round(float(np.median(np.abs(res))) * 1000, 2),
            'residual90Ms': round(float(np.percentile(np.abs(res), 90)) * 1000, 2),
        }
        return self.grid_stats

    # ------------------------------------------------------------ per-beat features
    def _beat_rows(self):
        bt = self.beat_times
        fps = self.fps
        rows = []
        for t in bt:
            a = int(round(t * fps))
            b = int(round(min(self.duration, t + self.P) * fps))
            b = max(a + 1, b)
            ch = self.chroma[a:b].mean(axis=0)
            rows.append({
                't': float(t),
                'chroma': ch / (np.linalg.norm(ch) + 1e-12),
                'mel': self.mel_db[a:b].mean(axis=0),
                'lf': float(self.lf_onset[max(0, a - 5): a + 6].max()),
                'level': self.level_db(t, t + self.P),
            })
        self.beats = rows
        return rows

    def final_decay_start(self):
        """Index of the first beat of the song's final decay: from it on, every beat stays 15 dB under
        the body level (the 75th percentile of beat levels)."""
        lv = np.array([r['level'] for r in self.beats])
        body = float(np.percentile(lv, 75))
        thr = body - 15.0
        k = len(lv)
        while k > 0 and lv[k - 1] < thr:
            k -= 1
        self.body_db = body
        return k, body  # beats k.. are the decay (k == len => no decay found)

    def downbeats(self):
        rows = self._beat_rows()
        n = len(rows)
        ch = np.array([r['chroma'] for r in rows])
        nov = np.zeros(n)
        for k in range(4, n - 4):  # harmonic change: 4 beats before vs 4 beats after
            a, b = ch[k - 4:k].mean(axis=0), ch[k:k + 4].mean(axis=0)
            nov[k] = 1 - a @ b / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-12)
        lf = np.array([r['lf'] for r in rows])
        kd, _ = self.final_decay_start()
        valid = np.arange(4, max(5, min(n - 4, kd)))
        chroma_score = np.array([nov[valid[valid % 4 == r]].mean() for r in range(4)])
        lf_score = np.array([lf[valid[valid % 4 == r]].mean() for r in range(4)])
        end_score = np.zeros(4)
        if kd < n:  # the last hit is the decay's first beat or the beat before it
            end_score[kd % 4] += 0.5
            end_score[(kd - 1) % 4] += 0.5
        start_score = np.zeros(4)  # a song that starts right on a beat starts on a downbeat
        audible = np.nonzero(self.rms10 > 10 ** (-40 / 20))[0]
        if len(audible):
            t0 = audible[0] * 0.01
            k0 = int(round((t0 - self.phase) / self.P))  # may be -1: a beat a hair before 0 s
            if abs(self.phase + k0 * self.P - t0) < 0.03:
                start_score[k0 % 4] = 0.5
        share = lambda v: v / (v.sum() + 1e-12)
        total = 2.0 * share(chroma_score) + 1.0 * share(lf_score) + end_score + start_score
        r = int(np.argmax(total))
        srt = np.sort(total)[::-1]
        self.bar_offset = r
        self.downbeat_evidence = {
            'beatPhase': r,
            'chromaNovelty': [round(float(v), 4) for v in chroma_score],
            'lowFreqOnset': [round(float(v), 3) for v in lf_score],
            'endingVote': [float(v) for v in end_score],
            'startVote': [float(v) for v in start_score],
            'total': [round(float(v), 3) for v in total],
            'margin': round(float(srt[0] - srt[1]), 3),
            'note': 'scores per beat phase 0-3 (beat k starts a bar if k % 4 == beatPhase); '
                    'total = 2*chroma-change share + 1*low-freq-onset share + ending vote + start vote',
        }
        self.bar_beats = np.arange(r, n, 4)  # beat indices of downbeats
        self.bar_times = self.beat_times[self.bar_beats]
        return self.bar_times

    def ending(self):
        """Final hit = the last downbeat at or before the first beat of the final decay.
        Decay end = first time after it that the 50 ms level stays 45 dB under the body level."""
        kd, body = self.final_decay_start()
        n = len(self.beats)
        if kd >= n:
            raise ValueError('no final decay found: the song does not end inside the file')
        t_decay = self.beat_times[kd]
        cand = self.bar_times[self.bar_times <= t_decay + 1e-6]
        if len(cand) == 0:
            raise ValueError('no downbeat before the final decay')
        final_hit = float(cand[-1])
        fh_bar = int(np.nonzero(np.isclose(self.bar_times, final_hit))[0][0])
        # 50 ms level after the hit
        w = 5  # 5 x 10 ms
        lv = 20 * np.log10(np.maximum(uniform_filter1d(self.rms10, w), 1e-10))
        thr = body - 45.0
        i0 = int(final_hit / 0.01)
        above = np.nonzero(lv[i0:] >= thr)[0]
        decay_end = (i0 + above[-1] + 1) * 0.01 if len(above) else final_hit
        self.final_hit = final_hit
        self.final_hit_bar = fh_bar
        self.decay_end = min(self.duration, decay_end)
        # a "hit" has an attack on that downbeat; a "stop" is the band stopping there (only echoes follow)
        _, h = _peak_near(self.fine_onset, self.fine_fps, final_hit, 0.03)
        beat_h = np.percentile([_peak_near(self.fine_onset, self.fine_fps, t, 0.03)[1]
                                for t in self.beat_times[: kd]], 75)
        self.final_kind = 'hit' if h >= 0.3 * beat_h else 'stop'
        return {
            'finalHit': round(final_hit, 4), 'finalHitBar': fh_bar, 'finalHitKind': self.final_kind,
            'finalHitOnset': round(float(h / (beat_h + 1e-12)), 2),
            'decayStartBeat': int(kd), 'decayStart': round(float(t_decay), 4),
            'bodyLevelDb': round(body, 2), 'decayEnd': round(self.decay_end, 3),
            'decayEndRule': 'first time the 50 ms RMS stays 45 dB under the body level',
            'naturalRing': round(self.decay_end - final_hit, 3),
            'rule': 'final hit = last downbeat at or before the first beat of the final decay (from that beat '
                    'on every beat stays 15 dB under the body level); kind "hit" = an attack on it, '
                    '"stop" = the music stops there and only its echo/decay follows',
        }

    # ------------------------------------------------------------ bars & splices
    def bar_matrix(self):
        """Per bar: 4 x 12 chroma and 4 x 64 log-mel (song-average spectrum removed), level."""
        mel_mean = np.mean([r['mel'] for r in self.beats], axis=0)
        bars = []
        for bi, k in enumerate(self.bar_beats):
            if k + 4 > len(self.beats):
                break
            rows = self.beats[k:k + 4]
            bars.append({
                'index': bi, 't': float(self.beat_times[k]),
                'chroma': np.array([r['chroma'] for r in rows]),
                'mel': np.array([r['mel'] for r in rows]) - mel_mean,
                'level': self.level_db(self.beat_times[k], self.beat_times[k] + 4 * self.P),
            })
        self.bars = bars
        return bars

    def bar_similarity(self, a, b):
        A, B = self.bars[a], self.bars[b]
        cs = float(np.mean(np.sum(A['chroma'] * B['chroma'], axis=1)))
        x, y = A['mel'].ravel(), B['mel'].ravel()
        x, y = x - x.mean(), y - y.mean()
        ms = float(x @ y / (np.linalg.norm(x) * np.linalg.norm(y) + 1e-12))
        return 0.5 * cs + 0.5 * ms, cs, ms, abs(A['level'] - B['level'])

    def splice(self, i, j):
        """Cut from bar line i to bar line j (bars i..j-1 removed): the bar before the cut (i-1) should
        match the bar that really precedes j (j-1), and the bar after the cut (j) should match the
        bar that really follows i-1 (i). A repeat of the same bars (play to bar line j, then go back
        to i) joins the same two pairs, so it scores the same."""
        sb, cb, mb, lb = self.bar_similarity(i - 1, j - 1)
        sa, ca, ma, la = self.bar_similarity(i, j)
        return {
            'similarity': round(0.5 * (sb + sa), 4),
            'before': {'bars': [i - 1, j - 1], 'similarity': round(sb, 4), 'chroma': round(cb, 4),
                       'spectrum': round(mb, 4), 'levelDiffDb': round(lb, 2)},
            'after': {'bars': [i, j], 'similarity': round(sa, 4), 'chroma': round(ca, 4),
                      'spectrum': round(ma, 4), 'levelDiffDb': round(la, 2)},
        }

    def intro_end_bar(self):
        """First bar that plays at the body level (within 4 dB); the intro is everything before it."""
        for b in self.bars:
            if b['level'] >= self.body_db - 4.0:
                return b['index']
        return 0

    def analyse(self):
        self.tempo_phase()
        self.downbeats()
        end = self.ending()
        self.bar_matrix()
        return end
