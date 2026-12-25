"""What the old bikes share: three forks, a bar on a quill, levers and their
cables, wheels, a leather saddle, the gear, and what they carried. Nodes that a
bike asks for by their name (see classic.py), as in kit.py."""
import math

import numpy as np

import frame
F0 = frame.AXLE_FACE
import acier as A  # (first: it changes the frame that the others read)
import classic as Q
import parts as K
from parts import DEG, V, aim, cylinder, lathe, pipe, solid, tube, union, unit, Sweep
from common import BB, FA, HB, HD, HT, RA, SD, join
import cockpit as C
import decals
import drivetrain as D
import extras as E
import frame as F
import wheels as W
from kit_road import at_wheel, bag, guard, hoop, lamp, rods

SF = V(0, -SD[2], SD[1])
both = lambda l: l + [m.copy().mirror() for m in l]
CONTEXT = lambda: A.tubes()
toward = lambda c, axle: unit((axle - c) * [0, 1, 1])


# --- forks and their brakes -----------------------------------------------------------
def with_fork(kind, make):
    keep = A.fork_blade, A.WIDE
    if kind:
        A.fork_blade, A.WIDE = A.blade(kind), 0.0055 if kind == 'w' else 0.0
    out = make()
    A.fork_blade, A.WIDE = keep
    return out


def fork():
    return A.fork() + A.dropouts()[1] + A.headset()[1] + K.skewer(FA, A.FORK_OUT - 0.0012, lever=(0, 0.75, -0.62))


FC = A.AXIS(A.CROWN + 0.0100)
_d = toward(FC, FA)
_o = unit(A.FWD - _d * (A.FWD @ _d))


def brake(kind):
    track, x = Q.TRACK[kind]
    return K.rim_brake(FC + _o * 0.0110, _d, _o, np.linalg.norm((FC - FA)[1:]) - track, x, 'brake_f', hang=0.002)


UNDER = A.T_HEAD + (A.T_SEAT - A.T_HEAD) * 0.17 - V(0, A.R_TOP + 0.0030, 0) + V(0.004)


def cables():
    """Along the bar under the tape, then down to the brakes."""
    _, j, w = brake('')
    out = [K.cable([V(0.0680, 0.8690, 0.4860), V(0.0600, 0.8590, 0.5120), V(0.0470, 0.8240, 0.5400), j + w * 0.040 + _o * 0.018, j + w * 0.010, j - w * 0.002], n=20),
           K.cable([V(-0.0680, 0.8690, 0.4860), V(-0.0560, 0.8600, 0.5080), V(-0.0220, 0.8380, 0.5080), V(0.0200, 0.8100, 0.4560), V(0.0230, 0.7920, 0.3900), UNDER], n=24)]
    return out + [K.cable([V(s * 0.1290, 0.8655, 0.4860), V(s * 0.0950, 0.8655, 0.4850), V(s * 0.0680, 0.8690, 0.4860)], n=6) for s in (-1, 1)]


def loops():
    """Out of the top of the hoods, in two wide arcs in front of the bar."""
    _, j, w = brake('')
    a = lambda s: [V(s * 0.2010, 0.9180, 0.6400), V(s * 0.1960, 0.9480, 0.6520), V(s * 0.1650, 0.9820, 0.6420), V(s * 0.1150, 0.9760, 0.6050), V(s * 0.0700, 0.9400, 0.5660)]
    return [K.cable(a(1) + [V(0.0480, 0.8800, 0.5480), V(0.0420, 0.8300, 0.5360), j + w * 0.040 + _o * 0.018, j + w * 0.010, j - w * 0.002], n=34),
            K.cable(a(-1) + [V(-0.0480, 0.8900, 0.5420), V(-0.0260, 0.8380, 0.5200), V(0.0160, 0.8060, 0.4620), V(0.0230, 0.7920, 0.3900), UNDER], n=36)]


def shiftloops():
    """Out of the side of the levers to the head tube."""
    out = []
    for s in (-1, 1):
        out.append(K.cable([V(s * 0.1900, 0.8800, 0.6060), V(s * 0.1720, 0.8800, 0.6240), V(s * 0.1300, 0.8620, 0.6420), V(s * 0.0760, 0.8160, 0.6060), V(s * 0.0360, 0.7560, 0.5080), V(s * 0.0205, 0.7240, 0.4180), V(s * 0.0180, 0.7080, 0.3860)], n=26, mat='plastic'))
        out.append(aim(lathe([(0.0044, -0.0070), (0.0050, -0.0064), (0.0050, 0.0064), (0.0044, 0.0070)], 10, 'metal', sharp=30 * DEG), V(0, -0.55, -0.83)).move(V(s * 0.0180, 0.7080, 0.3860)))
    return out


