# Generates public/img/hero-ground.svg: a cutaway, one-point-perspective drawing of the
# sample job's great room + kitchen (38' x 24' = 912 sf), symmetric about the centre line.
import random, math, sys
W, H = 2560, 1081
CX, YH = 1280, 500          # vanishing point (behind the phone)
ZB, F, CAMH = 30.0, 442.0, 19.7
HALF = 19.0                 # 38 ft wide
WALL = 9.0; THK = 0.5

def P(X, Z, Y=0.0):
    return (CX + F * X / Z, YH + F * (CAMH - Y) / Z)
def f(p): return f"{p[0]:.1f} {p[1]:.1f}"
def zAtY(y, Y=0.0): return F * (CAMH - Y) / (y - YH)

ZF = zAtY(H + 40)           # just past the bottom edge
out = []
NAVY = '#02315b'
out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" preserveAspectRatio="xMidYMax slice">')
out.append('<defs>'
  '<linearGradient id="fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf2fc"/><stop offset="1" stop-color="#f6f9fe"/></linearGradient>'
  '<linearGradient id="wl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e7eef8"/><stop offset="1" stop-color="#f3f7fc"/></linearGradient>'
  '<linearGradient id="wr" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#e7eef8"/><stop offset="1" stop-color="#f3f7fc"/></linearGradient>'
  '<linearGradient id="lt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
  '</defs>')

# Floor
fl = [P(-HALF, ZB), P(HALF, ZB), P(HALF, ZF), P(-HALF, ZF)]
out.append(f'<path fill="url(#fl)" d="M{f(fl[0])}L{f(fl[1])}L{f(fl[2])}L{f(fl[3])}Z"/>')
# Back wall face
bw = [P(-HALF, ZB, WALL), P(HALF, ZB, WALL), P(HALF, ZB), P(-HALF, ZB)]
out.append(f'<path fill="#f1f6fc" d="M{f(bw[0])}L{f(bw[1])}L{f(bw[2])}L{f(bw[3])}Z"/>')
# Side wall faces
for s, g in ((-1, 'wl'), (1, 'wr')):
    q = [P(s*HALF, ZB, WALL), P(s*HALF, ZF, WALL), P(s*HALF, ZF), P(s*HALF, ZB)]
    out.append(f'<path fill="url(#{g})" d="M{f(q[0])}L{f(q[1])}L{f(q[2])}L{f(q[3])}Z"/>')

# Window light on the floor (from the side-wall windows), soft
for s in (-1, 1):
    for z0, z1 in ((27.5, 24.0), (21.0, 17.5)):
        a, b = P(s*HALF, z0), P(s*HALF, z1)
        c, d = P(s*(HALF-7.5), z1-1.2), P(s*(HALF-7.5), z0-1.2)
        out.append(f'<path fill="#fff" opacity=".5" d="M{f(a)}L{f(b)}L{f(c)}L{f(d)}Z"/>')

# Plank courses (7 in) and staggered end joints, mirrored about the centre line
pw = 7/12
n = int(round(2*HALF/pw))
xs = [-HALF + i*(2*HALF/n) for i in range(n+1)]
rnd = random.Random(912)
offs = {}
lines = []
for i in range(1, n):
    a, b = P(xs[i], ZB), P(xs[i], ZF)
    lines.append(f'M{f(a)}L{f(b)}')
out.append(f'<path fill="none" stroke="{NAVY}" stroke-opacity=".085" stroke-width="1" d="{"".join(lines)}"/>')
joints = []
half_n = n // 2
for i in range(n):
    m = min(i, n-1-i)  # mirror index
    if m not in offs: offs[m] = rnd.uniform(0, 4)
    d = offs[m]
    while d < ZB - ZF:
        z = ZB - d
        a, b = P(xs[i], z), P(xs[i+1], z)
        joints.append(f'M{f(a)}L{f(b)}')
        d += 4.0
out.append(f'<path fill="none" stroke="{NAVY}" stroke-opacity=".07" stroke-width="1" d="{"".join(joints)}"/>')

