"""What the bikes against the clock share: a full wheel, a very deep rim, bars for
the forearms, bottles between them and behind the saddle; and for the track: one
cog, hubs without a brake, a cockpit without levers. Nodes that a bike asks for
by their name, as in kit.py."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, common_part, cut, half_space, lathe, plate, solid, tube, union, unit, Sweep
from common import BB, CHAIN_X, FA, HD, HT, PITCH, RA, RING_X, SD
from solids import circle
import frame as F
import cockpit as C
import decals
import drivetrain as D
import extras as E
import wheels as W

SF = V(0, -SD[2], SD[1])
RIM80 = 0.2360
RING, COG = 51, 17


# --- wheels -------------------------------------------------------------------------
def disc():
    """A lens of carbon from the tyre to the hub, a pale ring let into it."""
    side = [(0.3174, 0.0112), (0.3163, 0.0135), (0.2960, 0.0148), (0.2680, 0.0143), (0.2622, 0.0141), (0.2612, 0.0135), (0.2600, 0.0141), (0.2250, 0.0147), (0.1400, 0.0160), (0.0700, 0.0173), (0.0320, 0.0192), (0.0212, 0.0222)]
    at = lambda r: float(np.interp(-r, [-a for a, _ in side], [b for _, b in side]))
    out = [lathe(side[:6], 96, 'rim', sharp=60 * DEG)]
    marks = [(0.2425, 0.2370)]
    edges = sorted({r for m in marks for r in m} | {a for a, _ in side[5:]}, reverse=True)
    m = lathe([(r, at(r)) for r in edges], 60, 'rim', sharp=60 * DEG)
    q = np.hypot(m.v[:, 1], m.v[:, 2])[m.f]
    pale = np.zeros(len(m.f), bool)
    for a, b in marks:
        pale |= (q.max(1) < a + 1e-4) & (q.min(1) > b - 1e-4)
    for pick, name in ((~pale, 'rim'), (pale, 'bottle')):
        used, f = np.unique(m.f[pick], return_inverse=True)
        out.append(K.Mesh(m.v[used], f.reshape(-1, 3), m.n[used], m.uv[used], None, name))
    K.blank(out[-1])
    # the patch that closes the way to the valve (it melts away at speed)
    o = lathe([(0.0135, -0.0010), (0.0135, 0.0002), (0.0132, 0.0005), (0, 0.0005)], 18, 'satin', sharp=40 * DEG)
    out.append(aim(o, (1, 0, 0)).move(V(at(0.214), 0.214 * math.cos(2.75), 0.214 * math.sin(2.75))).extra(1))
    return out + [m.copy().mirror() for m in out]


def rim80():
    side = [(0.3174, 0.0112), (0.3163, 0.0135), (0.2930, 0.0150), (0.2620, 0.0132), (0.2450, 0.0086), (0.2390, 0.0050)]
    return [lathe(side + [(RIM80, 0)] + [(r, -x) for r, x in side[::-1]], 96, 'rim', sharp=60 * DEG)]


def hub(kind, end, brake=True):
    """Hub, blades and valve of a wheel whose rim ends there."""
    keep, W.RIM_IN = W.RIM_IN, end
    s = dict(W.SPEC[kind])
    if end == RIM80:
        s.update(n=18, cross=60)
    out = W.hub(kind) + W.spokes(s) + [W.valve(s)] + ([m for m in W.rotor(s) if m.mat == 'darkmetal'] if brake else [])
    W.RIM_IN = keep
    return out


def disc_hub(kind, brake=True):
    """What comes out of a full wheel on both sides."""
    if kind == 'rear':
        out = [lathe([(0.0098, -0.0712), (0.0104, -0.0708), (0.0104, -0.0262), (0.0212, -0.0240), (0.0212, -0.0215)], 22, 'darkmetal', uv=(4, 6)),
               lathe([(0.0212, 0.0215), (0.0212, 0.0250), (0.0176, 0.0290), (0.0172, 0.0492), (0.0222, 0.0497), (0.0226, 0.0508), (0.0226, 0.0580), (0.0216, 0.0592), (0.0150, 0.0597), (0.0108, 0.0602), (0.0104, 0.0708), (0.0098, 0.0712)], 22, 'darkmetal', uv=(4, 6))]
    else:
        half = [(0.0212, 0.0215), (0.0212, 0.0250), (0.0176, 0.0290), (0.0120, 0.0330), (0.0104, 0.0350), (0.0104, 0.0496), (0.0098, 0.0500)]
        a = lathe(half, 22, 'darkmetal', uv=(4, 6))
        out = [a, a.copy().mirror()]
    return out + ([m for m in W.rotor(W.SPEC[kind]) if m.mat == 'darkmetal'] if brake else [])


# --- one cog ------------------------------------------------------------------------
def one_speed():
    """The straight way of a chain around two sprockets: the data the app needs, and
    where a gap between teeth is on each of them. (51 and 17 teeth close on a
    hundred links with nothing left over)"""
    ring, cog = np.array([BB[2], BB[1]]), np.array([RA[2], RA[1]])
    path, total = D._belt([(ring, D.belt(RING), -1), (cog, D.belt(COG), -1)])
    links = 2 * round(total / PITCH / 2)
    assert abs(total / PITCH - links) < 0.02, total / PITCH
    pitch = total / links
    keep, D.PATH = D.PATH, path
    ph = D._gap_phase(BB, 0), D._gap_phase(RA, 2)
    D.PATH = keep
    return {
        'links': links, 'pitch': pitch, 'x': (CHAIN_X + RING_X) / 2, 'ring': RING, 'cog': COG, 'jockey': 12,
        'path': [[*g['arc'], g['len']] if 'arc' in g else [*g['line'], g['len']] for g in path],
    }, ph


CHAIN, PHASE = one_speed()


def crank():
    """One ring on the arms of the first bike."""
    bolts = [18 * DEG + k * 72 * DEG for k in range(5)]
    x = RING_X
    polar = D.polar
    a = np.arange(70) / 70 * 2 * math.pi
    d = np.min([np.abs((a - b + math.pi) % (2 * math.pi) - math.pi) for b in bolts], 0)
    k = np.clip(1 - d / 0.27, 0, 1)
    r = 0.0795 + (0.0490 - 0.0795) * k * k * (3 - 2 * k)
    out = [plate(D.teeth(RING, PHASE[0], D.SEAT), x - 0.0010, x + 0.0010, [circle(0.0880, 52)], 'metal', uv=polar)]
    out.append(lathe([(0.0915, x + 0.0022), (0.0800, x + 0.0022), (0.0800, x - 0.0024), (0.0812, x - 0.0034), (0.0885, x - 0.0034), (0.0942, x - 0.0020), (0.0942, x - 0.0009)], 52, 'darkmetal', uv=(6, 4), sharp=28 * DEG))
    out.append(plate(circle(0.0830, 48), x - 0.0014, x + 0.0014, [np.stack([r * np.cos(a), r * np.sin(a)], 1)], 'darkmetal', uv=polar))
    for b in bolts:
        c, s = math.cos(b) * 0.0550, math.sin(b) * 0.0550
        out.append(K.bolt((x - 0.0068, c, s), 0.0050, 0.0022, (-1, 0, 0), 'metal', 12))
        out.append(lathe([(0.0050, x + 0.0040), (0.0050, x - 0.0010)], 8, 'darkmetal').move((0, c, s)))
        out.append(aim(lathe([(0.0050, 0), (0.0044, 0.0008), (0, 0.0008)], 8, 'metal', sharp=30 * DEG), (1, 0, 0)).move((x + 0.0040, c, s)))
    return [m.move(BB) for m in out + D.crank_arms(bolts, 0.8)]


def cog():
    x = CHAIN_X
    m = plate(D.teeth(COG, PHASE[1], D.SEAT), x - 0.0011, x + 0.0011, [circle(0.0190, 30)], 'metal', sharp=30 * DEG)
    m.uv = np.tile([PHASE[1], float(COG)], (len(m.v), 1))
    m.ex[:] = 0.19
    # its carrier and the lock ring that holds it
    out = [m, lathe([(0.0212, x + 0.0100), (0.0212, x + 0.0011), (0.0196, x + 0.0011)], 26, 'darkmetal', sharp=30 * DEG, uv=(4, 4)),
           lathe([(0.0110, x - 0.0050), (0.0196, x - 0.0050), (0.0204, x - 0.0042), (0.0204, x - 0.0011)], 26, 'darkmetal', sharp=30 * DEG, uv=(4, 4))]
    return [k.move(RA) for k in out]


def cups():
    """Bearings, and the nuts of the rear axle with their washers."""
    out = D.bearing_cups()
    for s in (-1, 1):
        c = RA + V(s * F.AXLE_FACE)
        out.append(aim(lathe([(0.0118, -0.0010), (0.0118, 0.0012), (0.0110, 0.0018), (0.0088, 0.0018)], 20, 'metal', sharp=30 * DEG), (s, 0, 0)).move(c))
        out.append(aim(lathe([(0.0088, 0.0016), (0.0088, 0.0086), (0.0078, 0.0096), (0.0052, 0.0098)], 6, 'darkmetal', sharp=20 * DEG), (s, 0, 0)).move(c))
        out.append(aim(lathe([(0.0052, 0.0090), (0.0052, 0.0124), (0.0044, 0.0132), (0, 0.0132)], 10, 'metal', sharp=30 * DEG), (s, 0, 0)).move(c))
    return out


def track_cockpit():
    """All that steers but the bar, its tape and the levers: the hoods are plain
    grips, no hose, no caliper."""
    out = C.spacers()
    body, _ = C.stem()
    for d in (0.0085, 0.0200):
        p, n = F.on_surface(body, C.TOP + HD * d - C.FWD * 0.0300)
        out.append(aim(K.bolt((0, 0, 0), 0.0036, 0.0012, mat='darkmetal', seg=12), n).move(p))
    out.append(aim(lathe([(0.0154, 0.0270), (0.0154, 0.0288), (0.0142, 0.0298), (0.0052, 0.0300), (0.0048, 0.0282), (0, 0.0282)], 24, 'darkmetal', sharp=30 * DEG), HD, (1, 0, 0)).move(C.TOP))
    for s in (-1, 1):
        out += [m for m in C.tape(s) if m.mat != 'tape']
    out += [m for m in C.computer(0.8) if m.mat != 'screen']
    x = 0.2050
    skin, end, _ = C.hood_shape()
    body = Sweep([V(x - 0.001, 0.8500, 0.5440), V(x, 0.8725, 0.5675), V(x, 0.8790, 0.5900), V(x - 0.0005, 0.8860, 0.6130), V(x - 0.0015, 0.8960, 0.6320)], [
        [0.0, 0.0165, 0.0190, 0.0190, 2.2, 2.2], [0.22, 0.0170, 0.0205, 0.0215, 2.5, 2.3], [0.42, 0.0158, 0.0195, 0.0215, 2.6, 2.3], [0.68, 0.0150, 0.0175, 0.0205, 2.5, 2.3], [1.0, 0.0132, 0.0130, 0.0155, 2.2, 2.2]], up=(0, 1, 0), ends=0.0110)
    heel = lambda P: np.where(P[:, 2] < 0.5700, skin(P), 1.0)
    grip = solid(union(body, heel, k=0.006), (0.1760, 0.8280, 0.5000), (0.2260, 0.9260, 0.6620), 0.0010, 760, 'hood', name='grip', lam=0.02, cuts=[(end, 0.0007)], pitch=0.0044)
    out += [grip, grip.copy().mirror()]
    return out + E.axles()[1]


# --- bars for the forearms ------------------------------------------------------------
Y, Z = C.BAR_Y, C.BAR_Z


def rests(cx, cy, cz, half=0.0430, long=0.0420, tilt=0.0, name='rest'):
    """A cupped plate for the left forearm and the pad in it."""
    up = V(0, math.cos(tilt), math.sin(tilt))
    d = V(0, -math.sin(tilt), math.cos(tilt))
    c = V(cx, cy, cz)
    bow = lambda P: ((P - c) @ up) - 2.6 * np.abs(P[:, 0] - cx) ** 1.9

    def slab(t, a, b, g):
        def f(P):
            u, w = np.abs(P[:, 0] - cx), np.abs((P - c) @ d)
            q = np.hypot(np.maximum(u - half + g, 0), np.maximum(w - long + g, 0)) - g + t
            return K.smax(q, np.abs(bow(P) - (a + b) / 2) - (b - a) / 2, 0.0022)
        return f

    lo, hi = c - [half + 0.004, 0.012, long + 0.006], c + [half + 0.004, 0.030, long + 0.006]
    return [solid(slab(0.0, 0.0, 0.0034, 0.022), tuple(lo), tuple(hi), 0.0010, 170, 'satin', name=name + '_a', lam=0.012),
            solid(slab(0.0022, 0.0030, 0.0108, 0.020), tuple(lo), tuple(hi), 0.0010, 190, 'plastic', name=name + '_b', lam=0.012)]


def horn(pts, r=0.0112, grip=0.105, seg=10):
    """A tube for the forearm that ends in a grip: the tube, its tape, its plug."""
    P = K.curve([V(*p) for p in pts], 20)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    k = int(np.argmin(np.abs(L - (L[-1] - grip))))
    d = unit(P[-1] - P[-2])
    bare, wrap = P[:k + 1], P[k:]
    out = [tube(bare, r, seg, 'satin', caps=(True, False)), tube(wrap, r + 0.0024, seg, 'plastic', caps=(True, False))]
    out.append(aim(lathe([(r + 0.0024, -0.0002), (r + 0.0026, 0.0020), (r + 0.0010, 0.0050), (0, 0.0062)], seg, 'darkmetal', sharp=40 * DEG), d).move(P[-1]))
    return out


def both(parts):
    return parts + [m.copy().mirror() for m in parts]


def pair():
    """Two tubes on clamps over the tops, high grips at their ends. (hands on the
    tops take what is beyond 65 mm from the middle, from z 0.42 to 0.53: the
    clamps are inside of that, the rests behind)"""
    x = 0.0500
    out = horn([(0.0560, 0.9160, 0.3420), (0.0530, 0.9165, 0.4100), (0.0500, 0.9170, 0.5200), (0.0485, 0.9180, 0.6200), (0.0475, 0.9200, 0.6900), (0.0467, 0.9430, 0.7450), (0.0460, 0.9800, 0.7680)])
    leg = union(Sweep([V(x, Y - 0.0140, Z), V(x + 0.0008, 0.9160, Z - 0.010)], [[0, 0.0095, 0.0200, 0.0200, 2.6, 2.6], [0.45, 0.0080, 0.0150, 0.0150, 2.6, 2.6], [1, 0.0095, 0.0185, 0.0185, 2.6, 2.6]], up=(0, 0, 1), ends=0.003),
                Sweep([V(x - 0.0110, Y, Z), V(x + 0.0110, Y, Z)], [[0, 0.0245, 0.0135, 0.0135, 2.4, 2.4], [1, 0.0245, 0.0135, 0.0135, 2.4, 2.4]], side=(0, 0, 1), up=(0, 1, 0), ends=0.002), k=0.006)
    leg = union(leg, Sweep([V(0.0517, 0.9168, Z - 0.029), V(0.0503, 0.9170, Z + 0.010)], [[0, 0.0135, 0.0135], [1, 0.0135, 0.0135]], up=(0, 1, 0), ends=0.002), k=0.004)
    out.append(solid(leg, (0.030, 0.8580, 0.4400), (0.075, 0.9360, 0.5200), 0.0010, 300, 'satin', name='leg', lam=0.015))
    # the rest, on its post beside the tube
    out.append(K.pipe(V(0.0820, 0.9080, 0.3740), V(0.0850, 0.9360, 0.3720), 0.0088, 'satin', 12, 2))
    out.append(K.pipe(V(0.0540, 0.9160, 0.3740), V(0.0890, 0.9160, 0.3740), 0.0080, 'satin', 10, 2))
    return [K.blank(m) if m.mat == 'satin' else m for m in both(out + rests(0.0860, 0.9350, 0.3680, half=0.0410, long=0.0400))]


def mast():
    """One column in front of the stem that opens in two troughs."""
    col = Sweep([V(0, 0.8740, 0.4300), V(0, 0.9000, 0.4340), V(0, 0.9220, 0.4380)], [[0, 0.0150, 0.0300, 0.0300, 2.6, 2.4], [0.5, 0.0120, 0.0260, 0.0280, 2.6, 2.4], [1, 0.0200, 0.0240, 0.0300, 2.6, 2.4]], up=(0, 0, 1), ends=0.004)
    wing = Sweep([V(0.0000, 0.9230, 0.4320), V(0.0280, 0.9250, 0.4300), V(0.0500, 0.9280, 0.4260)], [[0, 0.0310, 0.0080, 0.0085, 2.6, 2.6], [1, 0.0300, 0.0070, 0.0070, 2.6, 2.6]], side=(0, 0, 1), up=(0, 1, 0), mirror=True, ends=0.003)
    arm = Sweep([V(0.0640, 0.9260, 0.3250), V(0.0610, 0.9270, 0.3850), V(0.0500, 0.9290, 0.4250), V(0.0480, 0.9340, 0.5500), V(0.0460, 0.9450, 0.6500), V(0.0450, 0.9660, 0.7150), V(0.0440, 0.9900, 0.7450)], [
        [0, 0.0330, 0.0120, 0.0080, 3.0, 2.4], [0.13, 0.0330, 0.0120, 0.0100, 3.0, 2.4], [0.235, 0.0135, 0.0095, 0.0110, 2.4, 2.3], [0.5, 0.0125, 0.0100, 0.0115, 2.2, 2.2], [0.75, 0.0120, 0.0110, 0.0115, 2.1, 2.1], [1, 0.0126, 0.0126, 0.0126, 2, 2]], up=(0, 1, 0), mirror=True, ends=0.006)
    a, b = V(0.0640, 0.9750, 0.2900), V(0.0595, 0.9780, 0.3950)
    hollow = K.capsule(a, b, 0.0440, 0.0440)
    f = union(union(col, wing, k=0.014), arm, k=0.010)
    f = cut(f, lambda P: hollow(np.abs(P) * [1, 0, 0] + P * [0, 1, 1]), k=0.003)
    m = solid(f, (-0.1050, 0.8650, 0.3100), (0.1050, 1.0050, 0.7650), 0.0014, 1500, 'satin', name='mast', symmetric=True, lam=0.02, longest=0.03)
    # grips and their plugs
    P = K.curve([V(0.0452, 0.9620, 0.7090), V(0.0446, 0.9755, 0.7275), V(0.0440, 0.9900, 0.7450), V(0.0438, 1.0000, 0.7565)], 8)
    out = [tube(P, 0.0146, 12, 'plastic', caps=(True, False)), aim(lathe([(0.0146, -0.0002), (0.0148, 0.0020), (0.0130, 0.0050), (0, 0.0062)], 12, 'darkmetal', sharp=40 * DEG), unit(P[-1] - P[-2])).move(P[-1])]
    # a pad along the hollow
    pad = common_part(K.capsule(a, b, 0.0452, 0.0452), lambda P: -K.capsule(a, b, 0.0400, 0.0400)(P), k=0.0015)
    pad = common_part(pad, Sweep([V(0.0638, 0.9330, 0.3360), V(0.0625, 0.9340, 0.3650), V(0.0608, 0.9350, 0.3960)], [[0, 0.0280, 0.0300, 0.0300, 4, 4], [1, 0.0250, 0.0300, 0.0300, 4, 4]], up=(0, 1, 0), ends=0.004), k=0.002)
    out.append(solid(pad, (0.0300, 0.9150, 0.3200), (0.0980, 0.9600, 0.4150), 0.0011, 260, 'plastic', name='pad', lam=0.012))
    return [K.blank(m)] + both(out)


# --- drinks -----------------------------------------------------------------------------
def drink():
    """A bottle that lies between the forearms, on a tray, with its straw."""
    d = unit(V(0, 0.10, 1.0))
    b = V(0, 0.9330, 0.3020)
    out = E.bottle(b, d, V(0, d[2], -d[1]), -0.012)
    decals.bottle(out[0], 'bottle2')
    out += E.cage(b, d, V(0, d[2], -d[1]))
    c = b + d * 0.060 - V(0, 0.0400, 0)
    out.append(tube(np.array([c, V(0, 0.8860, 0.3900), V(0, 0.8850, 0.4300)]), np.array([[0.0140, 0.0035], [0.0140, 0.0040], [0.0150, 0.0040]]), 8, 'carbon', side=(1, 0, 0)))
    return out


def tail():
    """Two bottles behind the saddle, on a small wing held by the rails."""
    out = []
    d = unit(V(0, 0.93, -0.37))
    back = V(0, -d[2], d[1]) * -1.0
    for s in (-1, 1):
        b = V(s * 0.0440, 0.8220, -0.3340)
        k = E.bottle(b, d, -back, -0.012)
        decals.bottle(k[0], 'bottle1' if s < 0 else 'bottle2')
        out += k + E.cage(b, d, -back)
    c = V(0, 0.8220, -0.3340) + d * 0.052 + V(0, 0.0, 0.0405)
    plate_ = Sweep([c + V(-0.0560), c + V(0.0560)], [[0, 0.0420, 0.0035, 0.0035, 3, 3], [0.5, 0.0360, 0.0045, 0.0045, 3, 3], [1, 0.0420, 0.0035, 0.0035, 3, 3]], side=tuple(d), up=(0, -d[2], d[1]), ends=0.002)
    arm = Sweep([c + V(0, 0, -0.002), V(0, 0.9080, -0.2960), V(0, 0.9340, -0.2560)], [[0, 0.0180, 0.0080, 0.0080, 3, 3], [0.6, 0.0160, 0.0085, 0.0085, 3, 3], [1, 0.0250, 0.0055, 0.0045, 3, 3]], side=(1, 0, 0), up=(0, 0.8, 0.6), ends=0.002)
    out.append(solid(union(plate_, arm, k=0.008), (-0.0620, 0.8100, -0.4000), (0.0620, 0.9450, -0.2300), 0.0012, 320, 'carbon', name='wing', symmetric=True, lam=0.02))
    return out


def nodes():
    out = {'disc': disc(), 'rim80': rim80()}
    for k in ('rear', 'front'):
        out[f'hub80_{k}'] = hub(k, RIM80)
    out['dhub_rear'] = disc_hub('rear')
    out['tdhub_rear'], out['tdhub_front'] = disc_hub('rear', False), disc_hub('front', False)
    out['thub50_front'], out['thub80_front'] = hub('front', 0.2665, False), hub('front', RIM80, False)
    for name, l in out.items():
        for m in l:
            m.move(ORIGIN(name))
    out['crank1'], out['cog1'] = crank(), cog()
    # (what the wheels of the derailleur become: nothing one could see)
    out['dot'] = [lathe([(0, 0), (0.00005, 0.00005), (0, 0.0001)], 3, 'darkmetal')]
    out['cups'] = cups()
    out['steer_track'] = track_cockpit()
    out['steer_pair'], out['steer_mast'], out['steer_drink'] = pair(), mast(), drink()
    out['tail2'] = tail()
    return out


ORIGIN = lambda name: BB if name == 'crank1' else HT if name[:5] == 'steer' else FA if name.endswith('_front') else RA if name in ('disc', 'rim80', 'cog1') or name.endswith('_rear') else V()
TURNING = lambda name: name in ('disc', 'rim80', 'cog1', 'crank1', 'dot') or 'hub' in name