# --- the bar ---------------------------------------------------------------------------
def levers():
    """(hoods and blades are those of the first bike)"""
    return [m for s in (-1, 1) for m in C.levers(s, 0.8) if m.mat != 'carbon']


def grips():
    """Plain grips where the levers are not."""
    x = 0.2050
    skin, end, _ = C.hood_shape()
    body = Sweep([V(x - 0.001, 0.8500, 0.5440), V(x, 0.8725, 0.5675), V(x, 0.8790, 0.5900), V(x - 0.0005, 0.8860, 0.6130), V(x - 0.0015, 0.8960, 0.6320)], [
        [0.0, 0.0165, 0.0190, 0.0190, 2.2, 2.2], [0.22, 0.0170, 0.0205, 0.0215, 2.5, 2.3], [0.42, 0.0158, 0.0195, 0.0215, 2.6, 2.3], [0.68, 0.0150, 0.0175, 0.0205, 2.5, 2.3], [1.0, 0.0132, 0.0130, 0.0155, 2.2, 2.2]], up=(0, 1, 0), ends=0.0110)
    heel = lambda P: np.where(P[:, 2] < 0.5700, skin(P), 1.0)
    return both([solid(union(body, heel, k=0.006), (0.1760, 0.8280, 0.5000), (0.2260, 0.9260, 0.6620), 0.0010, 620, 'hood', name='grip', lam=0.02, cuts=[(end, 0.0007)], pitch=0.0048)])


def flasks():
    """Two flasks of beaten metal side by side in a cage in front of the bar."""
    out = []
    up = unit(V(0, 1, 0.10))
    for s in (-1, 1):
        c = V(s * 0.0400, 0.8180, 0.5860)
        r = 0.0345
        out.append(aim(lathe([(0, 0), (r - 0.004, 0.0004), (r, 0.0050), (r, 0.0560), (r - 0.0012, 0.0580), (r - 0.0012, 0.0610), (r, 0.0630), (r, 0.1080), (r - 0.003, 0.1180), (0.0230, 0.1290), (0.0150, 0.1330), (0.0140, 0.1350)], 22, 'steel', sharp=50 * DEG), up).move(c))
        out.append(aim(lathe([(0.0140, 0.1330), (0.0165, 0.1335), (0.0165, 0.1400), (0.0125, 0.1430), (0.0125, 0.1540), (0.0105, 0.1560), (0, 0.1560)], 14, 'cap', sharp=40 * DEG), up).move(c))
        for h in (0.0220, 0.0860):
            out.append(aim(lathe([(r + 0.0002, h - 0.0022), (r + 0.0030, h - 0.0016), (r + 0.0030, h + 0.0016), (r + 0.0002, h + 0.0022)], 22, 'metal', sharp=60 * DEG), up).move(c))
        # the arm from the clamp on the bar, the tray
        out.append(tube(K.curve([V(s * 0.0290, 0.8790, 0.4920), V(s * 0.0290, 0.8850, 0.5140), V(s * 0.0320, 0.8960, 0.5420), V(s * 0.0360, 0.9030, 0.5600)], 8), np.tile([0.0070, 0.0014], (8, 1)), 6, 'metal', side=(1, 0, 0)))
        out.append(aim(lathe([(0.0127, -0.0050), (0.0152, -0.0050), (0.0152, 0.0050), (0.0127, 0.0050)], 18, 'metal', sharp=40 * DEG), (1, 0, 0)).move(A.BAR + V(s * 0.0290)))
    out.append(tube(np.array([V(-0.0400, 0.8160, 0.5855), V(0.0400, 0.8160, 0.5855)]), np.tile([0.0200, 0.0014], (2, 1)), 8, 'metal', side=(0, 0, 1)))
    return out


