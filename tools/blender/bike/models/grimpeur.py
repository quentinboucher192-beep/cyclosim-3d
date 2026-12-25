"""A bike for the passes: thin tubes, thin dropped stays, shallow rims with
brakes that press on them, few spokes, nothing that is not needed."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, half_space, lathe, near, unit, Sweep
from common import BB, FA, HB, HD, HT, R, RA, SD, rot, smoothstep
import frame as F
from scipy.interpolate import PchipInterpolator

SEAT_TOP = BB + SD * 0.5050
F.SEAT_TOP = SEAT_TOP

F.down_tube = Sweep([F.DT0, F.DT1], [
    [0.0, 0.0320, 0.0215, 0.0215, 3.0, 2.3],
    [0.13, 0.0250, 0.0205, 0.0215, 2.6, 2.3],
    [0.30, 0.0205, 0.0198, 0.0205, 2.15, 2.15],
    [0.7, 0.0196, 0.0196, 0.0204, 2.05, 2.05],
    [1.0, 0.0200, 0.0215, 0.0235, 2.2, 2.1],
], up=F.DT_UP, ends=0.018)
F.head_tube = Sweep([HB - HD * 0.012, HT + HD * 0.018], [
    [0.0, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
    [0.07, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
    [0.45, 0.0184, 0.0275, 0.0270, 2.0, 2.3],
    [0.90, 0.0208, 0.0288, 0.0315, 2.1, 2.6],
    [1.0, 0.0212, 0.0290, 0.0320, 2.1, 2.6],
], up=(0, 0, 1), ends=0.0012)
F.top_tube = Sweep([V(0, 0.7900, 0.390), V(0, 0.7640, 0.130), V(0, 0.7340, -0.136)], [
    [0.0, 0.0185, 0.0175, 0.0190, 2.3, 2.3],
    [0.25, 0.0146, 0.0140, 0.0145, 2.1, 2.1],
    [0.8, 0.0126, 0.0124, 0.0126, 2.05, 2.05],
    [1.0, 0.0126, 0.0124, 0.0126, 2.05, 2.05],
], up=(0, 1, 0))
F.seat_tube = Sweep([BB, SEAT_TOP + SD * 0.015], [
    [0.0, 0.0300, 0.0240, 0.0310, 2.2, 2.8],
    [0.20, 0.0180, 0.0190, 0.0225, 2.0, 2.4],
    [0.45, 0.0162, 0.0165, 0.0170, 2.0, 2.1],
    [0.8, 0.0162, 0.0162, 0.0162, 2.0, 2.0],
    [1.0, 0.0162, 0.0162, 0.0162, 2.0, 2.0],
], up=(0, 0, 1), ends=0.0014)
F.seat_stay = Sweep([
    V(0.0030, 0.6640, -0.1190), V(0.0170, 0.6420, -0.1500), V(0.0262, 0.5700, -0.2110),
    V(0.0440, 0.4620, -0.3010), V(0.0645, 0.3790, -0.3780), V(0.0736, 0.3440, -0.4060),
], [
    [0.0, 0.0046, 0.0056, 0.0056],
    [0.12, 0.0054, 0.0074, 0.0074, 2.0, 2.0],
    [0.4, 0.0044, 0.0060, 0.0060, 2.0, 2.0],
    [0.8, 0.0044, 0.0060, 0.0062, 2.0, 2.0],
    [1.0, 0.0044, 0.0072, 0.0076, 2.0, 2.2],
], up=(0, 0.7, 0.7), mirror=True, ends=0.0040)
F.chain_stay = Sweep([
    V(0.0215, 0.2700, -0.0150), V(0.0272, 0.2745, -0.0800), V(0.0300, 0.2830, -0.1350),
    V(0.0425, 0.2985, -0.2180), V(0.0620, 0.3190, -0.3200), V(0.0722, 0.3310, -0.3900), V(0.0738, 0.3350, -0.4060),
], [
    [0.0, 0.0100, 0.0200, 0.0195],
    [0.18, 0.0062, 0.0150, 0.0148, 2.4, 2.4],
    [0.33, 0.0062, 0.0126, 0.0126, 2.4, 2.4],
    [0.6, 0.0066, 0.0098, 0.0098, 2.2, 2.2],
    [0.88, 0.0054, 0.0082, 0.0082, 2.1, 2.1],
    [1.0, 0.0044, 0.0090, 0.0090, 2.1, 2.1],
], up=(0, 1, 0), mirror=True, ends=0.0044)
F.fork_blade = Sweep([
    HB + HD * -0.030 + V(0.0130), HB + HD * -0.056 + V(0.0276, 0, 0.002),
    V(0.0330, 0.5400, 0.4830), V(0.0420, 0.4300, 0.5440), V(0.0508, 0.3560, 0.5820), V(0.0528, 0.3340, 0.5885),
], [
    [0.0, 0.0090, 0.0180, 0.0200, 2.0, 2.4],
    [0.13, 0.0086, 0.0155, 0.0185, 2.0, 2.4],
    [0.45, 0.0066, 0.0120, 0.0145, 2.0, 2.3],
    [0.85, 0.0052, 0.0086, 0.0098, 2.0, 2.2],
    [1.0, 0.0046, 0.0092, 0.0100, 2.0, 2.2],
], up=(0, 0.42, 0.9), mirror=True, ends=0.0046)
F.dropout = K.sym(K.cylinder(RA + V(0.0712), RA + V(0.0900), 0.0130, ends=0.0016))
F.front_dropout = K.sym(K.cylinder(FA + V(0.0502), FA + V(0.0700), 0.0118, ends=0.0016))
F.AXLE_FACE, F.FORK_FACE = 0.0775, 0.0570
F.frame_cuts[2] = near(half_space(SD, SEAT_TOP), SEAT_TOP, 0.045)


def joints(P):
    d = np.min([np.linalg.norm((P - c) * [0.6, 1, 1], axis=1) - r for c, r in (
        (HB + V(0, 0.010, -0.020), 0.060), (HT + V(0, -0.040, -0.030), 0.050), (SEAT_TOP + V(0, -0.022, 0.008), 0.040), (BB + V(0, 0.010, 0.010), 0.050),
        (BB + V(0, 0.012, -0.046), 0.040), (V(0, 0.6460, -0.1400), 0.026))], 0)
    rim_ = np.hypot(P[:, 1] - BB[1], P[:, 2] - BB[2]) - 0.0265
    k = smoothstep(0.018, 0.006, rim_) * smoothstep(0.018, 0.028, np.abs(P[:, 0]))
    return (1 + 11 * smoothstep(0.030, -0.005, d)) * (1 + 6 * k)


import decals  # noqa: E402
import drivetrain as D  # noqa: E402
import extras as E  # noqa: E402
import saddle as S  # noqa: E402
import cockpit as C  # noqa: E402
import wheels as W  # noqa: E402

RIM_IN, TRACK, RIM_X = 0.2915, 0.3110, 0.0122
SPOKES = {
    'rear': dict(flange=(-0.0190, 0.0360), hole=0.0190, n=20, cross=62),
    'front': dict(flange=(-0.0330, 0.0330), hole=0.0150, n=16, cross=0),  # (straight out)
}


# --- wheels ------------------------------------------------------------------------
def rim():
    """A shallow rim of bare carbon, its two tracks for the brakes."""
    side = [(0.3176, 0.0110), (0.3168, RIM_X), (0.3055, RIM_X), (0.3046, RIM_X + 0.0004), (0.2990, 0.0112), (0.2940, 0.0072)]
    p = side + [(RIM_IN, 0)] + [(r, -x) for r, x in side[::-1]]
    m = K.blank(lathe(p, 104, 'carbon', sharp=50 * DEG))
    # (each material keeps its own triangles)
    q = np.hypot(m.v[:, 1], m.v[:, 2])[m.f]
    track = (q.min(1) > 0.3055 - 1e-5) & (q.max(1) < 0.3168 + 1e-5)
    out = []
    for pick, name in ((~track, 'carbon'), (track, 'satin')):
        used, f = np.unique(m.f[pick], return_inverse=True)
        out.append(K.Mesh(m.v[used], f.reshape(-1, 3), m.n[used], m.uv[used], None, name))
    return out


def hub(kind):
    s = SPOKES[kind]
    a, b = s['flange']
    h = s['hole'] + 0.0036
    end = 0.0712 if kind == 'rear' else 0.0502
    fl = lambda x: [(0.0110, x - 0.0040), (h - 0.0008, x - 0.0012), (h, x), (h - 0.0008, x + 0.0012), (0.0110, x + 0.0040)]
    left = [(0.0090, -end), (0.0100, -end + 0.0006), (0.0100, a - 0.0046)]
    right = [(0.0100, b + 0.0046), (0.0100, end - 0.0006), (0.0090, end)]
    return [lathe(left + fl(a) + [(0.0092, a + 0.0110), (0.0092, b - 0.0110)] + fl(b) + right, 20, 'darkmetal', uv=(4, 6), sharp=32 * DEG)]


def wheel(kind):
    keep, W.RIM_IN = W.RIM_IN, RIM_IN
    out = hub(kind) + W.spokes(SPOKES[kind]) + [W.valve(SPOKES[kind]), W.tyre()]
    W.RIM_IN = keep
    if kind == 'rear':
        out += rim()
    return [m.move(RA if kind == 'rear' else FA) for m in out]


# --- all of it ---------------------------------------------------------------------------
def nodes():
    frame, fork = K.bodies(F, joints, 5900, 2100)
    # the paint ends in a long slant over the seat tube: what is behind and
    # under it is bare carbon
    decals.SPLIT_N = unit(V(0, -0.50, -0.866))
    decals.SPLIT_AT = V(0, 0.5600, -0.0600)
    decals.SPLIT_FORK = V(0, 0.5000, 0.5060)
    c, n = F.on_surface(F.frame_field(), V(0, 0.7600, 0.4600))
    fr = decals.apply(frame, [
        decals.Print('badge', c, (-1, 0, 0), V(0, 1, 0) - n * n[1], 0.0230, n, turn=0.5, reach=0.02, mat='decal'),
        *decals.both_sides('small', F.DT0 + F.DT_DIR * 0.345, F.DT_DIR, F.DT_UP, 0.300),
    ])
    fork.ex[:] = 1
    K.blank(fork)
    fixed = fr + K.round_post(SEAT_TOP, F.CLAMP, 0.0136, 0.0160) + S.build()['frame']
    fixed += D.bearing_cups() + D.rear_derailleur() + D.front_derailleur()
    # no bottle, no cage: only their bolts, flush with the tube
    for t in (0.215, 0.279):
        g, n = F.on_surface(F.frame_field(), F.DT0 + F.DT_DIR * t + F.DT_UP * 0.030)
        fixed.append(aim(K.bolt((0, 0, 0), 0.0042, 0.0014, mat='darkmetal', seg=10), n).move(g))
    # the rear brake, on a small bridge between the stays
    st = F.seat_stay
    q = np.hypot(st.C[:, 1] - RA[1], st.C[:, 2] - RA[2])
    k = int(np.argmin(np.abs(q - 0.3570)))
    p = st.C[k]
    at = p * [0, 1, 1]
    fixed.append(K.blank(K.pipe(V(-p[0], p[1], p[2]), p, 0.0056, 'carbon', 14, 5, up=(0, 1, 0))))
    toward = lambda a, axle: unit((axle - a) * [0, 1, 1])
    d = toward(at, RA)
    out = unit(np.cross(d, V(1, 0, 0)))
    out = out if out[2] < 0 else -out
    bk, j, w = K.rim_brake(at + out * 0.0040, d, out, np.linalg.norm((at - RA)[1:]) - TRACK, RIM_X, 'brake_r', mat='darkmetal', hang=0.0095)
    fixed += bk
    g, n = F.on_surface(F.frame_field(), V(0.0040, 0.7000, -0.1500), 14)
    e = unit(n + V(0, -0.10, 0))
    fixed.append(K.cable([g - e * 0.004, g + e * 0.012, j + w * 0.020, j - w * 0.002], n=16))
    fixed.append(aim(lathe([(0.0048, -0.0060), (0.0048, 0.0014), (0.0040, 0.0034), (0.0025, 0.0044)], 10, 'rubber', sharp=30 * DEG), e).move(g))
    # the front one, on the crown of the fork; its housing comes out of the stem
    fwd = V(0, -HD[2], HD[1])
    fc, n = F.on_surface(F.fork_field(), HB - HD * 0.0150 + fwd * 0.045, 14)
    fc = fc * [0, 1, 1]
    d = toward(fc, FA)
    o2 = unit(fwd - d * (fwd @ d))
    bk, j, w = K.rim_brake(fc + o2 * 0.0020, d, o2, np.linalg.norm((fc - FA)[1:]) - TRACK, RIM_X, 'brake_f', mat='darkmetal', hang=0.0100)
    steer = [fork] + bk
    steer.append(K.cable([V(0.0200, 0.8800, 0.4700), V(0.0205, 0.8600, 0.4860), V(0.0300, 0.8200, 0.5120), j + w * 0.034 + o2 * 0.012, j + w * 0.010, j - w * 0.002], n=22))
    af, as_ = E.axles()
    fixed += af
    steer += as_ + C.build()['steer']
    return {'frame': fixed, 'steer': steer, 'wheel_rear': wheel('rear'), 'wheel_front': wheel('front')}


SHARE = {'frame': ['saddle'], 'steer': ['satin', 'carbon', 'hood', 'tape', 'plastic', 'screen'], 'wheel_rear': ['tyre'], 'wheel_front': ['tyre']}
SAME = {'wheel_front': ('wheel_rear', ['carbon', 'satin'])}
SPECS = {k: [s['n'], s['hole'], s['cross'], *s['flange'], 0, 0, RIM_IN + 0.004] for k, s in SPOKES.items()}
