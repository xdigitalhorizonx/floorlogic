"""Code-synthesized UI sounds for the FloorLogic demo video (no samples, no downloads).

click.wav  - desktop mouse click: press + softer release 85 ms later
tap.wav    - phone screen tap: soft glassy tick with a quick pitch drop

Written to sfx/ next to this file (those two WAVs are committed). The owner's listening demo
(sfx-demo.wav) is not made here, so it stays out of the repo.
48 kHz mono, peak -6 dBFS; the video mix sets the final level.
"""
import os
import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io import wavfile

SR = 48000
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sfx")
rng = np.random.default_rng(20261217)  # fixed seed: same sounds every run


def t_axis(seconds):
    return np.arange(int(SR * seconds)) / SR


def band(x, lo, hi, order=2):
    sos = butter(order, [lo, hi], btype="bandpass", fs=SR, output="sos")
    return sosfilt(sos, x)


def damped_sine(freq, tau, seconds, amp=1.0, phase=0.0):
    t = t_axis(seconds)
    return amp * np.sin(2 * np.pi * freq * t + phase) * np.exp(-t / tau)


def click_part(level, res_hz):
    dur = 0.03
    t = t_axis(dur)
    noise = band(rng.standard_normal(t.size), 2000, 8000) * np.exp(-t / 0.0012)
    body = damped_sine(res_hz, 0.004, dur, 0.35) + damped_sine(res_hz * 1.9, 0.0025, dur, 0.2)
    thump = damped_sine(180, 0.006, dur, 0.15)
    x = noise / (np.max(np.abs(noise)) + 1e-9) * 0.6 + body + thump
    x *= np.minimum(1.0, t / 0.0002)  # 0.2 ms attack, no DC pop
    return level * x


def mouse_click():
    press = click_part(1.0, 1900)
    release = click_part(0.45, 2200)
    out = np.zeros(int(SR * 0.13))
    out[: press.size] += press
    start = int(SR * 0.085)
    out[start: start + release.size] += release
    return out


def phone_tap():
    dur = 0.045
    t = t_axis(dur)
    freq = 900 + 600 * np.exp(-t / 0.004)  # 1500 Hz falling to ~900 Hz
    phase = 2 * np.pi * np.cumsum(freq) / SR
    tick = np.sin(phase) * np.minimum(1.0, t / 0.0005) * np.exp(-t / 0.007)
    contact = band(rng.standard_normal(t.size), 3000, 9000) * np.exp(-t / 0.0008)
    contact = contact / (np.max(np.abs(contact)) + 1e-9) * 0.25
    return tick + contact


def normalize(x, peak_db=-6.0):
    x = x - np.mean(x)
    fade = int(SR * 0.002)
    x[-fade:] *= np.linspace(1, 0, fade)
    return x / np.max(np.abs(x)) * 10 ** (peak_db / 20)


def save(name, x):
    wavfile.write(os.path.join(HERE, name), SR, (x * 32767).astype(np.int16))


def main():
    os.makedirs(HERE, exist_ok=True)
    click = normalize(mouse_click())
    tap = normalize(phone_tap())
    save("click.wav", click)
    save("tap.wav", tap)

    for name, x in (("click", click), ("tap", tap)):
        spec = np.abs(np.fft.rfft(x))
        freqs = np.fft.rfftfreq(x.size, 1 / SR)
        centroid = float(np.sum(freqs * spec) / np.sum(spec))
        print(f"{name}: {x.size / SR * 1000:.0f} ms, peak {20 * np.log10(np.max(np.abs(x))):.1f} dBFS, "
              f"spectral centroid {centroid:.0f} Hz")


if __name__ == "__main__":
    main()