def carbide():
    """A brass lamp on a bracket of the head, its tank below."""
    c = V(0, 0.7900, 0.5000)
    out = [lathe([(0, -0.0420), (0.0140, -0.0415), (0.0240, -0.0330), (0.0290, -0.0160), (0.0300, 0.0), (0.0345, 0.0100), (0.0355, 0.0120), (0.0335, 0.0130), (0.0300, 0.0080)], 24, 'turned', sharp=40 * DEG),
           K.blank(lathe([(0.0320, 0.0080), (0.0200, 0.0115), (0, 0.0128)], 24, 'bottle', smooth=True))]
    out = [aim(m, (0, 0, 1), (1, 0, 0)).move(c) for m in out]
    out.append(aim(lathe([(0.0110, 0.0), (0.0110, 0.0110), (0.0150, 0.0120), (0.0150, 0.0160), (0.0060, 0.0200), (0, 0.0200)], 16, 'turned', sharp=30 * DEG), (0, 1, 0)).move(c + V(0, 0.0260, -0.0120)))
    out.append(aim(lathe([(0, -0.0460), (0.0190, -0.0455), (0.0205, -0.0440), (0.0205, -0.0100), (0.0170, -0.0060), (0.0100, 0.0)], 18, 'turned', sharp=30 * DEG), (0, 1, 0)).move(c + V(0, -0.0270, -0.0120)))
    out.append(tube(K.curve([HB + HD * 0.0900 + V(0, 0, 0.0160), V(0, 0.7760, 0.4400), V(0, 0.7800, 0.4560), c + V(0, 0, -0.0400)], 8), np.tile([0.0090, 0.0022], (8, 1)), 6, 'metal', side=(1, 0, 0)))
    return out


def rack():
    """A small rack over the front wheel and its canvas bag; a lamp, the mudguard."""
    out = guard(FA, 14, 190, half=0.0238, r=0.3470, drop=0.0120, rows=22) + rods(FA, 0.0600, (0.004, -0.004), (150, 182), half=0.0238, r=0.3470, drop=0.0120)
    y, z0, z1 = 0.7060, 0.5080, 0.7200
    t = lambda pts, r=0.0040, n=None: tube(K.curve([V(*p) for p in pts], n) if n else np.array(pts, float), r, 7, 'metal', caps=(True, True))
    ring = [(0, y, z1), (0.0420, y, z1 - 0.002), (0.0560, y, z1 - 0.018), (0.0560, y, 0.600), (0.0560, y, z0 + 0.018), (0.0420, y, z0 + 0.002), (0, y, z0)]
    half = [t(ring, n=20), t([(0.0200, y, z0 + 0.001), (0.0200, y, z1 - 0.001)], 0.0032),
            t([(0.0560, y, 0.6250), (0.0600, 0.6400, 0.6180), (0.0610, 0.4200, 0.5930), (0.0590, 0.3400, 0.5860)], n=9)]
    out += both(half) + [t([(-0.0560, y, z), (0.0560, y, z)], 0.0032) for z in (0.560, 0.665)]
    out.append(t([(0, y, z0), (0, 0.6980, 0.4900), (0, 0.6820, 0.4560)], n=6))
    # the bag: a box of cloth, its flap, two straps of leather
    s = Sweep([V(-0.1180, 0.7860, 0.6130), V(0.1180, 0.7860, 0.6130)], [[0, 0.0900, 0.0700, 0.0760, 5, 5], [0.5, 0.0930, 0.0720, 0.0760, 5, 5], [1, 0.0900, 0.0700, 0.0760, 5, 5]], side=(0, 0, 1), up=(0, 1, 0), ends=0.012)
    out.append(solid(s, (-0.1240, 0.7000, 0.5100), (0.1240, 0.8700, 0.7160), 0.0018, 440, 'cap', name='box', symmetric=True, lam=0.03))
    lid = Sweep([V(-0.1200, 0.7980, 0.6140), V(0.1200, 0.7980, 0.6140)], [[0, 0.0935, 0.0640, 0.0560, 5, 5], [1, 0.0935, 0.0640, 0.0560, 5, 5]], side=(0, 0, 1), up=(0, 1, 0), ends=0.010)
    skin = K.common_part(lid, lambda P: 0.8040 - P[:, 1] + 0.6 * np.minimum(0.6400 - P[:, 2], 0) , k=0.002)
    out.append(solid(skin, (-0.1260, 0.7300, 0.5080), (0.1260, 0.8720, 0.7180), 0.0018, 360, 'cap', name='lid', symmetric=True, lam=0.03))
    for x in (-0.0600, 0.0600):
        P = K.curve([V(x, 0.8630, 0.5700), V(x, 0.8638, 0.6200), V(x, 0.8610, 0.6800), V(x, 0.8420, 0.7075), V(x, 0.8000, 0.7095), V(x, 0.7480, 0.7085)], 14)
        out.append(tube(P, np.tile([0.0085, 0.0013], (14, 1)), 6, 'tape', side=(1, 0, 0)))
        out.append(aim(K.stack(K.rounded([(-0.0110, -0.0080), (0.0110, -0.0080), (0.0110, 0.0080), (-0.0110, 0.0080)], 0.0020, 2), [(0, 0), (0.0020, 0)], V(), V(1, 0, 0), V(0, 1, 0), 'metal', caps=(False, True)), (0, 0, 1)).move(V(x, 0.7760, 0.7100)) if False else pipe(V(x - 0.0110, 0.7780, 0.7105), V(x + 0.0110, 0.7780, 0.7105), 0.0042, 'metal', 8, 2))
    out += lamp(V(0, 0.6790, 0.7520), 0.0200, 0.0330, unit(V(0, -0.05, 1)), body='metal')
    out.append(t([(0, y, z1), (0, 0.7040, 0.7360), (0, 0.6960, 0.7440)], 0.0036))
    return out


