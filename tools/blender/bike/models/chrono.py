"""A bike against the wind: deep tubes, a frame that hugs a full rear wheel, a
very deep rim in front. The cockpit is that of the first bike: the hands do not
move."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, half_space, lathe, plate, Sweep, unit
from common import BB, FA, HB, HD, HT, R, RA, SD, ST, smoothstep
import frame as F

# --- the lines: the same axes, deeper sections (width, front half, rear half)
F.down_tube = Sweep([F.DT0, F.DT1], [
    [0.0, 0.0330, 0.0250, 0.0300, 3.0, 2.3],
    [0.12, 0.0290, 0.0300, 0.0420, 3.2, 2.3],
    [0.28, 0.0215, 0.0350, 0.0510, 2.8, 2.3],
    [0.6, 0.0190, 0.0360, 0.0540, 2.6, 2.2],
    [1.0, 0.0190, 0.0330, 0.0480, 2.5, 2.2],
], up=F.DT_UP, ends=0.018)
F.head_tube = Sweep([HB - HD * 0.012, HT + HD * 0.018], [
    [0.0, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
    [0.07, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
    [0.45, 0.0176, 0.0325, 0.0560, 2.0, 2.4],
    [0.90, 0.0206, 0.0290, 0.0360, 2.1, 2.6],
    [1.0, 0.0212, 0.0290, 0.0320, 2.1, 2.6],
], up=(0, 0, 1), ends=0.0012)
F.top_tube = Sweep([V(0, 0.7880, 0.390), V(0, 0.7700, 0.130), V(0, 0.7480, -0.140)], [
    [0.0, 0.0195, 0.0225, 0.0290, 2.5, 2.4],
    [0.28, 0.0165, 0.0200, 0.0240, 2.6, 2.4],
    [0.75, 0.0140, 0.0185, 0.0205, 2.6, 2.4],
    [1.0, 0.0140, 0.0180, 0.0230, 2.6, 2.4],
], up=(0, 1, 0))
F.seat_tube = Sweep([BB, F.SEAT_TOP + SD * 0.015], [
    [0.0, 0.0310, 0.0270, 0.0400, 2.2, 3.0],
    [0.19, 0.0175, 0.0260, 0.0560, 2.0, 2.6],
    [0.49, 0.0155, 0.0260, 0.0640, 2.0, 2.4],
    [0.76, 0.0152, 0.0260, 0.0520, 2.0, 2.4],
    [0.97, 0.0152, 0.0255, 0.0400, 2.0, 2.5],
    [1.0, 0.0152, 0.0255, 0.0390, 2.0, 2.5],
], up=(0, 0, 1), ends=0.0014)
F.seat_stay = Sweep([
    V(0.0030, 0.5650, -0.0950), V(0.0205, 0.5520, -0.1450), V(0.0315, 0.5140, -0.2090),
    V(0.0470, 0.4400, -0.3010), V(0.0650, 0.3720, -0.3780), V(0.0736, 0.3440, -0.4060),
], [
    [0.0, 0.0050, 0.0080, 0.0080],
    [0.12, 0.0060, 0.0165, 0.0155, 2.2, 2.6],
    [0.4, 0.0050, 0.0140, 0.0145, 2.1, 2.6],
    [0.8, 0.0048, 0.0100, 0.0105, 2.1, 2.5],
    [1.0, 0.0046, 0.0080, 0.0085, 2.1, 2.4],
], up=(0, 0.75, 0.66), mirror=True, ends=0.0044)
# (deeper towards the front only: the brake lies on their rear face)
F.fork_blade = Sweep([
    HB + HD * -0.030 + V(0.0130), HB + HD * -0.056 + V(0.0282, 0, 0.002),
    V(0.0342, 0.5400, 0.4830), V(0.0428, 0.4300, 0.5440), V(0.0512, 0.3560, 0.5820), V(0.0528, 0.3340, 0.5885),
], [
    [0.0, 0.0090, 0.0210, 0.0215, 2.0, 2.6],
    [0.13, 0.0095, 0.0250, 0.0230, 2.0, 2.8],
    [0.45, 0.0074, 0.0265, 0.0190, 2.0, 2.8],
    [0.85, 0.0058, 0.0175, 0.0125, 2.0, 2.6],
    [1.0, 0.0048, 0.0110, 0.0110, 2.0, 2.4],
], up=(0, 0.42, 0.9), mirror=True, ends=0.0046)
F.seat_post = Sweep([ST + SD * -0.03, BB + SD * 0.7000], [
    [0.0, 0.0126, 0.0215, 0.0330, 2.0, 2.6],
    [0.74, 0.0126, 0.0215, 0.0330, 2.0, 2.6],
    [0.93, 0.0132, 0.0140, 0.0180, 2.1, 2.8],
    [1.0, 0.0140, 0.0088, 0.0090, 2.4, 2.6],
], up=(0, 0, 1))
_joints = F.joints
F.joints = lambda P: _joints(P) + 9 * smoothstep(0.034, 0.006, np.linalg.norm((P - V(0, 0.552, -0.128)) * [0.6, 1, 1], axis=1))

import decals  # noqa: E402
import drivetrain as D  # noqa: E402
import extras as E  # noqa: E402
import saddle as S  # noqa: E402
import cockpit as C  # noqa: E402
import wheels as W  # noqa: E402

FRONT_IN = 0.2360  # where the front rim ends


# --- wheels ------------------------------------------------------------------------
def disc():
    """A lens of carbon from the tyre to the hub; the rim is bonded to it."""
    side = [(0.3174, 0.0112), (0.3163, 0.0135), (0.2960, 0.0148), (0.2680, 0.0143), (0.2622, 0.0141), (0.2612, 0.0135), (0.2600, 0.0141), (0.2250, 0.0147), (0.1400, 0.0160), (0.0700, 0.0173), (0.0320, 0.0192), (0.0212, 0.0222)]
    # (fewer sides inside the groove)
    out = [lathe(side[:6], W.SEG, 'rim', sharp=60 * DEG), *rings(side[5:])]
    out += [m.copy().mirror() for m in out]
    # the hub that comes out on both sides
    out.append(lathe([(0.0098, -0.0712), (0.0104, -0.0708), (0.0104, -0.0262), (0.0212, -0.0240), (0.0212, -0.0215)], 24, 'darkmetal', uv=(4, 6)))
    out.append(lathe([(0.0212, 0.0215), (0.0212, 0.0250), (0.0176, 0.0290), (0.0172, 0.0492), (0.0222, 0.0497), (0.0226, 0.0508), (0.0226, 0.0580), (0.0216, 0.0592), (0.0150, 0.0597), (0.0108, 0.0602), (0.0104, 0.0708), (0.0098, 0.0712)], 24, 'darkmetal', uv=(4, 6)))
    # the patch that closes the way to the valve (it melts away at speed)
    at = lambda r: float(np.interp(-r, [-a for a, _ in side], [b for _, b in side]))
    a = 2.75
    for s in (-1, 1):
        o = lathe([(0.0135, -0.0010), (0.0135, 0.0002), (0.0132, 0.0005), (0, 0.0005)], 22, 'satin', sharp=40 * DEG)
        out.append(aim(o, (s, 0, 0)).move(V(s * at(0.214), 0.214 * math.cos(a), 0.214 * math.sin(a))).extra(1))
    return out


def rings(side):
    """The inner part, with two pale rings let into it (nothing lies on
    anything: they cannot flicker, and turning does not show)."""
    at = lambda r: float(np.interp(-r, [-a for a, _ in side], [b for _, b in side]))
    marks = [(0.2420, 0.2375), (0.2345, 0.2332)]
    edges = sorted({r for m in marks for r in m} | {a for a, _ in side}, reverse=True)
    p = [(r, at(r)) for r in edges]
    m = lathe(p, 60, 'rim', sharp=60 * DEG)
    rad = np.hypot(m.v[:, 1], m.v[:, 2])[m.f].mean(1)
    pale = np.zeros(len(m.f), bool)
    for a, b in marks:
        pale |= (rad < a - 1e-4) & (rad > b + 1e-4) & (np.hypot(m.v[:, 1], m.v[:, 2])[m.f].max(1) < a + 1e-4) & (np.hypot(m.v[:, 1], m.v[:, 2])[m.f].min(1) > b - 1e-4)
    out = []
    for pick, name in ((~pale, 'rim'), (pale, 'bottle')):
        used, f = np.unique(m.f[pick], return_inverse=True)
        out.append(K.Mesh(m.v[used], f.reshape(-1, 3), m.n[used], m.uv[used], None, name))
    K.blank(out[1])
    return out


def front():
    side = [(0.3174, 0.0112), (0.3163, 0.0135), (0.2930, 0.0150), (0.2620, 0.0132), (0.2450, 0.0086), (0.2390, 0.0050)]
    p = side + [(FRONT_IN, 0)] + [(r, -x) for r, x in side[::-1]]
    keep = W.RIM_IN
    W.RIM_IN = FRONT_IN
    s = dict(W.SPEC['front'], n=18, cross=60)
    out = [lathe(p, W.SEG, 'rim', sharp=60 * DEG)] + W.hub('front') + W.spokes(s) + [W.valve(s)]
    W.RIM_IN = keep
    return out


def nodes():
    parts = F.build(0.75)
    body, post, head = parts['frame']
    fork = parts['steer'][0]
    # the line of the paint: the rear triangle and the ends of the fork stay bare
    c, n = F.on_surface(F.frame_field(), V(0, 0.7600, 0.4600))
    fr = decals.apply(body, [
        decals.Print('badge', c, (-1, 0, 0), V(0, 1, 0) - n * n[1], 0.0230, n, turn=0.5, reach=0.02, mat='decal'),
        *decals.both_sides('logo', F.DT0 + F.DT_DIR * 0.335 - F.DT_UP * 0.0080, F.DT_DIR, F.DT_UP, 0.400),
    ])
    fr = [k for m in fr for k in (K.slash(m, V(0, 0.7000, -0.1250), V(0, -0.50, 0.866), [(-0.018, 0.018), (0.0255, 0.0305)]) if m.mat == 'paint' else [m])]
    fixed = fr + [post, head] + S.build(0.9)['frame']
    fork.ex[:] = 1
    K.blank(fork)
    steer = K.slash(fork, decals.SPLIT_FORK, decals.SPLIT_N, [(-0.058, -0.022)])
    bf, bs = E.brakes()
    af, as_ = E.axles()
    lip = K.stack(K.oval(0.0150, 0.0240, 0.0362, 2.0, 2.6, 34), [(0, 0), (0.0022, 0), (0.0034, 0.0012), (0.0036, 0.0022)], ST + SD * 0.0092, (-1, 0, 0), E.SF, 'rubber', caps=(False, False))
    fixed += bf + af + [lip] + E.seat_clamp()[1:] + D.bearing_cups() + D.rear_derailleur() + D.front_derailleur()
    steer += bs + as_ + C.build()['steer']
    rear = disc() + [W.tyre()] + W.rotor(W.SPEC['rear'])
    fr_ = front() + [W.tyre()] + W.rotor(W.SPEC['front'])
    for l, a in ((rear, RA), (fr_, FA)):
        for m in l:
            m.move(a)
    return {'frame': fixed, 'steer': steer, 'wheel_rear': rear, 'wheel_front': fr_}


# (from bike.glb: the cockpit whole, the tyres, the tracks of the brakes)
SHARE = {'steer': ['satin', 'darkmetal', 'metal', 'rubber', 'carbon', 'hood', 'tape', 'plastic', 'screen'], 'wheel_rear': ['tyre', 'metal'], 'wheel_front': ['tyre', 'metal']}
_r, _f = W.SPEC['rear'], W.SPEC['front']
SPECS = {
    'rear': [0, _r['hole'], _r['cross'], *_r['flange'], _r['rotor'], _r['disc']],
    'front': [18, _f['hole'], 60, *_f['flange'], _f['rotor'], _f['disc'], FRONT_IN + 0.004],
}
