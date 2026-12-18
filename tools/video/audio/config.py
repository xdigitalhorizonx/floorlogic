"""One place for the audio pipeline's settings (fit_music.py, mix.py, verify.py).

The song is chosen ONLY here: MUSIC_DEFAULT, or the FL_MUSIC environment variable.
The song's license forbids handing out the raw track: it is referenced by path, never copied
into the repo (derived WAVs go to tools/video/out/, which is gitignored).
"""
import os

MUSIC_DEFAULT = 'C:/dev/floorlogic-music/take-1.wav'
MUSIC = os.environ.get('FL_MUSIC') or MUSIC_DEFAULT

AUDIO_DIR = os.path.dirname(os.path.abspath(__file__))  # tools/video/audio
VIDEO_DIR = os.path.dirname(AUDIO_DIR)                   # tools/video
OUT_DIR = os.path.join(VIDEO_DIR, 'out')                 # gitignored outputs
SFX_DIR = os.path.join(AUDIO_DIR, 'sfx')
SFX = {'click': os.path.join(SFX_DIR, 'click.wav'), 'tap': os.path.join(SFX_DIR, 'tap.wav')}

FFMPEG = os.environ.get('FFMPEG') or 'ffmpeg'
FFPROBE = os.environ.get('FFPROBE') or 'ffprobe'

SR = 48000                 # every output WAV and both encodes
LUFS_TARGET = -16.0        # integrated loudness of the final mix
LUFS_TOL = 1.0             # verify gate: -16 +/- 1 LUFS
TP_MAX = -1.5              # verify gate: true peak of every file (dBTP)
TP_WAV_TARGET = -2.5       # mix.wav aims here, leaving room for AAC/Opus overshoot

MAX_STRETCH = 0.03         # never time-stretch the song more than 3 %
XFADE_SEC = 0.040          # equal-power crossfade at each bar-line cut (brief: 20-60 ms)