# --- on the frame ------------------------------------------------------------------------
def axle():
    """What the gear of kit.py lacks here: a band on the seat tube, washers up to
    the ends of its axle, a quick release."""
    ring = lathe([(0.0090, 0.0), (0.0116, 0.0), (0.0116, F0 - A.DROP_OUT + 0.0016), (0.0090, F0 - A.DROP_OUT + 0.0020)], 18, 'metal', sharp=30 * DEG)
    rings = [aim(ring.copy(), (s, 0, 0)).move(RA + V(s * (A.DROP_OUT - 0.0012))) for s in (-1, 1)]
    return rings + [K.band(BB, A.SEAT_TOP, A.R_SEAT + 0.0020, 0.1300, 0.1450, 'darkmetal', 24)] + K.skewer(RA, F0 + 0.0012, lever=(0, 0.55, 0.80))


def nuts():
    """Of the wheels that turn with the chain: no lever, wing nuts."""
    out = D.bearing_cups()
    for s in (-1, 1):
        c = RA + V(s * (A.DROP_OUT - 0.0012))
        out.append(aim(lathe([(0.0112, -0.0010), (0.0112, 0.0014), (0.0092, 0.0018), (0.0084, 0.0090), (0.0070, 0.0110), (0.0050, 0.0140), (0, 0.0144)], 14, 'metal', sharp=30 * DEG), (s, 0, 0)).move(c))
        for k in (-1, 1):
            a = c + V(s * 0.0060)
            out.append(tube(np.stack([a, a + V(s * 0.0050, k * 0.0070, k * 0.0120), a + V(s * 0.0105, k * 0.0095, k * 0.0175)]), np.array([[0.0050, 0.0022], [0.0052, 0.0018], [0.0040, 0.0014]]), 8, 'metal', side=(1, 0, 0)))
    return out


def shift():
    """Two levers on the sides of the down tube, their wires towards the gear."""
    c, out = BB + A.D_DIR * 0.4950 + A.D_UP * 0.0020, []
    for s in (-1, 1):
        o = c + V(s * (A.R_DOWN - 0.0010))
        out.append(aim(lathe([(0.0110, 0.0), (0.0110, 0.0060), (0.0100, 0.0072), (0.0100, 0.0082), (0.0120, 0.0090), (0.0120, 0.0140), (0.0100, 0.0152), (0.0050, 0.0156), (0.0050, 0.0176), (0, 0.0180)], 18, 'metal', sharp=30 * DEG), (s, 0, 0)).move(o))
        d = unit(A.D_UP * 0.90 - A.D_DIR * (0.30 if s > 0 else 0.10))
        P = np.stack([o + V(s * 0.0115), o + V(s * 0.0118) + d * 0.022, o + V(s * 0.0140) + d * 0.044, o + V(s * 0.0165) + d * 0.060])
        out.append(tube(P, np.array([[0.0085, 0.0026], [0.0056, 0.0024], [0.0062, 0.0026], [0.0072, 0.0024]]), 10, 'metal', side=np.cross(d, V(1, 0, 0))))
        out.append(K.cable([o + V(s * 0.0040) - A.D_UP * 0.0100, BB + A.D_DIR * 0.30 - A.D_UP * 0.0120 + V(s * 0.0100), BB + A.D_DIR * 0.0700 - A.D_UP * 0.0140 + V(s * 0.0080), BB + V(s * 0.0080, -0.0212, 0.0040)], r=0.0010, n=10, seg=4, mat='metal'))
    out.append(K.band(BB, A.D_HEAD, A.R_DOWN + 0.0016, 0.4880, 0.5020, 'metal', 20))
    return out