# Side-wall windows (two per side) and their frames
win = []
for s in (-1, 1):
    for z0, z1 in ((27.5, 24.0), (21.0, 17.5)):
        q = [P(s*HALF, z0, 7.5), P(s*HALF, z1, 7.5), P(s*HALF, z1, 2.6), P(s*HALF, z0, 2.6)]
        out.append(f'<path fill="#fbfdff" d="M{f(q[0])}L{f(q[1])}L{f(q[2])}L{f(q[3])}Z"/>')
        win.append(f'M{f(q[0])}L{f(q[1])}L{f(q[2])}L{f(q[3])}Z')
        zm = (z0+z1)/2
        win.append(f'M{f(P(s*HALF, zm, 7.5))}L{f(P(s*HALF, zm, 2.6))}')
        win.append(f'M{f(P(s*HALF, z0, 5.0))}L{f(P(s*HALF, z1, 5.0))}')
# Back wall: a wide cased opening to the kitchen, centred
op = [P(-5, ZB, 7.2), P(5, ZB, 7.2), P(5, ZB), P(-5, ZB)]
out.append(f'<path fill="#fbfdff" d="M{f(op[0])}L{f(op[1])}L{f(op[2])}L{f(op[3])}Z"/>')
win.append(f'M{f(op[3])}L{f(op[0])}L{f(op[1])}L{f(op[2])}')
for s in (-1, 1):
    q = [P(s*14, ZB, 7.5), P(s*9, ZB, 7.5), P(s*9, ZB, 2.6), P(s*14, ZB, 2.6)]
    out.append(f'<path fill="#fbfdff" d="M{f(q[0])}L{f(q[1])}L{f(q[2])}L{f(q[3])}Z"/>')
    win.append(f'M{f(q[0])}L{f(q[1])}L{f(q[2])}L{f(q[3])}Z')
    win.append(f'M{f(P(s*11.5, ZB, 7.5))}L{f(P(s*11.5, ZB, 2.6))}')
out.append(f'<path fill="none" stroke="{NAVY}" stroke-opacity=".2" stroke-width="1" d="{"".join(win)}"/>')

# Baseboards (4 in) along the three walls
bb = []
for s in (-1, 1):
    bb.append(f'M{f(P(s*HALF, ZB, .33))}L{f(P(s*HALF, ZF, .33))}')
bb.append(f'M{f(P(-HALF, ZB, .33))}L{f(P(-5, ZB, .33))}M{f(P(5, ZB, .33))}L{f(P(HALF, ZB, .33))}')
out.append(f'<path fill="none" stroke="{NAVY}" stroke-opacity=".16" stroke-width="1" d="{"".join(bb)}"/>')

# Wall edges and the cut tops (poche)
edges = []
for s in (-1, 1):
    edges.append(f'M{f(P(s*HALF, ZB))}L{f(P(s*HALF, ZF))}')            # floor junction
    edges.append(f'M{f(P(s*HALF, ZB))}L{f(P(s*HALF, ZB, WALL))}')      # back corner
for s in (-1, 1):
    a, b = P(s*HALF, ZF, WALL), P(s*HALF, ZB, WALL)
    c, d = P(s*(HALF+THK), ZB+THK, WALL), P(s*(HALF+THK), ZF, WALL)
    out.append(f'<path fill="{NAVY}" fill-opacity=".09" d="M{f(a)}L{f(b)}L{f(c)}L{f(d)}Z"/>')
    edges.append(f'M{f(a)}L{f(b)}L{f(c)}L{f(d)}')
a, b = P(-HALF-THK, ZB+THK, WALL), P(HALF+THK, ZB+THK, WALL)
c, d = P(HALF, ZB, WALL), P(-HALF, ZB, WALL)
out.append(f'<path fill="{NAVY}" fill-opacity=".09" d="M{f(a)}L{f(b)}L{f(c)}L{f(d)}Z"/>')
edges.append(f'M{f(d)}L{f(c)}M{f(a)}L{f(b)}')
out.append(f'<path fill="none" stroke="{NAVY}" stroke-opacity=".28" stroke-width="1.2" stroke-linejoin="round" d="{"".join(edges)}"/>')
out.append('</svg>')
open(sys.argv[1] if len(sys.argv) > 1 else 'public/img/hero-ground.svg', 'w').write('\n'.join(out))
print('ZF', ZF, 'back', P(-HALF, ZB), 'front', P(-HALF, ZF), 'topfront', P(-HALF, ZF, WALL), 'n', n)
