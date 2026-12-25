"""What several of the endurance bikes share: wide tyres, mudguards, lamps, bags
that hang from the saddle. Nodes that a bike asks for by their name, as in kit.py."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, cylinder, grid, half_space, lathe, pipe, solid, tube, union, unit, Sweep
from common import BB, FA, HB, HD, HT, RA, SD
import frame as F
import wheels as W

W.SEG = 96
TYRE = 0.0166  # half width of the wide tyre
SF = V(0, -SD[2], SD[1])


def tyre(flanks=None):
    """32 mm wide on the same outer radius; flanks: another material on its sides."""
    c = W.FREE - TYRE
    prof = lambda a: [(c + TYRE * math.sin(t * DEG), -TYRE * math.cos(t * DEG)) for t in a]
    if not flanks:
        return [lathe(prof([-36, -4, 28, 56, 78, 102, 124, 152, 184, 216]), 84, 'tyre', uv=(35, 1), smooth=True)]
    return [lathe(prof(a), 84, m, uv=(35, 1), smooth=True) for a, m in (([-36, -8, 20, 44], flanks), ([44, 62, 80, 100, 118, 136], 'tyre'), ([136, 160, 188, 216], flanks))]


def at_wheel(axle, deg, r, x=0.0):
    return axle + V(x, r * math.sin(deg * DEG), r * math.cos(deg * DEG))


def guard(axle, a0, a1, half=0.0212, r=0.3432, drop=0.0110, thick=0.0012, rows=34, mat='steel', flap=None):
    """A bent sheet over the wheel from a0 to a1 (degrees from the front, up)."""
    u = np.linspace(-78, 78, 7) * DEG
    k = math.sin(78 * DEG)
    out = []
    a = np.linspace(a0, a1, rows) * DEG
    er = np.stack([np.zeros(rows), np.sin(a), np.cos(a)], 1)

    def skin(off, s):
        x = (half - off) * np.sin(u) / k
        q = r - off - (drop - off) * (1 - np.cos(u)) / (1 - math.cos(78 * DEG))
        P = axle + er[:, None] * q[None, :, None] + np.array([1.0, 0, 0]) * x[None, :, None]
        n = np.stack([np.sin(u), np.cos(u)], 1)
        N = (er[:, None] * n[None, :, 1:] + np.array([1.0, 0, 0]) * n[None, :, :1]) * s
        return P, N

    (Po, No), (Pi, Ni) = skin(0, 1), skin(thick, -1)
    sheet = lambda P, N: K.Mesh(P.reshape(-1, 3), face(P, N), N.reshape(-1, 3), None, None, mat)

    def face(P, N):
        f = grid(P).f
        p, n = P.reshape(-1, 3), N.reshape(-1, 3)
        g = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
        return f if np.sum(g * n[f[:, 0]]) > 0 else f[:, ::-1]

    out += [sheet(Po, No), sheet(Pi, Ni)]
    for j, s in ((0, -1), (-1, 1)):
        P = np.stack([Po[:, j], Pi[:, j]], 1)
        out.append(sheet(P, np.broadcast_to(-er[:, None], P.shape).copy()))
    for i, s in ((0, -1), (-1, 1)):
        P = np.stack([Po[i], Pi[i]], 1)
        e = np.array([0, math.cos(a[i]), -math.sin(a[i])]) * s
        out.append(sheet(P, np.broadcast_to(e, P.shape).copy()))
    if flap:
        # a flap of rubber that goes on down
        e = np.array([0, math.cos(a[-1]), -math.sin(a[-1])])
        c = axle + er[-1] * (r - 0.006)
        w = np.array([[0.0200, 0.0014], [0.0225, 0.0014], [0.0265, 0.0014], [0.0265, 0.0014]])
        out.append(tube(np.stack([c - e * 0.022, c + e * 0.004, c + e * flap * 0.6, c + e * flap]), w, 10, 'rubber', side=(1, 0, 0)))
    return out


def rods(axle, x, eye, angles, half=0.0212, r=0.3432, drop=0.0110):
    """The thin stays of a mudguard, from an eye beside the axle."""
    out = []
    for s in (-1, 1):
        e = axle + V(s * x, *eye)
        for a in angles:
            p = at_wheel(axle, a, r - drop + 0.003, s * (half + 0.0012))
            q = at_wheel(axle, a, r - drop - 0.030, s * (half + 0.0050))
            out.append(tube(np.stack([e, q, p]), 0.0016, 5, 'metal', side=(1, 0, 0)))
            out.append(aim(lathe([(0, -0.0012), (0.0042, -0.0010), (0.0042, 0.0016), (0.0030, 0.0028), (0, 0.0030)], 7, 'metal', sharp=30 * DEG), (s, 0, 0)).move(p))
        out.append(aim(lathe([(0, -0.0024), (0.0050, -0.0022), (0.0050, 0.0020), (0.0036, 0.0032), (0, 0.0034)], 8, 'metal', sharp=30 * DEG), (s, 0, 0)).move(e))
    return out


def lamp(c, r, L, d=(0, 0, 1), lens='bottle', body='darkmetal'):
    """A round lamp that looks along d: its shell, a bright ring, the glass."""
    shell = [(0, -L), (r * 0.45, -L * 0.985), (r * 0.78, -L * 0.84), (r * 0.97, -L * 0.45), (r, -L * 0.10), (r, 0.0)]
    ring = [(r, -0.0005), (r + 0.0014, 0.0004), (r + 0.0014, 0.0050), (r + 0.0002, 0.0062), (r - 0.0022, 0.0054)]
    glass = [(r - 0.0021, 0.0048), (r * 0.66, 0.0068), (r * 0.33, 0.0078), (0, 0.0081)]
    out = [lathe(shell, 18, body, sharp=40 * DEG), lathe(ring, 18, 'metal', sharp=50 * DEG), K.blank(lathe(glass, 18, lens, smooth=True))]
    # (a lathe looks along x)
    return [aim(m, d, (1, 0, 0) if abs(unit(d)[0]) < 0.9 else (0, 1, 0)).move(c) for m in out]


def bag(line, rows, tris, name, mat='cap', lam=0.03, up=(0, 1, 0)):
    s = Sweep([V(*p) for p in line], rows, up=up, side=(1, 0, 0), ends=0.010)
    p = np.array(line)
    w = max(r[1] for r in rows) + 0.012
    h = max(max(r[2], r[3]) for r in rows) + 0.016
    lo, hi = p.min(0) - [w, h, h], p.max(0) + [w, h, h]
    return s, solid(s, tuple(lo), tuple(hi), 0.0018, tris, mat, name=name, symmetric=True, lam=lam)


def hoop(s, t, width=0.0085, thick=0.0011, mat='plastic', n=22):
    """A strap around a bag, that far along it."""
    c, d, side, up = s.frame(t)
    d = unit(d)
    i = t * (len(s.S) - 1)
    S = np.array([np.interp(i, np.arange(len(s.S)), s.S[:, j]) for j in range(s.S.shape[1])])
    a = np.linspace(0, 2 * math.pi, n + 1)
    ca, sa = np.cos(a), np.sin(a)
    e = np.where(sa > 0, S[3], S[4]) if len(S) > 4 else 2.0
    x = S[0] * np.sign(ca) * np.abs(ca) ** (2 / e)
    y = np.where(sa > 0, S[1], S[2]) * np.sign(sa) * np.abs(sa) ** (2 / e)
    P = c + side * x[:, None] + up * y[:, None]
    # (on its skin: the section above is only near it)
    from sdf import gradient, project
    P = project(s, P[:-1], 8, 0.004)
    N = gradient(s, P)
    P = P + N / np.linalg.norm(N, axis=1, keepdims=True) * 0.0006
    P = np.concatenate([P, P[:1]])
    return tube(P, np.tile([width, thick], (n + 1, 1)), 4, mat, side=d, caps=(False, False))


def nodes():
    out = {}
    out['tyre33'] = tyre()
    out['tyre33t'] = tyre('cap')
    # --- mudguards: long ones, a flap at the end of the front one
    out['guard_rear'] = guard(RA, -14, 196, rows=27) + rods(RA, 0.0815, (0.010, -0.014), (112, 152))
    out['steer_guard'] = guard(FA, 52, 207, rows=22, flap=0.052) + rods(FA, 0.0600, (0.016, -0.008), (166, 190))
    # --- a round lamp in front of the crown, on a bent bracket
    c = V(0, 0.7140, 0.4930)
    n = unit(V(0, 0.05, 1))
    arm = tube(K.curve([HB + HD * 0.012 + V(0, 0, 0.0300), V(0, 0.6960, 0.4660), V(0, 0.6900, 0.4800), V(0, 0.6960, 0.4860)], 8), np.array([[0.0060, 0.0016]]).repeat(8, 0), 6, 'metal', side=(1, 0, 0))
    out['steer_lamp'] = lamp(c, 0.0215, 0.0340, n) + [arm]
    # --- two barrels under the tops of the bar
    two = []
    for s in (-1, 1):
        c = V(s * 0.0500, 0.8505, 0.5060)
        two += lamp(c, 0.0135, 0.0520)
        two.append(aim(lathe([(0.0112, -0.0065), (0.0132, -0.0065), (0.0138, -0.0055), (0.0138, 0.0055), (0.0132, 0.0065), (0.0112, 0.0065)], 18, 'plastic', sharp=30 * DEG), (1, 0, 0)).move(V(s * 0.0500, 0.8800, 0.4820)))
        two.append(pipe(V(s * 0.0500, 0.8700, 0.4820), V(s * 0.0500, 0.8600, 0.4840), 0.0050, 'plastic', 10, 2))
    out['steer_two'] = two
    # --- a lamp behind the post, on its rubber band
    p = BB + SD * 0.6080
    c = p - SF * 0.0330
    out['tail'] = lamp(c, 0.0130, 0.0120, -SF, 'steel', 'plastic') + [aim(lathe([(0.0150, -0.0050), (0.0225, -0.0050), (0.0231, -0.0040), (0.0231, 0.0040), (0.0225, 0.0050), (0.0150, 0.0050)], 18, 'rubber', sharp=30 * DEG), SD, (1, 0, 0)).move(p)]
    # --- a small bag under the saddle
    s, m = bag([(0, 0.9060, -0.2140), (0, 0.9010, -0.2750), (0, 0.9040, -0.3360)], [
        [0.0, 0.0260, 0.0200, 0.0260, 3.0, 3.0], [0.35, 0.0330, 0.0270, 0.0340, 3.0, 3.2], [0.8, 0.0380, 0.0300, 0.0350, 3.0, 3.2], [1.0, 0.0340, 0.0260, 0.0290, 3.0, 3.0]], 460, 'bag_s')
    out['bag_small'] = [m, hoop(s, 0.36), hoop(s, 0.80)]
    for x in (-0.0210, 0.0210):
        out['bag_small'].append(tube(np.array([V(x, 0.9270, -0.2440), V(x, 0.9420, -0.2460)]), np.tile([0.0080, 0.0012], (2, 1)), 6, 'plastic', side=(0, 0, 1)))
    # --- a long one, rolled at its end, held by the post and the rails
    s, m = bag([(0, 0.8860, -0.1980), (0, 0.8950, -0.2900), (0, 0.9120, -0.4000), (0, 0.9270, -0.5150)], [
        [0.0, 0.0240, 0.0300, 0.0400, 2.8, 2.8], [0.25, 0.0400, 0.0420, 0.0520, 2.7, 2.7], [0.65, 0.0560, 0.0540, 0.0580, 2.6, 2.6], [0.92, 0.0600, 0.0500, 0.0480, 2.6, 2.6], [1.0, 0.0600, 0.0380, 0.0380, 2.8, 2.8]], 640, 'bag_l')
    out['bag_long'] = [m] + [hoop(s, t, 0.0100) for t in (0.10, 0.42, 0.72)]
    e = V(0, 0.9280, -0.5230)
    out['bag_long'].append(lathe([(0, -0.0620), (0.0090, -0.0615), (0.0125, -0.0590), (0.0130, 0.0), (0.0125, 0.0590), (0.0090, 0.0615), (0, 0.0620)], 14, 'cap', smooth=True).move(e))
    for x in (-0.0220, 0.0220):
        out['bag_long'].append(tube(np.array([V(x, 0.9360, -0.2480), V(x, 0.9440, -0.2490)]), np.tile([0.0090, 0.0012], (2, 1)), 6, 'plastic', side=(0, 0, 1)))
    for name in ('tyre33', 'tyre33t'):
        for m in out[name]:
            m.move(RA)
    return out


ORIGIN = lambda name: RA if name[:4] == 'tyre' else HT if name[:5] == 'steer' else V()
TURNING = lambda name: name[:4] == 'tyre'