def pump():
    """A long frame pump held under the top tube."""
    y = A.T_HEAD[1] - A.R_TOP - 0.0195
    z0, z1 = A.T_SEAT[2] + A.R_SEAT + 0.0100, A.T_HEAD[2] - A.R_HEAD - 0.0300
    r = 0.0098
    L = z1 - z0
    p = [(0, 0), (0.0060, 0.0002), (0.0070, 0.0040), (0.0082, 0.0140), (r, 0.0170), (r, 0.0220), (r - 0.0004, 0.0225), (r - 0.0004, L * 0.70), (r + 0.0012, L * 0.70 + 0.0010), (r + 0.0012, L * 0.70 + 0.0120), (r, L * 0.70 + 0.0130), (r, L - 0.0200), (0.0070, L - 0.0100), (0.0060, L - 0.0010), (0, L)]
    out = [aim(lathe(p, 18, 'steel', sharp=35 * DEG), (0, 0, 1), (1, 0, 0)).move(V(0, y, z0))]
    for t in (0.12, 0.88):
        c = V(0, y, z0 + L * t)
        out.append(pipe(c, c + V(0, 0.0120, 0), 0.0036, 'metal', 8, 2))
        for q, w in ((c, r + 0.0014), (V(0, A.T_HEAD[1], c[2]), A.R_TOP + 0.0010)):
            out.append(K.band(q - V(0, 0, 0.004), q + V(0, 0, 0.004), w, 0, 0.0080, 'metal', 18))
    return out


def spare():
    """A spare tyre folded in a bundle, strapped under the saddle."""
    c, out = V(0, 0.9080, -0.2850), []
    n = 24
    a = np.arange(n + 1) / n * 2 * math.pi
    for dz, h, w in ((-0.0230, 0.0250, 0.0400), (0.0, 0.0290, 0.0430), (0.0230, 0.0240, 0.0390)):
        P = np.stack([w * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.75 - 0, h * np.sign(np.sin(a)) * np.abs(np.sin(a)) ** 0.8, np.full(n + 1, dz)], 1)
        P[:, 0] = np.clip(P[:, 0], -0.033, 0.033) + 0.25 * (P[:, 0] - np.clip(P[:, 0], -0.033, 0.033))
        out.append(tube(P + c, np.tile([0.0120, 0.0085], (n + 1, 1)), 8, 'tyre', side=(0, 0, 1), caps=(False, False)))
    s = Sweep([c - V(0.0100), c + V(0.0100)], [[0, 0.0375, 0.0400, 0.0400, 2.6, 2.6], [1, 0.0375, 0.0400, 0.0400, 2.6, 2.6]], side=(0, 0, 1), up=(0, 1, 0))
    b = np.linspace(0, 2 * math.pi, 23)
    P = c + np.stack([np.zeros(23), 0.0400 * np.sin(b), 0.0372 * np.cos(b)], 1)
    out.append(tube(P, np.tile([0.0090, 0.0013], (23, 1)), 6, 'tape', side=(1, 0, 0), caps=(False, False)))
    out.append(tube(np.array([V(0, 0.9460, -0.2850), V(0, 0.9560, -0.2850)]), np.tile([0.0090, 0.0030], (2, 1)), 6, 'tape', side=(1, 0, 0)))
    return out


