"""A bike for the tracks: wide tyres with knobs on shorter rims (the same outer
radius), round tubes, a top tube that slopes, room around the wheels, a bag."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, bolt, circle, curve, cylinder, half_space, lathe, loft, near, rounded, smax, solid, stack, union, unit, whole, Sweep
from common import BB, FA, HB, HD, HT, R, RA, SD, rot, smoothstep
import frame as F
from scipy.interpolate import PchipInterpolator

SEAT = 0.4760  # along the seat tube: where it ends
SEAT_TOP = BB + SD * SEAT
F.SEAT_TOP = SEAT_TOP
_room = F.wheel_room
F.wheel_room = lambda axle, radius, half, r=0.008: _room(axle, radius + 0.0040, half + 0.0062, r)

F.down_tube = Sweep([F.DT0, F.DT1], [
    [0.0, 0.0330, 0.0230, 0.0230, 3.0, 2.3],
    [0.13, 0.0275, 0.0235, 0.0250, 2.8, 2.3],
    [0.30, 0.0232, 0.0225, 0.0240, 2.3, 2.3],
    [0.7, 0.0225, 0.0225, 0.0240, 2.2, 2.2],
    [1.0, 0.0220, 0.0240, 0.0260, 2.3, 2.2],
], up=F.DT_UP, ends=0.018)
TT0, TT1 = V(0, 0.7890, 0.390), V(0, 0.7020, -0.128)
F.top_tube = Sweep([TT0, V(0, 0.7480, 0.130), TT1], [
    [0.0, 0.0200, 0.0190, 0.0210, 2.3, 2.3],
    [0.25, 0.0168, 0.0165, 0.0170, 2.1, 2.1],
    [0.8, 0.0150, 0.0150, 0.0152, 2.05, 2.05],
    [1.0, 0.0146, 0.0146, 0.0146, 2.05, 2.05],
], up=(0, 1, 0))
F.seat_tube = Sweep([BB, SEAT_TOP + SD * 0.015], [
    [0.0, 0.0310, 0.0260, 0.0330, 2.2, 3.0],
    [0.20, 0.0195, 0.0205, 0.0260, 2.0, 2.6],
    [0.45, 0.0178, 0.0180, 0.0195, 2.0, 2.2],
    [0.8, 0.0172, 0.0172, 0.0172, 2.0, 2.0],
    [1.0, 0.0172, 0.0172, 0.0172, 2.0, 2.0],
], up=(0, 0, 1), ends=0.0014)
F.seat_stay = Sweep([
    V(0.0030, 0.6320, -0.1120), V(0.0215, 0.6080, -0.1450), V(0.0345, 0.5480, -0.2090),
    V(0.0490, 0.4560, -0.3010), V(0.0655, 0.3780, -0.3780), V(0.0736, 0.3440, -0.4060),
], [
    [0.0, 0.0050, 0.0070, 0.0070],
    [0.12, 0.0064, 0.0100, 0.0100, 2.1, 2.3],
    [0.4, 0.0056, 0.0084, 0.0086, 2.1, 2.3],
    [0.8, 0.0052, 0.0080, 0.0084, 2.1, 2.4],
    [1.0, 0.0046, 0.0080, 0.0085, 2.1, 2.4],
], up=(0, 0.7, 0.7), mirror=True, ends=0.0044)
F.chain_stay = Sweep([
    V(0.0215, 0.2700, -0.0150), V(0.0285, 0.2735, -0.0780), V(0.0345, 0.2820, -0.1350),
    V(0.0460, 0.2985, -0.2180), V(0.0625, 0.3190, -0.3200), V(0.0722, 0.3310, -0.3900), V(0.0738, 0.3350, -0.4060),
], [
    [0.0, 0.0100, 0.0230, 0.0220],
    [0.18, 0.0060, 0.0180, 0.0175, 2.6, 2.6],
    [0.33, 0.0062, 0.0150, 0.0150, 2.6, 2.6],
    [0.6, 0.0072, 0.0125, 0.0125, 2.5, 2.5],
    [0.88, 0.0060, 0.0110, 0.0110, 2.4, 2.4],
    [1.0, 0.0046, 0.0105, 0.0105, 2.2, 2.2],
], up=(0, 1, 0), mirror=True, ends=0.0044)
L = F.CROWN_LOW
F.fork_crown = Sweep([HB + HD * 0.015, HB + HD * (L - 0.03)], [
    [0.0, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
    [0.18, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
    [0.6, 0.0335, 0.0270, 0.0300, 2.3, 2.6],
    [1.0, 0.0360, 0.0240, 0.0270, 2.3, 2.6],
], up=(0, 0, 1), ends=0.0012)
F.crown_room = Sweep([HB + HD * 0.0005, HB + HD * (L - 0.03)], [
    [0.0, 0.0254, 0.0319, 0.0379, 2.1, 2.6],
    [0.5, 0.0344, 0.0279, 0.0309, 2.3, 2.6],
    [1.0, 0.0369, 0.0249, 0.0279, 2.3, 2.6],
], up=(0, 0, 1), ends=0.0003)
F.fork_blade = Sweep([
    HB + HD * -0.030 + V(0.0185), HB + HD * -0.056 + V(0.0350, 0, 0.002),
    V(0.0400, 0.5400, 0.4830), V(0.0452, 0.4300, 0.5440), V(0.0515, 0.3560, 0.5820), V(0.0528, 0.3340, 0.5885),
], [
    [0.0, 0.0090, 0.0180, 0.0200, 2.0, 2.4],
    [0.13, 0.0098, 0.0165, 0.0205, 2.0, 2.4],
    [0.45, 0.0084, 0.0135, 0.0185, 2.0, 2.6],
    [0.85, 0.0064, 0.0100, 0.0125, 2.0, 2.6],
    [1.0, 0.0048, 0.0100, 0.0110, 2.0, 2.4],
], up=(0, 0.42, 0.9), mirror=True, ends=0.0046)
F._GAP = PchipInterpolator([0.556, 0.576, 0.592, 0.602, 0.612, 0.622, 0.632, 0.640], [0.0190, 0.0270, 0.0308, 0.0318, 0.0318, 0.0308, 0.0292, 0.0276])


def arch(P):
    d = np.hypot(P[:, 1] - FA[1], P[:, 2] - FA[2]) - (R + 0.0100)
    return smax(d, np.abs(P[:, 0]) - np.clip(0.0282 + 0.3 * (d + 0.020), 0.0215, 0.0282), 0.014)


F.arch = arch
F.ARCH_END = V(0.0300, 0.6500, 0.4640)
F.frame_cuts[2] = near(half_space(SD, SEAT_TOP), SEAT_TOP, 0.045)


def joints(P):
    d = np.min([np.linalg.norm((P - c) * [0.6, 1, 1], axis=1) - r for c, r in (
        (HB + V(0, 0.010, -0.020), 0.060), (HT + V(0, -0.040, -0.030), 0.050), (SEAT_TOP + V(0, -0.025, 0.008), 0.042), (BB + V(0, 0.010, 0.010), 0.050),
        (BB + V(0, 0.012, -0.046), 0.040), (V(0, 0.6120, -0.1330), 0.026))], 0)
    rim = np.hypot(P[:, 1] - BB[1], P[:, 2] - BB[2]) - 0.0265
    k = smoothstep(0.018, 0.006, rim) * smoothstep(0.018, 0.028, np.abs(P[:, 0]))
    return (1 + 11 * smoothstep(0.030, -0.005, d)) * (1 + 6 * k)


import decals  # noqa: E402
import drivetrain as D  # noqa: E402
import extras as E  # noqa: E402
import saddle as S  # noqa: E402
import cockpit as C  # noqa: E402
import wheels as W  # noqa: E402

RIM_IN = 0.2700
TOP, HIGH = 0.3375, 0.0019  # radius over the knobs, their height
TR = 0.0200


# --- wheels ------------------------------------------------------------------------
def rim():
    side = [(0.3012, 0.0120), (0.2984, 0.0149), (0.2880, 0.0155), (0.2765, 0.0118)]
    return K.blank(lathe(side + [(RIM_IN, 0)] + [(r, -x) for r, x in side[::-1]], 88, 'satin', sharp=60 * DEG))


def tyre():
    c = TOP - HIGH - TR
    a = np.array([-54, -8, 34, 70, 110, 146, 188, 234]) * DEG
    out = [lathe([(c + TR * math.sin(t), -TR * math.cos(t)) for t in a], 80, 'tyre', uv=(35, 1), smooth=True)]
    N = 48
    v, n, f, uv = [], [], [], []
    # angle across, half length along the road, half width, height, lean, step
    rows = [(-14, 0.0074, 0.0035, HIGH, 0.45, 0.0), (14, 0.0074, 0.0035, HIGH, -0.45, 0.5), (-44, 0.0076, 0.0043, 0.0022, 0.0, 0.5), (44, 0.0076, 0.0043, 0.0022, 0.0, 0.0)]
    for deg, l, w, h, lean, step in rows:
        t = (90 + deg) * DEG
        o = V(-math.cos(t), math.sin(t), 0)  # (x, radius)
        s = V(math.sin(t), math.cos(t), 0)
        s = s if s[0] > 0 else -s
        for k in range(N):
            phi = (k + step) * 2 * math.pi / N
            e_r, e_t = V(0, math.cos(phi), math.sin(phi)), V(0, -math.sin(phi), math.cos(phi))
            to = lambda q: V(q[0]) + e_r * q[1]
            up, side = to(o), to(s)
            base = e_r * c + up * (TR - 0.0004)
            # (it follows the bend of the tyre across its width)
            ring = []
            for z, g in ((0.0, 1.14), (h + 0.0004, 0.86)):
                for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    a_, b_ = i * l * g, j * w * g
                    p = base + up * z + side * (b_ + a_ * lean * 0.5) + e_t * a_
                    ring.append(p - up * (b_ * b_ / 2 / TR + a_ * a_ / 2 / 0.336))
            for q in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
                P = np.array([ring[i] for i in q])
                m = unit(np.cross(P[1] - P[0], P[2] - P[0]))
                if m @ (P.mean(0) - base - up * h * 0.3) < 0:
                    P, m = P[::-1], -m
                i0 = len(v)
                v += list(P)
                n += [m] * 4
                uv += [(0.5, 0.5)] * 4
                f += [(i0, i0 + 1, i0 + 2), (i0, i0 + 2, i0 + 3)]
    out.append(K.Mesh(np.array(v), np.array(f), np.array(n), np.array(uv), None, 'tyre'))
    return out


def wheel(kind):
    s = dict(W.SPEC[kind], n=24, cross=62)
    keep, W.RIM_IN = W.RIM_IN, RIM_IN
    out = W.hub(kind) + W.spokes(s) + [W.valve(s)] + W.rotor(s)
    W.RIM_IN = keep
    if kind == 'rear':
        out += [rim(), *tyre()]
    return [m.move(RA if kind == 'rear' else FA) for m in out]


# --- a bag of waxed cloth in the corner under the top tube ---------------------------
def bag():
    tt = lambda z: np.interp(z, F.top_tube.C[::-1, 2], F.top_tube.C[::-1, 1])
    under = 0.0160
    z0, z1 = -0.0050, 0.3060
    top0, top1 = tt(z0) - under, tt(z1) - under
    # its outline (y, z): along the top tube, down behind the head tube, back
    p = np.array([(top0, z0), (top1, z1), (top1 - 0.052, z1 - 0.0080), (top1 - 0.080, z1 - 0.045), (top0 - 0.040, z0 + 0.012)])
    q = np.array(rounded([tuple(a) for a in p], [0.007, 0.007, 0.012, 0.022, 0.018], 5))
    mid = q.mean(0)

    def flat(P):
        """Distance to the outline, negative inside."""
        a = P[:, 1:]
        d, inside = np.full(len(a), 1.0), np.ones(len(a), bool)
        area = np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])
        for i in range(len(q)):
            u, e = a - q[i], q[(i + 1) % len(q)] - q[i]
            t = np.clip(u @ e / (e @ e), 0, 1)
            d = np.minimum(d, np.hypot(u[:, 0] - t * e[0], u[:, 1] - t * e[1]))
            inside &= (e[0] * u[:, 1] - e[1] * u[:, 0]) * np.sign(area) >= 0
        return np.where(inside, -d, d)

    # (full in the middle, sewn thin along its edge)
    half = lambda d: 0.0150 + 0.0095 * np.clip(-d / 0.030, 0, 1) ** 0.6
    f = lambda P: (lambda d: smax(d, (np.abs(P[:, 0]) - half(d)) * 0.93, 0.0100))(flat(P))
    lo, hi = q.min(0), q.max(0)
    out = [solid(f, (-0.0320, lo[0] - 0.010, lo[1] - 0.010), (0.0320, hi[0] + 0.010, hi[1] + 0.010), 0.0016, 640, 'cap', name='bag', symmetric=True, lam=0.03)]
    # the zip on both sides: its band, its teeth, the slider and its cord
    line = lambda t: (np.array([top0 - 0.0130, z0 + 0.020]) * (1 - t) + np.array([top1 - 0.0155, z1 - 0.020]) * t)
    for s in (-1, 1):
        for r, w, o, mat in ((0.0046, 0.0010, 0.0, 'plastic'), (0.0014, 0.0011, 0.0009, 'darkmetal')):
            C_ = []
            for t in np.linspace(0, 1, 9):
                y, z = line(t)
                x = 0.0
                g = np.linspace(0.010, 0.030, 120)
                x = g[np.argmin(np.abs(f(np.stack([g, np.full(120, y), np.full(120, z)], 1))))]
                C_.append(V(s * (x + o), y, z))
            d = unit(C_[-1] - C_[0])
            out.append(K.tube(np.array(C_), np.tile([r, w], (9, 1)), 6, mat, side=np.cross(d, (1, 0, 0))))
        end = C_[-1]
        out.append(K.tube(np.array([end + V(s * 0.0014, 0.0005, -0.001), end + V(s * 0.0020, -0.010, -0.002), end + V(s * 0.0018, -0.024, -0.003)]), np.array([[0.0020, 0.0012], [0.0014, 0.0011], [0.0024, 0.0014]]), 6, 'rubber', side=(0, 0, 1)))
    # straps around the top tube, one around the down tube
    for z in (0.045, 0.150, 0.255):
        i = int(np.argmin(np.abs(F.top_tube.C[:, 2] - z)))
        c, d = F.top_tube.C[i], unit(F.top_tube.T[i])
        d = d if d[2] > 0 else -d
        out.append(K.band(c - d * 0.0090, c + d * 0.01, 0.0186 - 0.0012 * (z < 0.1), 0, 0.0180, 'plastic', 18, 0.0006))
        for s in (-1, 1):
            out.append(K.tube(np.array([c + V(s * 0.0170, -0.004, 0), c + V(s * 0.0176, -0.020, 0), c + V(s * 0.0200, -0.034, 0)]), np.tile([0.0085, 0.0011], (3, 1)), 6, 'plastic', side=d))
    return out


# --- all of it ---------------------------------------------------------------------------
def bolts():
    """Places to carry things: three on each blade of the fork, two under the
    down tube."""
    out, steer = [], []
    ff, gf = F.frame_field(), F.fork_field()
    for y in (0.470, 0.505, 0.540):
        z = np.interp(-y, -F.fork_blade.C[:, 1], F.fork_blade.C[:, 2])
        for s in (-1, 1):
            g, n = F.on_surface(gf, V(s * 0.060, y, z - 0.002), 14)
            steer.append(aim(bolt((0, 0, 0), 0.0040, 0.0016, mat='darkmetal', seg=9, socket=False), n).move(g))
    for t in (0.300, 0.365):
        g, n = F.on_surface(ff, F.DT0 + F.DT_DIR * t - F.DT_UP * 0.030)
        out.append(aim(bolt((0, 0, 0), 0.0042, 0.0016, mat='darkmetal', seg=9, socket=False), n).move(g))
    return out, steer


def nodes():
    frame, fork = K.bodies(F, joints, 4700, 1600)
    decals.SPLIT_AT = decals.SPLIT_FORK = V(0, -9, 0)
    c, n = F.on_surface(F.frame_field(), V(0, 0.7600, 0.4600))
    fr = decals.apply(frame, [
        decals.Print('badge', c, (-1, 0, 0), V(0, 1, 0) - n * n[1], 0.0230, n, turn=0.5, reach=0.02, mat='decal'),
        *decals.both_sides('small', F.DT0 + F.DT_DIR * 0.330, F.DT_DIR, F.DT_UP, 0.330),
    ])
    # two rings of ink low on the seat tube and on the seat stays
    fork.ex[:] = 1
    K.blank(fork)
    blade = unit(F.fork_blade.C[0] * [0, 1, 1] - F.fork_blade.C[-1] * [0, 1, 1])
    steer = K.slash(fork, V(0, 0.4150, 0.5500), blade, [(-0.004, 0.012), (0.0165, 0.0200)])
    bf, bs = E.brakes()
    af, as_ = E.axles()
    fixed = fr + K.round_post(SEAT_TOP, F.CLAMP, 0.0137, 0.0170) + S.build(0.8)['frame'] + bf + af + D.bearing_cups() + D.rear_derailleur() + D.front_derailleur() + bag()
    base = F.DT0 + F.DT_DIR * 0.170 + F.DT_UP * 0.0660
    b = E.bottle(base, F.DT_DIR, F.DT_UP, -0.012)
    for m in b:
        if m.mat == 'bottle':
            decals.bottle(m, 'bottle1')
        else:
            m.mat = 'plastic'
    fixed += b + E.cage(base, F.DT_DIR, F.DT_UP)
    x, y = bolts()
    fixed += x
    steer += bs + as_ + y + C.build()['steer']
    return {'frame': fixed, 'steer': steer, 'wheel_rear': wheel('rear'), 'wheel_front': wheel('front')}


SHARE = {'steer': ['satin', 'metal', 'rubber', 'carbon', 'hood', 'tape', 'plastic', 'screen'], 'wheel_rear': ['metal'], 'wheel_front': ['metal']}
SAME = {'wheel_front': ('wheel_rear', ['satin', 'tyre'])}
SPECS = {k: [24, s['hole'], 62, *s['flange'], s['rotor'], s['disc'], RIM_IN + 0.004] for k, s in W.SPEC.items()}
