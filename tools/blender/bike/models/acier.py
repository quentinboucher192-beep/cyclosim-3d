"""A classic steel bike: slim round tubes in polished lugs, a level top tube, a
raked fork, brakes on silver rims, a leather saddle."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, about, bolt, capsule, circle, curve, cut, cylinder, half_space, lathe, loft, near, pipe, plate, rounded, sleeve_end, smax, solid, stack, sym, tube, union, unit, whole, Sweep
from common import BB, FA, HB, HD, HT, R, RA, SD, ST, join, rot, smoothstep
import frame as F
from classic import P  # (other numbers for the bikes of that file)

# --- the lines
R_TOP, R_DOWN, R_SEAT, R_HEAD = P['r']
LUG = 0.0014  # thickness of the lugs
T_HEAD = HT - HD * 0.0245  # where the top tube meets the head tube
_k = (T_HEAD[1] - P['drop'] - BB[1]) / SD[1]
T_SEAT = BB + SD * _k  # (level, unless it drops)
SEAT_TOP = T_SEAT + SD * 0.0230
D_HEAD = HB + HD * 0.0265
D_DIR = unit(D_HEAD - BB)
D_UP = V(0, D_DIR[2], -D_DIR[1])
T_DIR = unit(T_HEAD - T_SEAT)
DROP_IN, DROP_OUT = 0.0712, 0.0762  # the plates that hold the rear axle
FORK_IN, FORK_OUT = 0.0502, 0.0552

seat_c = lambda s: BB + SD * s

chain_stay = Sweep([
    V(0.0130, 0.2700, -0.0080), V(0.0232, 0.2735, -0.0600), V(0.0290, 0.2810, -0.1250),
    V(0.0420, 0.2965, -0.2180), V(0.0610, 0.3160, -0.3200), V(0.0730, 0.3280, -0.3830),
], [
    [0.0, 0.0105, 0.0112], [0.12, 0.0090, 0.0125], [0.32, 0.0074, 0.0118], [0.60, 0.0082, 0.0090], [0.88, 0.0066, 0.0066], [1.0, 0.0056, 0.0056],
], up=(0, 1, 0), ends=0.001)
SS0 = T_SEAT + V(0.0178, 0.0050, -0.0060)
_end = V(0.0733, 0.3650, -0.3990)
seat_stay = Sweep([SS0, _end] if not P['arch'] else [SS0, 0.65 * SS0 + 0.35 * _end + V(0.0040, 0.35, -0.94) * [1, P['arch'], P['arch']], 0.3 * SS0 + 0.7 * _end - V(0, 0.35, -0.94) * P['arch'] * 0.7, _end], [[0, 0.0070, 0.0070], [0.75, 0.0068, 0.0068], [1, 0.0054, 0.0054]], up=(0, 0.7, 0.7), ends=0.001)

# the fork: straight along the steering axis, then a sweep forwards
AXIS = lambda t: HB - HD * t
FWD = V(0, -HD[2], HD[1])
_off = (FA - HB) @ FWD
_len = -(FA - HB) @ HD
CROWN = 0.0130  # below the head tube: the top of the crown
def blade(kind=''):
    """'' the first one, 'w' with room for fat tyres, 's' straight from the crown."""
    line = [
        AXIS(CROWN + 0.006) + V(0.0268), AXIS(0.10) + V(0.0292), AXIS(0.17) + V(0.0346) + FWD * 0.0004, AXIS(0.235) + V(0.0406) + FWD * 0.0068,
        AXIS(0.295) + V(0.0470) + FWD * 0.0218, AXIS(_len - 0.020) + V(0.0520) + FWD * (_off - 0.0125),
    ]
    if kind == 'w':
        line = [p + V(w) for p, w in zip(line, (0.0055, 0.0055, 0.0050, 0.0040, 0.0025, 0))]
    if kind == 's':
        line = [line[0], 0.5 * (line[0] + line[-1]) + V(0.0010, 0, 0), line[-1]]
    return Sweep(line, [
        [0.0, 0.0088, 0.0142], [0.35, 0.0086, 0.0138], [0.7, 0.0072, 0.0098], [0.955, 0.0058, 0.0066], [0.985, 0.0044, 0.0062], [1.0, 0.0022, 0.0046],
    ], up=(0, 0.3, 0.95), ends=0.001)


fork_blade = blade()
WIDE = 0.0  # how much more room there is under the crown

down_f = cylinder(BB, D_HEAD, R_DOWN)
seat_f = cylinder(BB, SEAT_TOP, R_SEAT)
top_f = cylinder(T_SEAT, T_HEAD, R_TOP)
head_f = cylinder(HB, HT, R_HEAD)
shell_f = cylinder(BB - V(0.0425), BB + V(0.0425), 0.0212)


def frame_field():
    return union(down_f, seat_f, top_f, head_f, shell_f, sym(chain_stay), sym(seat_stay))


def fork_field():
    return sym(fork_blade)


# what the scripts of the first bike read
F.DT0, F.DT_DIR, F.DT_UP = BB, D_DIR, D_UP
F.AXLE_FACE, F.FORK_FACE = DROP_OUT, FORK_OUT
F.frame_field, F.fork_field = frame_field, fork_field
F.CLAMP = BB + SD * 0.695 + V(0, 0.0065, 0)

import cockpit as C  # noqa: E402
import decals  # noqa: E402
import drivetrain as D  # noqa: E402
import extras as E  # noqa: E402
import saddle as S  # noqa: E402
import wheels as W  # noqa: E402

RIM_TRACK = 0.3105  # where the pads press
RIM_X = 0.0098
SPOKES = {
    'rear': dict(flange=(-0.0190, 0.0360), hole=0.0215, n=32, cross=66),
    'front': dict(flange=(-0.0345, 0.0345), hole=0.0185, n=32, cross=66),
}
RIM_IN = 0.2992


# --- lugs -----------------------------------------------------------------------
def lugs():
    out = []
    sl = lambda a, d, L, r: cylinder(a, a + unit(d) * L, r + LUG, ends=0.0001)
    pt = dict(pitch=0.0030, bevel=0.0005)
    # upper head lug: around the head tube, then along the top tube
    f = union(cylinder(HT - HD * 0.050, HT + HD * 0.010, R_HEAD + LUG, ends=0.0001), sl(T_HEAD, -T_DIR, 0.085, R_TOP), k=0.012)
    cuts = [half_space(HD, HT - HD * 0.0006), sleeve_end(T_HEAD, -HD, 0.0205, 0.0125, wide=0.62, reach=0.026), sleeve_end(T_HEAD, -T_DIR, 0.0360, 0.0260, reach=0.022)]
    out.append(solid(f, (-0.026, 0.740, 0.290), (0.026, 0.835, 0.425), 0.0010, 760, 'metal', name='lug_a', symmetric=True, lam=0.02, cuts=[(c, 0.0005) for c in cuts], pitch=0.0034, parts=1))
    # lower head lug
    f = union(cylinder(HB - HD * 0.010, HB + HD * 0.066, R_HEAD + LUG, ends=0.0001), sl(D_HEAD, -D_DIR, 0.092, R_DOWN), k=0.012)
    cuts = [half_space(-HD, HB + HD * 0.0006), sleeve_end(D_HEAD, HD, 0.0215, 0.0125, wide=0.62, reach=0.026), sleeve_end(D_HEAD, -D_DIR, 0.0420, 0.0270, reach=0.024)]
    out.append(solid(f, (-0.026, 0.630, 0.325), (0.026, 0.765, 0.455), 0.0010, 800, 'metal', name='lug_b', symmetric=True, lam=0.02, cuts=[(c, 0.0005) for c in cuts], pitch=0.0034, parts=1))
    # seat lug, with the ears of its bolt behind
    back = V(0, -SD[2], SD[1]) * -1
    ear = BB + SD * (_k + 0.0125) + back * (R_SEAT + 0.0060)
    f = union(cylinder(T_SEAT - SD * 0.055, SEAT_TOP + SD * 0.010, R_SEAT + LUG, ends=0.0001), sl(T_SEAT, T_DIR, 0.085, R_TOP), k=0.012)
    f = union(f, sym(cylinder(ear + V(0.0012), ear + V(0.0100), 0.0058, ends=0.0010)), k=0.005)
    cuts = [half_space(SD, SEAT_TOP), sleeve_end(T_SEAT, -SD, 0.0225, 0.0140, wide=0.62, reach=0.022), sleeve_end(T_SEAT, T_DIR, 0.0350, 0.0260, reach=0.022)]
    out.append(solid(f, (-0.024, 0.735, -0.200), (0.024, 0.840, -0.080), 0.0010, 860, 'metal', name='lug_c', symmetric=True, lam=0.02, cuts=[(c, 0.0005) for c in cuts], pitch=0.0034, parts=1))
    for s in (-1, 1):
        out.append(aim(bolt((0, 0, 0), 0.0042, 0.0026, mat='metal', seg=12), (s, 0, 0)).move(ear + V(s * 0.0098)))
    return out


def shell():
    """The bottom bracket shell and its four sockets, painted like the tubes."""
    f = union(shell_f, cylinder(BB, BB + D_DIR * 0.12, R_DOWN + LUG, ends=0.0001), cylinder(BB, BB + SD * 0.12, R_SEAT + LUG, ends=0.0001), k=0.007)
    st = V(0.0232, 0.2735, -0.0600) - V(0.0130, 0.2700, -0.0080)
    grown = lambda P: sym(chain_stay)(P) - LUG
    f = union(f, grown, k=0.006)
    cs = unit(st)
    cuts = [lambda P: np.abs(P[:, 0]) - 0.0425, sleeve_end(BB, D_DIR, 0.0450, 0.0170, reach=0.022), sleeve_end(BB, SD, 0.0440, 0.0170, reach=0.022),
            lambda P: np.minimum((np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], 1) - V(0.0130, 0.2700, -0.0080)) @ cs - 0.0400, -0.0205 - P[:, 2])]
    return K.blank(solid(f, (-0.0450, 0.2440, -0.0560), (0.0450, 0.3360, 0.0600), 0.0011, 960, 'paint', name='shell', symmetric=True, lam=0.02, cuts=[(c, 0.0005) for c in cuts], pitch=0.0040, parts=1))


def dropouts():
    """Flat ends of forged steel; the stays are brazed into them."""
    out = []
    y, z = RA[1], RA[2]
    # outline (y, z): around the axle, up to the seat stay, forwards to the chain stay
    p = [(y - 0.0170, z - 0.0040), (y - 0.0170, z + 0.0080), (y - 0.0140, z + 0.0290), (y - 0.0010, z + 0.0310), (y + 0.0080, z + 0.0180),
         (y + 0.0200, z + 0.0130), (y + 0.0390, z + 0.0125), (y + 0.0370, z + 0.0000), (y + 0.0170, z - 0.0070), (y + 0.0110, z - 0.0150), (y - 0.0070, z - 0.0150)]
    o = rounded(p, [0.006, 0.02, 0.0035, 0.0035, 0.012, 0.012, 0.0030, 0.0030, 0.012, 0.008, 0.008], 2)
    m = plate(o, DROP_IN + 0.0002, DROP_OUT - 0.0012, mat='metal', bevel=0.0006, sharp=50 * DEG)
    out += [m, m.mirror()]
    end, w = fork_blade.C[-1] * [0, 1, 1], unit(fork_blade.T[-1] * [0, 1, 1])
    n = V(0, -w[2], w[1])
    d = unit((FA - end) * [0, 1, 1])
    s = V(0, -d[2], d[1])
    q = lambda a, b: tuple((FA + d * a + s * b)[1:])
    e = lambda a, b: tuple((end + w * a + n * b)[1:])
    p = [e(-0.0100, -0.0044), e(-0.0100, 0.0044), e(-0.0010, 0.0052), q(-0.0030, 0.0118), q(0.0085, 0.0085), q(0.0108, 0.0), q(0.0085, -0.0085), q(-0.0030, -0.0118), e(-0.0010, -0.0052)]
    m = plate(rounded(p, [0.001, 0.001, 0.010, 0.006, 0.006, 0.005, 0.006, 0.006, 0.010], 2), FORK_IN + 0.0002, FORK_OUT - 0.0012, mat='metal', bevel=0.0006, sharp=50 * DEG)
    return out, [m, m.mirror()]


def tubes():
    n = np.linspace
    out = [
        pipe(BB, D_HEAD, R_DOWN, seg=24, rings=14), pipe(BB, SEAT_TOP - SD * 0.004, R_SEAT, seg=24, rings=13),
        pipe(T_SEAT, T_HEAD, R_TOP, seg=22, rings=13), pipe(HB + HD * 0.004, HT - HD * 0.004, R_HEAD, seg=26, rings=5),
    ]
    cs = loft(chain_stay, n(0.05, 1, 15), 16, 'paint')
    ss = loft(seat_stay, n(0, 1, 11), 14, 'paint')
    # the ends of the stays are plated, like the lugs
    out += [cs, cs.mirror(), ss, ss.mirror()]
    return out


def plated(m, a, d, L, mat='metal', side=1):
    """What lies further than L along d from a becomes metal; the edge is cut
    where it falls."""
    s = (m.v - np.asarray(a, float)) @ unit(d) - L
    m = decals._split(m, np.where(np.abs(s) < 1e-6, 0, s), np.ones(len(m.f), bool))
    s = (m.v - np.asarray(a, float)) @ unit(d) - L
    far = s[m.f].mean(1) > 0
    out = []
    for pick, name in ((~far, m.mat), (far, mat)):
        if pick.any():
            used, f = np.unique(m.f[pick], return_inverse=True)
            out.append(K.Mesh(m.v[used], f.reshape(-1, 3), m.n[used], m.uv[used], m.ex[used], name))
    return out


def stay_caps():
    """The ends of the seat stays on the seat lug: long slanted faces."""
    out = []
    d = unit(seat_stay.C[0] - seat_stay.C[-1])
    f = cylinder(SS0 - d * 0.030, SS0 + d * 0.030, 0.0076, ends=0.0002)
    n = unit(V(1.0, 0.0, 0.0) * 0.50 + d * 0.62)
    c = solid(f, tuple(np.minimum(SS0 - d * 0.03, SS0 + d * 0.035) - 0.012), tuple(np.maximum(SS0 - d * 0.03, SS0 + d * 0.035) + 0.012), 0.0009, 170, 'metal', name='cap', lam=0.02, cuts=[(half_space(n, SS0 + d * 0.0130), 0.0006), (half_space(-d, SS0 - d * 0.0165), 0.0004)], pitch=0.0030)
    out += [c, c.mirror()]
    return out


def bridge():
    """The tube between the seat stays that carries the rear brake."""
    t = np.linspace(0, 1, 400)
    c = seat_stay.C
    q = np.hypot(c[:, 1] - RA[1], c[:, 2] - RA[2])
    i = int(np.argmin(np.abs(q - 0.3560)))
    p = c[i]
    m = pipe(V(-p[0], p[1], p[2]), p, 0.0058, 'paint', 14, 5, up=(0, 1, 0))
    return p * [0, 1, 1], [K.blank(m)]


# --- fork -------------------------------------------------------------------------
def fork():
    ts = np.concatenate([np.linspace(0.02, 0.5, 6), np.linspace(0.56, 0.955, 9), [0.97, 0.985, 0.994, 1]])
    b = loft(fork_blade, ts, 18, 'paint')
    b.ex[:] = 1
    K.blank(b)
    out = []
    end = fork_blade.C[-1]
    for m in plated(b, end, unit(fork_blade.T[-1]), -0.085):
        out += [m, m.mirror()]
    # the crown: a level forging, its sockets end in points on the blades
    top, low = AXIS(CROWN), AXIS(CROWN + 0.0200)
    m = np.stack([V(1, 0, 0), HD, FWD])
    c = AXIS(CROWN + 0.0100)
    f = K.box(c, (0.0350 + WIDE, 0.0100, 0.0128), 0.0020, m)
    f = union(f, cylinder(AXIS(0.0060), AXIS(CROWN + 0.010), 0.0190, ends=0.0008), k=0.004)
    f = union(f, lambda P: sym(fork_blade)(P) - LUG, k=0.006)
    # (hollowed on both sides, under the shoulders)
    dip = capsule(c + V(0, 0, 0) + FWD * 0.0215 - V(0.012), c + FWD * 0.0215 + V(0.012), 0.0100)
    f = cut(f, lambda P: np.minimum(dip(P), dip(P - 2 * ((P - c) @ FWD)[:, None] * FWD)), k=0.003)
    over = lambda P: (R + 0.0075) - np.hypot(P[:, 1] - FA[1], P[:, 2] - FA[2])
    room = lambda P: np.minimum(over(P), 0.0163 + WIDE - np.abs(P[:, 0]))
    a0, d0 = fork_blade.C[4], -HD
    ends = lambda P: sleeve_end(a0, d0, 0.0330, 0.0230, reach=0.030)(np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], 1))
    crown = solid(f, (-0.0420 - WIDE, 0.5650, 0.4000), (0.0420 + WIDE, 0.6860, 0.4900), 0.0011, 1100, 'metal', name='crown', symmetric=True, lam=0.02,
                  cuts=[(half_space(HD, AXIS(0.0075)), 0.0004), (lambda P: np.minimum((P - top) @ HD, np.hypot(P[:, 0], (P - c) @ FWD) - 0.0200), 0.0006), (room, 0.0010), (ends, 0.0005)], pitch=0.0036, parts=1)
    return out + [crown]


def headset():
    """Cups pressed into the head tube, races, the locknut above."""
    g = lambda p, a, d, seg=30: aim(lathe(p, seg, 'metal', sharp=30 * DEG), d, (1, 0, 0)).move(a)
    fixed = [
        g([(0.0190, -0.0004), (0.0208, 0.0002), (0.0214, 0.0012), (0.0214, 0.0044), (0.0198, 0.0058)], HT, HD),
        g([(0.0190, -0.0004), (0.0208, 0.0002), (0.0216, 0.0012), (0.0216, 0.0050), (0.0200, 0.0058)], HB, -HD),
    ]
    steer = [
        # (a knurled race, a washer, a nut with eight flats)
        g([(0.0190, 0.0054), (0.0206, 0.0058), (0.0212, 0.0066), (0.0212, 0.0108), (0.0204, 0.0116), (0.0170, 0.0117)], HT, HD),
        g([(0.0168, 0.0116), (0.0178, 0.0117), (0.0178, 0.0130), (0.0168, 0.0131)], HT, HD, 24),
        g([(0.0174, 0.0130), (0.0182, 0.0134), (0.0182, 0.0196), (0.0170, 0.0210), (0.0140, 0.0218), (0.0113, 0.0214)], HT, HD, 8),
        g([(0.0190, 0.0054), (0.0202, 0.0058), (0.0202, 0.0080)], HB, -HD),
    ]
    return fixed, steer


# --- cockpit -------------------------------------------------------------------------
BAR = V(0, C.BAR_Y, C.BAR_Z)
R_BAR = 0.0119
QUILL = HT + HD * ((C.BAR_Y - 0.0010 - HT[1]) / HD[1])


def stem():
    """A quill stem: a slim upright, an arm, a barrel around the bar."""
    a = Sweep([HT + HD * 0.012, QUILL - HD * 0.001], [[0, 0.0111, 0.0111], [1, 0.0111, 0.0111]], ends=0.001)
    arm = Sweep([QUILL - V(0, 0.0020, 0.004), BAR + V(0, 0, 0.004)], [
        [0.0, 0.0124, 0.0146, 0.0146, 2.4, 2.4], [0.30, 0.0108, 0.0128, 0.0128, 2.4, 2.4], [0.80, 0.0104, 0.0122, 0.0122, 2.4, 2.4], [1.0, 0.0130, 0.0126, 0.0126, 2.3, 2.3]], up=(0, 1, 0), ends=0.004)
    head = cylinder(QUILL - HD * 0.0180, QUILL + HD * 0.0130, 0.0142, ends=0.0030)
    clamp = K.cylinder(BAR - V(0.0205), BAR + V(0.0205), 0.0158, ends=0.0016)
    f = union(union(union(a, head, k=0.006), arm, k=0.012), clamp, k=0.012)
    slit = lambda P: np.minimum(np.minimum(0.0007 - np.abs(P[:, 1] - BAR[1] + 0.0002), P[:, 2] - BAR[2] - 0.0125), 1)
    m = solid(f, (-0.0230, 0.8300, 0.3420), (0.0230, 0.9020, 0.5050), 0.0010, 1100, 'metal', name='quill', symmetric=True, lam=0.025, cuts=[(lambda P: slit(P), 0.0004), (lambda P: 0.0121 - np.hypot(P[:, 1] - BAR[1], P[:, 2] - BAR[2]), 0.0006)], pitch=0.0040, parts=1)
    out = [m]
    # the bolt on top of the quill, the one under the clamp
    out.append(aim(lathe([(0.0086, -0.001), (0.0086, 0.0008), (0.0078, 0.0016), (0.0050, 0.0018)], 18, 'metal', sharp=30 * DEG), HD, (1, 0, 0)).move(QUILL + HD * 0.0130))
    out.append(aim(bolt((0, 0, 0), 0.0050, 0.0010, mat='metal', seg=12), HD).move(QUILL + HD * 0.0146))
    return out


def bar():
    """Thicker in the clamp, a ring engraved on each side, down to the tape."""
    x = np.array([0.0195, 0.0400, 0.0435, 0.0480, 0.0800, 0.1330])
    r = np.array([0.0129, 0.0129, 0.0127, R_BAR, R_BAR, R_BAR])
    m = lathe([(b, a) for a, b in zip(x, r)], 24, 'metal', smooth=True).move(BAR)
    # (its bend begins under the tape: the straight part ends there)
    e = lathe([(0.0115, 0.1240), (0.0138, 0.1246), (0.0150, 0.1260)], 20, 'plastic', sharp=60 * DEG).move(BAR)
    return [m, m.mirror(), e, e.mirror()]


C.FLAT = 2.0
C.TOPS = K.cylinder(BAR - V(0.0205), BAR + V(0.0205), 0.0152, ends=0.0002)  # (what the computer is clamped on: the stem)


def tape_round(s):
    """The tape of the first bike, on a round bar all along."""
    keep = C.smoothstep
    C.smoothstep = lambda a, b, x: np.ones_like(np.asarray(x, float)) if (a, b) == (0.0, 0.042) else keep(a, b, x)
    r, C.TAPE_R = C.TAPE_R, 0.0146
    out = C.tape(s)
    C.smoothstep, C.TAPE_R = keep, r
    return out


def cockpit():
    out = stem() + bar()
    for s in (-1, 1):
        out += tape_round(s) + C.levers(s)
    skin, end, _ = C.hood_shape()
    dense = lambda P: 1 + 5 * smoothstep(0.600, 0.625, P[:, 2])
    hood = C.solid(skin, (0.1760, 0.8280, 0.5000), (0.2260, 0.9260, 0.6520), 0.0010, 1250, 'hood', name='hood', lam=0.02, cuts=[(end, 0.0007), (lambda P: 0.0011 - C.BLADE(P), 0.0005)], pitch=0.0044, dense=dense)
    return out + [hood, hood.copy().mirror()] + C.computer()


# --- saddle: leather stretched between two steel ends --------------------------------
def saddle():
    keep = S.TABLE.copy()
    T = S.TABLE.copy()
    # (the same seat; it is longer in the nose, and its flaps come down lower)
    T[:, 4] = np.interp(T[:, 0], [-0.346, -0.330, -0.290, -0.240, -0.200, -0.150, -0.100, -0.066], [0.0200, 0.0270, 0.0340, 0.0420, 0.0460, 0.0430, 0.0350, 0.0270])
    T[:, 3] = np.interp(T[:, 0], [-0.346, -0.300, -0.250, -0.190, -0.120, -0.066], [0.0040, 0.0110, 0.0150, 0.0120, 0.0075, 0.0060])
    Z = S._Z
    from scipy.interpolate import PchipInterpolator
    w, top, edge, skirt = (PchipInterpolator(T[:, 0], T[:, i])(Z) for i in range(1, 5))
    S._W, S._TOP, S._EDGE, S._SKIRT = w, top, edge, skirt
    al = S.along
    # (hollow underneath, up to 12 mm below the top; its rim stays thick)
    low = lambda P: (al(P[:, 2], S._TOP - S._SKIRT) + np.maximum(al(P[:, 2], S._SKIRT) - 0.0140, 0) * smoothstep(-0.0025, -0.0150, S.outline(P)) - P[:, 1]) * 0.45
    m = solid(S.cover, (-0.0780, 0.9180, -0.3540), (0.0780, 0.9920, -0.0620), 0.0012, 1750, 'saddle', symmetric=True, name='leather', lam=0.03, longest=0.020, cuts=[(low, 0.0008)], pitch=0.0060, parts=1)
    out = [m]
    # rivets: across the back, and three at the nose
    fld = S.cover
    spots = [V(x, 0.985, -0.3330 + 0.18 * x * x / 0.06) for x in (-0.050, -0.030, 0.030, 0.050)] + [V(0, 0.985, -0.3380), V(0, 0.985, -0.0780), V(-0.0130, 0.980, -0.0850), V(0.0130, 0.980, -0.0850)]
    for p in spots:
        g, n = F.on_surface(fld, p)
        out.append(aim(lathe([(0.0046, -0.0004), (0.0042, 0.0006), (0.0026, 0.0013), (0, 0.0015)], 12, 'steel', sharp=70 * DEG), n).move(g))
    # rails of steel wire: one loop from the nose, down along the post, up to the back plate
    sc, y = F.CLAMP, F.CLAMP[1]
    for s in (-1, 1):
        c = curve([V(s * 0.0090, 0.9560, -0.0860), V(s * 0.0130, 0.9490, -0.1120), V(s * 0.0160, y, -0.1580), V(s * 0.0160, y, -0.2430), V(s * 0.0270, 0.9480, -0.2850), V(s * 0.0330, 0.9610, -0.3230)], 18)
        out.append(tube(c, 0.0035, 8, 'metal', side=(1, 0, 0), caps=(False, False)))
        for y0, y1 in ((0.0008, 0.0072), (-0.0072, -0.0008)):
            f = K.common_part(cylinder(V(s * 0.0160, y, sc[2] - 0.0185), V(s * 0.0160, y, sc[2] + 0.0185), 0.0064, ends=0.0016), K.box((s * 0.0160, y + (y0 + y1) / 2, sc[2]), (0.012, (y1 - y0) / 2, 0.03), 0.0006), k=0.0008)
            out.append(solid(f, (s * 0.0160 - 0.0090, y - 0.0090, sc[2] - 0.0200), (s * 0.0160 + 0.0090, y + 0.0090, sc[2] + 0.0200), 0.0009, 110, 'metal', name='cradle', lam=0.01))
    # the plate that stretches the nose, the arch behind
    o = rounded([(-0.0135, -0.0100), (0.0135, -0.0100), (0.0120, 0.0110), (-0.0120, 0.0110)], 0.0030, 2)
    out.append(stack(o, [(-0.0040, 0.0010), (-0.0030, 0), (0.0030, 0)], V(0, 0.9570, -0.0860), V(1, 0, 0), V(0, 0, -1), 'steel', caps=(True, False)))
    a = np.linspace(-1, 1, 11)
    c = np.stack([a * 0.0540, 0.9600 + 0.004 * np.abs(a) ** 3, -0.3300 + 0.0200 * a * a], 1)
    out.append(tube(c, np.tile([0.0050, 0.0012], (11, 1)), 8, 'steel', side=(0, 1, 0)))
    return out


def post():
    """A polished post with flutes, and its head."""
    a, b = SEAT_TOP - SD * 0.02, BB + SD * 0.6900
    m = pipe(a, b, 0.0136, 'metal', 24, 6)
    out = [m, aim(lathe([(0.0137, -0.0010), (0.0150, -0.0004), (0.0150, 0.0040), (0.0137, 0.0060)], 24, 'metal', sharp=30 * DEG), SD, (1, 0, 0)).move(BB + SD * 0.672)]
    out.append(lathe([(0, -0.0182), (0.0086, -0.0182), (0.0097, -0.0171), (0.0097, 0.0171), (0.0086, 0.0182), (0, 0.0182)], 20, 'metal', sharp=30 * DEG).move(F.CLAMP))
    f = union(cylinder(BB + SD * 0.665, BB + SD * 0.690, 0.0136, ends=0.002), cylinder(F.CLAMP - V(0.0150), F.CLAMP + V(0.0150), 0.0100, ends=0.0015), k=0.014)
    out.append(solid(f, (-0.0180, 0.8950, -0.2300), (0.0180, 0.9620, -0.1700), 0.0010, 260, 'metal', name='post_head', symmetric=True, lam=0.02, cuts=[(half_space(-SD, BB + SD * 0.668), 0.0004)], pitch=0.004))
    return out


# --- wheels ----------------------------------------------------------------------------
TYRE_R = 0.0126


def rim():
    # a box of polished alloy, brake tracks on its flanks
    side = [(0.3186, 0.0092), (0.3182, RIM_X + 0.0004), (0.3170, RIM_X), (0.3042, RIM_X), (0.3016, RIM_X - 0.0016), (0.2998, 0.0052)]
    p = side + [(RIM_IN, 0)] + [(r, -x) for r, x in side[::-1]]
    return lathe(p, 96, 'turned', sharp=46 * DEG)


def tyre():
    c = W.FREE - TYRE_R
    P = lambda t: (c + TYRE_R * math.sin(t * DEG), -TYRE_R * math.cos(t * DEG))
    whole_ = [-28, 10, 46, 64, 82, 98, 116, 134, 170, 208]
    m = lathe([P(t) for t in whole_], 96, 'tyre', uv=(35, 1), smooth=True)
    # (the tread is black, the flanks are bare cotton, varnished)
    b = np.abs(m.uv[:, 1] - 0.5)[m.f].mean(1)
    out = []
    lim = (90 - 46) / 236
    for pick, name in ((b < lim, 'tyre'), (b > lim, 'cap')):
        used, f = np.unique(m.f[pick], return_inverse=True)
        out.append(K.Mesh(m.v[used], f.reshape(-1, 3), m.n[used], m.uv[used], None, name))
    return out


def spokes(spec):
    out = []
    n = spec['n'] // 2
    for s, fx in zip((-1, 1), spec['flange']):
        for k in range(n):
            a = (k + (0.5 if s > 0 else 0)) * 2 * math.pi / n
            way = 1 if k % 2 else -1
            h = a + way * spec['cross'] * DEG
            p0 = V(fx + way * 0.0016, spec['hole'] * math.cos(h), spec['hole'] * math.sin(h))
            p1 = V(s * 0.0018, (RIM_IN + 0.003) * math.cos(a), (RIM_IN + 0.003) * math.sin(a))
            d = p1 - p0
            t = np.array([0, 0.5, 1.0])
            out.append(tube(p0 + t[:, None] * d, 0.00095, 4, 'steel', side=np.cross([1, 0, 0], d), caps=(False, False)).extra(1))
            u = d / np.linalg.norm(d)
            out.append(tube(np.stack([p1 - u * 0.0118, p1]), np.array([[0.0014, 0.0014], [0.0020, 0.0020]]), 4, 'metal', side=(1, 0, 0), caps=(False, False)).extra(1))
    return out


def valve():
    r = RIM_IN
    a = 2 * math.pi / 32
    p = [(0.0032, r + 0.002), (0.0030, r - 0.0230), (0.0022, r - 0.0240), (0.0022, r - 0.0285), (0.0010, r - 0.0300), (0, r - 0.0300)]
    return lathe(p[::-1], 8, 'metal', sharp=45 * DEG).extra(1).turn(rot((0, 0, 1), math.pi / 2)).turn(rot((1, 0, 0), a))


def hub(kind):
    s = SPOKES[kind]
    a, b = s['flange']
    h = s['hole'] + 0.0042
    fl = lambda x: [(0.0130, x - 0.0042), (h - 0.0010, x - 0.0014), (h, x - 0.0010), (h, x + 0.0010), (h - 0.0010, x + 0.0014), (0.0130, x + 0.0042)]
    end = DROP_IN if kind == 'rear' else FORK_IN
    p = [(0.0080, -end)] + [(0.0092, -end + 0.0003)] + ([(0.0104, -end + 0.0006), (0.0104, a - 0.0050)] if kind == 'rear' else [(0.0092, -end + 0.0060), (0.0128, -end + 0.0070), (0.0136, a - 0.0060)])
    mid = 0.5 * (a + b)
    p += fl(a) + [(0.0106, a + 0.0120), (0.0102, mid), (0.0106, b - 0.0120)] + fl(b)
    p += [(0.0136, b + 0.0060), (0.0128, end - 0.0070), (0.0092, end - 0.0060), (0.0092, end - 0.0003), (0.0080, end)]
    return [lathe(p, 22, 'metal', uv=(4, 6), sharp=26 * DEG)]


def wheel(kind):
    axle = RA if kind == 'rear' else FA
    own = hub(kind) + spokes(SPOKES[kind]) + [valve()]
    if kind == 'rear':
        own += [rim(), *tyre()]
    return [m.move(axle) for m in own]


# --- all of it ---------------------------------------------------------------------------
def nodes():
    fixed, steer = [], []
    down, seat, top, head, *stays = tubes()
    decals.SPLIT_N = unit(V(0, -1, 0))
    decals.SPLIT_AT = decals.SPLIT_FORK = V(0, -9, 0)
    # the name on the down tube; a light panel on the seat tube and in the head
    mid = BB + D_DIR * 0.345
    fixed += decals.apply(down, decals.both_sides('small', mid, D_DIR, D_UP, 0.262))
    a, b = 0.600 * _k, 0.790 * _k
    ps = [half for half in plated(K.blank(seat), BB, SD, a, 'x')]
    low, rest = ps
    rest.mat = 'paint'
    midp, high = plated(rest, BB, SD, b, 'x')
    high.mat = 'paint'
    fixed += [low, K.ink(midp), high]
    for s in (a - 0.0065, b + 0.0040):
        fixed.append(K.ink(K.band(BB, SEAT_TOP, R_SEAT + 0.0002, s, s + 0.0025, 'paint')))
    fixed.append(K.blank(top))
    c, n = F.on_surface(head_f, HB + (HT - HB) * 0.47 + FWD * 0.05)
    fixed += decals.apply(head, [decals.Print('badge', c, (-1, 0, 0), HD, 0.0235, n, turn=0.35, reach=0.02, mat='decal')])
    ends = [unit(chain_stay.T[-1]), unit(seat_stay.T[-1])]
    for i, st in enumerate(stays):
        k = i // 2
        s = -1 if i % 2 else 1
        S_ = (chain_stay, seat_stay)[k]
        fixed += plated(K.blank(st), S_.C[-1] * [s, 1, 1], ends[k] * [s, 1, 1], (-0.105, -0.070)[k])
    fixed += lugs() + [shell()] + stay_caps()
    dr, df = dropouts()
    at, br = bridge()
    fixed += dr + br
    # brakes
    toward = lambda c, axle: unit((axle - c) * [0, 1, 1])
    d = toward(at, RA)
    out = unit(np.cross(d, V(1, 0, 0)))
    out = out if out[2] < 0 else -out
    bk, j, w = K.rim_brake(at + out * 0.0040, d, out, np.linalg.norm((at - RA)[1:]) - RIM_TRACK, RIM_X, 'brake_r', hang=0.0095)
    fixed += bk
    # its housing: under the top tube, held by three clips, then a wide loop
    under = lambda t, o=0.0: T_HEAD + (T_SEAT - T_HEAD) * t - V(0, R_TOP + 0.0030, 0) + V(o)
    fixed.append(K.cable([under(0.17, 0.004), under(0.35), under(0.6), under(0.80, 0.004), T_SEAT + V(0.0245, -0.0165, 0.0180), T_SEAT + V(0.0315, -0.0200, -0.0300), 0.5 * (T_SEAT + V(0.0350, -0.0350, -0.0700)) + 0.5 * (j + w * 0.062), j + w * 0.022, j - w * 0.002], n=40))
    for t in (0.30, 0.52, 0.74):
        fixed.append(K.band(under(t, 0.0) - T_DIR * 0.0035, under(t, 0.0) + T_DIR * 0.004, 0.0034, 0, 0.0070, 'metal', 10))
        fixed.append(K.band(T_HEAD + (T_SEAT - T_HEAD) * t + V(0, 0, -0.0025), T_HEAD + (T_SEAT - T_HEAD) * t + V(0, 0, 0.01), R_TOP + 0.0006, 0, 0.0050, 'metal', 22))
    fc = AXIS(CROWN + 0.0100)
    d = toward(fc, FA)
    o2 = unit(FWD - d * (FWD @ d))
    bk, j, w = K.rim_brake(fc + o2 * 0.0110, d, o2, np.linalg.norm((fc - FA)[1:]) - RIM_TRACK, RIM_X, 'brake_f', hang=0.002)
    steer += bk
    steer.append(K.cable([V(0.0680, 0.8690, 0.4860), V(0.0600, 0.8590, 0.5120), V(0.0470, 0.8240, 0.5400), j + w * 0.040 + o2 * 0.018, j + w * 0.010, j - w * 0.002], n=26))
    steer.append(K.cable([V(-0.0680, 0.8690, 0.4860), V(-0.0560, 0.8600, 0.5080), V(-0.0220, 0.8380, 0.5080), V(0.0200, 0.8100, 0.4560), V(0.0230, 0.7920, 0.3900), under(0.17, 0.004)], n=30))
    for s in (-1, 1):  # (the housings leave the tape along the bar)
        steer.append(K.cable([V(s * 0.1290, 0.8655, 0.4860), V(s * 0.0950, 0.8655, 0.4850), V(s * 0.0680, 0.8690, 0.4860)], n=6))
    hs, ht = headset()
    fixed += hs
    steer += ht + fork() + df + cockpit()
    # drive side: the same gears; a band holds the front one
    fixed += D.bearing_cups() + D.rear_derailleur() + D.front_derailleur()
    fixed.append(K.band(BB, SEAT_TOP, R_SEAT + 0.0020, 0.1300, 0.1450, 'darkmetal', 24))
    fixed += post() + saddle()
    gap = 0.0380 + 0.0052 + 0.0060 + R_DOWN
    base = BB + D_DIR * 0.205 + D_UP * gap
    b = E.bottle(base, D_DIR, D_UP, 0.0)
    for m in b:
        if m.mat == 'bottle':
            decals.bottle(m, 'bottle1')
        else:
            m.mat = 'plastic'
    fixed += b + K.wire_cage(base, D_DIR, D_UP, gap - R_DOWN)
    fixed += K.skewer(RA, DROP_OUT - 0.0012, lever=(0, 0.55, 0.80))
    steer += K.skewer(FA, FORK_OUT - 0.0012, lever=(0, 0.75, -0.62))
    return {'frame': fixed, 'steer': steer, 'wheel_rear': wheel('rear'), 'wheel_front': wheel('front')}


SHARE = {'steer': ['hood', 'carbon', 'screen']}  # (from bike.glb)
SAME = {'wheel_front': ('wheel_rear', ['turned', 'tyre', 'cap'])}
SPECS = {k: [s['n'], s['hole'], s['cross'], *s['flange'], 0, 0, RIM_IN] for k, s in SPOKES.items()}