def pouch():
    """A leather case for the tools, hung from the top tube behind the head."""
    y = A.T_HEAD[1] - A.R_TOP
    s, m = bag([(0, y - 0.0300, 0.1500), (0, y - 0.0320, 0.2300), (0, y - 0.0300, 0.3100)], [[0, 0.0170, 0.0270, 0.0270, 3, 3], [0.5, 0.0200, 0.0290, 0.0330, 3, 3], [1, 0.0170, 0.0270, 0.0260, 3, 3]], 360, 'pouch', mat='tape')
    out = [m]
    for z in (0.1850, 0.2750):
        out.append(tube(K.curve([V(0.0175, y - 0.0100, z), V(0.0165, y + 0.0120, z), V(0.0090, y + 0.0250, z), V(0, y + 0.0280, z), V(-0.0090, y + 0.0250, z), V(-0.0165, y + 0.0120, z), V(-0.0175, y - 0.0100, z)], 13), np.tile([0.0070, 0.0012], (13, 1)), 6, 'tape', side=(0, 0, 1)))
    return out


def bottle(base, axis, out_dir, gap, zone):
    b = E.bottle(base, axis, out_dir, 0.0 if zone == 'bottle1' else -0.012)
    for m in b:
        if m.mat == 'bottle':
            decals.bottle(m, zone)
        else:
            m.mat = 'plastic'
    return b + K.wire_cage(base, axis, out_dir, gap)


# --- pedals: a cage of steel, a clip around the toe, a strap over the shoe -------------------
def clip():
    """Of the right side, around its axle. The strap follows the shoe of the rider,
    measured in this frame; the crank passes 1 mm away from it."""
    out = [lathe([(0.0062, -0.0440), (0.0100, -0.0436), (0.0100, -0.0300), (0.0078, -0.0290), (0.0078, 0.0290), (0.0100, 0.0300), (0.0100, 0.0370), (0.0070, 0.0385), (0.0062, 0.0452)], 14, 'metal', sharp=30 * DEG).move(V(0, -0.0075, 0))]
    for z in (-0.0300, 0.0300):
        o = K.rounded([(-0.0370, -0.0155), (0.0340, -0.0155), (0.0340, -0.0014), (-0.0370, -0.0014)], 0.0040, 2)
        out.append(K.stack(o, [(-0.0009, 0), (0.0009, 0)], V(0, 0, z), V(1, 0, 0), V(0, 1, 0), 'metal', caps=(True, True)))
    for x in (-0.0370, 0.0340):
        out.append(tube(np.array([V(x, -0.0085, -0.0300), V(x, -0.0085, 0.0300)]), np.tile([0.0060, 0.0009], (2, 1)), 6, 'metal', side=(0, 1, 0)))
    for s in (-1, 1):
        x = lambda q: -0.0040 + s * q
        out.append(tube(K.curve([V(x(0.0140), -0.0060, 0.0310), V(x(0.0150), -0.0010, 0.0600), V(x(0.0160), 0.0030, 0.0880), V(x(0.0170), 0.0110, 0.1080), V(x(0.0165), 0.0260, 0.1160), V(x(0.0150), 0.0420, 0.1060), V(x(0.0130), 0.0500, 0.0860), V(x(0.0110), 0.0580, 0.0600), V(x(0.0095), 0.0680, 0.0300), V(x(0.0090), 0.0725, 0.0130)], 20), np.tile([0.0024, 0.0011], (20, 1)), 6, 'metal', side=(1, 0, 0)))
    out.append(tube(np.array([V(-0.0210, 0.0110, 0.1088), V(0.0130, 0.0110, 0.1088)]), np.tile([0.0024, 0.0011], (2, 1)), 6, 'metal', side=(0, 1, 0)))
    ring = {-165: 51.6, -150: 54.8, -45: 47.0, -30: 50.6, -15: 50.6, 0: 50.0, 15: 50.8, 30: 50.0, 45: 49.9, 60: 47.0, 75: 41.6, 90: 38.2, 105: 37.2, 120: 37.8, 135: 40.0, 150: 42.5, 165: 44.0, 180: 47.0}
    P = [V(-0.0060 + (r + 0.9) / 1000 * math.cos(a * DEG), 0.0350 + (r + 0.9) / 1000 * math.sin(a * DEG), 0.0130) for a, r in sorted((k if k > -100 else k + 360, r) for k, r in ring.items())]
    P = [V(0.0240, -0.0120, 0.0130)] + P + [V(-0.0300, -0.0120, 0.0130)]
    P.append(P[0])
    out.append(tube(np.array(P), np.tile([0.0062, 0.0008], (len(P), 1)), 4, 'rubber', side=(0, 0, 1), caps=(False, False)))
    # the buckle
    out.append(K.box if False else pipe(V(-0.0575, 0.0230, 0.0130), V(-0.0575, 0.0400, 0.0130), 0.0052, 'metal', 8, 2))
    return out


def nodes():
    out = {}
    for k in ('', 'w', 's'):
        out['steer_fork' + k] = with_fork(k, fork)
    for name, kind in {'brake': '', 'braked': 'd', 'brakeb': 'b'}.items():
        out['steer_' + name] = brake(kind)[0]
    out['steer_quill'] = A.stem() + A.bar() + A.tape_round(-1) + A.tape_round(1)
    out['steer_comp'] = [m for m in C.computer(0.8) if m.mat != 'screen']
    for f in (cables, loops, shiftloops, levers, grips, flasks, carbide, rack):
        out['steer_' + f.__name__] = f()
    # --- wheels
    out['c_rim'], out['c_tyre'] = [A.rim()], A.tyre()
    d = -0.0150
    side = [(r + d, x) for r, x in [(0.3186, 0.0092), (0.3182, A.RIM_X + 0.0004), (0.3170, A.RIM_X), (0.3042, A.RIM_X), (0.3016, A.RIM_X - 0.0016), (0.2998, 0.0052)]]
    out['c_rimb'] = [K.blank(lathe(side + [(0.2842, 0)] + [(r, -x) for r, x in side[::-1]], 80, 'turned', sharp=46 * DEG))]
    t = 0.0180
    at = lambda a: [(W.FREE - t + t * math.sin(q * DEG), -t * math.cos(q * DEG)) for q in a]
    out['c_tyreb'] = [lathe(at(a), 88, m, uv=(35, 1), smooth=True) for a, m in (([-62, -30, 4, 34, 58], 'cap'), ([58, 74, 90, 106, 122], 'tyre'), ([122, 146, 176, 210, 242], 'cap'))]
    keep = A.RIM_IN, A.SPOKES
    for hub, end in Q.RIM_END.items():
        if hub == 'b':
            continue
        for big in ('h',) if hub == '' else ('',):
            for k in ('rear', 'front'):
                A.RIM_IN, A.SPOKES = end, {k: Q.flange(keep[1][k], big)}
                out[f'c_hub{hub}{big}_{k}'] = A.hub(k) + A.spokes(A.SPOKES[k]) + [A.valve()]
    A.RIM_IN, A.SPOKES = keep
    for name, l in out.items():
        if name[:2] == 'c_':
            for m in l:
                m.move(ORIGIN(name))
    # --- on the frame
    out['c_axle'], out['c_nuts'], out['c_saddle'] = axle(), nuts(), A.saddle()
    out['c_shift'], out['c_pump'], out['c_spare'], out['c_pouch'] = shift(), pump(), spare(), pouch()
    gap = 0.0380 + 0.0052 + 0.0060 + A.R_DOWN
    out['c_bottle_d'] = bottle(BB + A.D_DIR * 0.205 + A.D_UP * gap, A.D_DIR, A.D_UP, gap - A.R_DOWN, 'bottle1')
    out['c_bottle_s'] = bottle(BB + SD * 0.150 + SF * (gap - A.R_DOWN + A.R_SEAT), SD, SF, gap - A.R_DOWN, 'bottle2')
    out['c_guard'] = guard(RA, -1, 196, half=0.0238, r=0.3470, drop=0.0120, rows=26) + rods(RA, 0.0780, (0.012, -0.012), (112, 152), half=0.0238, r=0.3470, drop=0.0120)
    at = V(-0.112, BB[1] + 0.1725, 0)
    out['clip_right'] = [m.move(ORIGIN('clip_right')) for m in clip()]
    out['clip_left'] = [m.mirror().move(ORIGIN('clip_left')) for m in clip()]
    return out


PEDAL = 0.112, 0.1725
ORIGIN = lambda name: HT if name[:5] == 'steer' else V(-PEDAL[0], BB[1] + PEDAL[1], 0) if name == 'clip_right' else V(PEDAL[0], BB[1] - PEDAL[1], 0) if name == 'clip_left' else FA if name.endswith('_front') else RA if TURNING(name) else V()
TURNING = lambda name: 'hub' in name or 'rim' in name or 'tyre' in name
