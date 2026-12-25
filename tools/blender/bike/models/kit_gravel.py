"""What the bikes for the tracks share: tyres with knobs on shorter rims, short
mudguards, a fork with springs, bags on the bar and on the fork. Nodes that a bike
asks for by their name, as in kit.py."""
import math

import numpy as np

import parts as K
from parts import DEG, V, aim, lathe, loft, tube, unit, Sweep
from common import BB, FA, HB, HD, HT, R, RA, SD
import frame as F
import decals
import extras as E
import wheels as W
from kit_road import bag, guard, hoop

RIM40 = 0.2700  # where the short rim ends
SMALL = -0.0015  # (the knobs may stand that far over the outer radius: the road is soft)


def knobs(c, tr, rows, n):
    """Blocks of rubber on a tyre: c, tr: middle and half width of its section; rows:
    (angle across, half length, half width, height, lean, step)."""
    v, m, f = [], [], []
    for deg, l, w, h, lean, step in rows:
        t = (90 + deg) * DEG
        o, s = V(-math.cos(t), math.sin(t), 0), V(math.sin(t), math.cos(t), 0)
        s = s if s[0] > 0 else -s
        for k in range(n):
            phi = (k + step) * 2 * math.pi / n
            e_r, e_t = V(0, math.cos(phi), math.sin(phi)), V(0, -math.sin(phi), math.cos(phi))
            up, side = (V(q[0]) + e_r * q[1] for q in (o, s))
            base = e_r * c + up * (tr - 0.0004)
            ring = []
            for z, g in ((0.0, 1.14), (h + 0.0004, 0.86)):
                for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    a, b = i * l * g, j * w * g
                    p = base + up * z + side * (b + a * lean * 0.5) + e_t * a
                    ring.append(p - up * (b * b / 2 / tr + a * a / 2 / 0.336))  # (bent like the tyre)
            for q in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
                P = np.array([ring[i] for i in q])
                nn = unit(np.cross(P[1] - P[0], P[2] - P[0]))
                if nn @ (P.mean(0) - base - up * h * 0.3) < 0:
                    P, nn = P[::-1], -nn
                i0 = len(v)
                v += list(P)
                m += [nn] * 4
                f += [(i0, i0 + 1, i0 + 2), (i0, i0 + 2, i0 + 3)]
    return K.Mesh(np.array(v), np.array(f), np.array(m), np.full((len(v), 2), 0.5), None, 'tyre')


def tyre(tr, high, rows, n, low, flanks=None, seg=76):
    """high: of the knobs in the middle; low: how far round it goes to its bead."""
    c = R - SMALL - high - tr
    prof = lambda a: [(c + tr * math.sin(t * DEG), -tr * math.cos(t * DEG)) for t in a]
    skin = lambda a, mat: lathe(prof(a), seg, mat, uv=(35, 1), smooth=True)
    if flanks:
        out = [skin([-low, -8, 24, 48], flanks), skin([48, 70, 110, 132], 'tyre'), skin([132, 156, 188, 180 + low], flanks)]
    else:
        out = [skin([-low, -8, 34, 70, 110, 146, 188, 180 + low], 'tyre')]
    return out + [knobs(c, tr, rows, n)]


def tyres():
    H = 0.0019
    deep = [(-14, 0.0074, 0.0035, H, 0.45, 0.0), (14, 0.0074, 0.0035, H, -0.45, 0.5), (-44, 0.0076, 0.0043, 0.0022, 0.0, 0.5), (44, 0.0076, 0.0043, 0.0022, 0.0, 0.0)]
    fast = [(-38, 0.0070, 0.0036, 0.0016, 0.0, 0.5), (38, 0.0070, 0.0036, 0.0016, 0.0, 0.0)]
    fat = [(-13, 0.0092, 0.0046, 0.0026, 0.35, 0.0), (13, 0.0092, 0.0046, 0.0026, -0.35, 0.5), (-45, 0.0096, 0.0056, 0.0030, 0.0, 0.5), (45, 0.0096, 0.0056, 0.0030, 0.0, 0.0)]
    mud = [(0, 0.0036, 0.0060, 0.0026, 0.0, 0.0), (-40, 0.0046, 0.0036, 0.0028, 0.0, 0.5), (40, 0.0046, 0.0036, 0.0028, 0.0, 0.5)]
    return {
        'tyre40k': tyre(0.0200, H, deep, 44, 54), 'tyre40t': tyre(0.0200, H, deep, 44, 54, 'cap'),
        'tyre40s': tyre(0.0195, 0.0004, fast, 52, 54), 'tyre46k': tyre(0.0230, 0.0026, fat, 36, 56),
        'tyre33s': tyre(0.0168, 0.0004, fast, 52, 36), 'tyre33m': tyre(0.0160, 0.0026, mud, 60, 36, 'cap'),
    }


def rim40():
    side = [(0.3012, 0.0120), (0.2984, 0.0149), (0.2880, 0.0155), (0.2765, 0.0118)]
    return [K.blank(lathe(side + [(RIM40, 0)] + [(r, -x) for r, x in side[::-1]], 84, 'satin', sharp=60 * DEG))]


def hub(kind):
    s = dict(W.SPEC[kind], n=24, cross=62)
    keep, W.RIM_IN = W.RIM_IN, RIM40
    out = W.hub(kind) + W.spokes(s) + [W.valve(s)] + [m for m in W.rotor(s) if m.mat == 'darkmetal']
    W.RIM_IN = keep
    return out


# --- a fork with springs ------------------------------------------------------------------
def springs():
    """Bright tubes under the crown, thick legs, the arch that ties them over the
    tyre. They sleeve the thin blades of the bike (its `fork`)."""
    w = 0.0062 + 0.0030
    line = [HB + HD * -0.030 + V(0.0170 + 0.9 * w), HB + HD * -0.056 + V(0.0338 + 1.1 * w, 0, 0.002),
            V(0.0342 + 0.93 * w, 0.5400, 0.4830), V(0.0428 + 0.4 * w, 0.4300, 0.5440), V(0.0520, 0.3560, 0.5820), V(0.0532, 0.3340, 0.5885)]
    up = Sweep(line, [[0, 0.0142, 0.0160, 0.0160, 2.2, 2.2], [1, 0.0142, 0.0160, 0.0160, 2.2, 2.2]], up=(0, 0.42, 0.9))
    low = Sweep(line, [[0, 0.0178, 0.0205, 0.0200, 2.2, 2.2], [0.28, 0.0178, 0.0205, 0.0200, 2.2, 2.2], [0.50, 0.0165, 0.0195, 0.0192, 2.2, 2.2], [0.80, 0.0130, 0.0165, 0.0130, 2.2, 2.2], [0.95, 0.0100, 0.0150, 0.0120, 2.2, 2.2], [1.0, 0.0085, 0.0130, 0.0112, 2.2, 2.2]], up=(0, 0.42, 0.9), ends=0.004)
    out = [loft(up, np.linspace(0.10, 0.262, 3), 18, 'metal'), loft(low, np.concatenate([[0.256, 0.262], np.linspace(0.30, 0.985, 9)]), 18, 'steel')]
    c, d, side, _ = low.frame(0.255)
    out.append(aim(lathe([(0.0152, -0.0050), (0.0190, -0.0040), (0.0208, -0.0010), (0.0210, 0.0040), (0.0196, 0.0056)], 20, 'plastic', sharp=30 * DEG), d).move(c))
    # a cap on the crown, with its dial
    q, d2, _, _ = up.frame(0.085)
    out.append(aim(lathe([(0.0172, 0.0060), (0.0176, 0.0040), (0.0176, -0.0050), (0.0150, -0.0070)][::-1], 20, 'satin', sharp=30 * DEG), d2).move(q))
    a = low.frame(0.31)[0]
    P = K.curve([a + V(0, 0.004, 0.012), V(0.0400, 0.6200, 0.4760), V(0.0320, 0.6560, 0.4830), V(0.0150, 0.6715, 0.4850), V(0, 0.6735, 0.4855)], 12)
    half = tube(P, np.tile([0.0095, 0.0058], (12, 1)), 10, 'steel', side=(0, 0.3, 1), caps=(True, False))
    out = [K.blank(m) if m.mat == 'satin' else m for m in out + [half]]
    return out + [m.copy().mirror() for m in out]


# --- bags -----------------------------------------------------------------------------------
def roll():
    """A long roll under the tops, tied at its ends, held by two straps."""
    c = V(0, 0.8000, 0.5150)
    r = 0.0560
    prof = [(0, -0.1720), (0.0150, -0.1715), (0.0215, -0.1660), (0.0250, -0.1560), (0.0480, -0.1420), (r - 0.001, -0.1280), (r, -0.0700), (r + 0.0012, 0.0), (r, 0.0700), (r - 0.001, 0.1280), (0.0480, 0.1420), (0.0250, 0.1560), (0.0215, 0.1660), (0.0150, 0.1715), (0, 0.1720)]
    out = [lathe(prof, 26, 'cap', smooth=True).move(c)]
    for x in (-0.0620, 0.0620):
        out.append(lathe([(r - 0.002, x - 0.0085), (r + 0.0020, x - 0.0080), (r + 0.0020, x + 0.0080), (r - 0.002, x + 0.0085)], 26, 'plastic', sharp=40 * DEG).move(c))
        out.append(tube(np.array([V(x, 0.8480, 0.4900), V(x, 0.8700, 0.4660), V(x, 0.8905, 0.4720), V(x, 0.8910, 0.4920), V(x, 0.8700, 0.5000), V(x, 0.8500, 0.5000)]), np.tile([0.0080, 0.0011], (6, 1)), 6, 'plastic', side=(1, 0, 0)))
    for s in (-1, 1):
        out.append(lathe([(0.0220, -0.0055), (0.0262, -0.0050), (0.0262, 0.0050), (0.0220, 0.0055)], 18, 'plastic', sharp=40 * DEG).move(c + V(s * 0.1600)))
    return out


def cargo():
    """A bag on each blade of the fork, in its cage."""
    d = unit(V(0, 0.1100, -0.0610))
    c = V(0.1010, 0.4850, 0.5180)
    r = 0.0400
    prof = [(0, -0.1020), (0.0260, -0.1015), (0.0360, -0.0960), (r, -0.0860), (r + 0.0006, 0.0), (r, 0.0700), (0.0350, 0.0860), (0.0220, 0.0960), (0.0170, 0.1080), (0.0170, 0.1180), (0, 0.1190)]
    a = aim(lathe(prof, 22, 'cap', smooth=True), d).move(c)
    out = [a]
    for t in (-0.0480, 0.0360):
        out.append(aim(lathe([(r - 0.002, t - 0.0080), (r + 0.0020, t - 0.0075), (r + 0.0020, t + 0.0075), (r - 0.002, t + 0.0080)], 22, 'plastic', sharp=40 * DEG), d).move(c))
        q = c + d * t
        out.append(tube(np.array([q - V(0.0390), q - V(0.0560)]), np.tile([0.0100, 0.0060], (2, 1)), 8, 'darkmetal', side=d))
    out.append(tube(np.array([c - V(0.0405) - d * 0.075, c - V(0.0408), c - V(0.0405) + d * 0.075]), np.tile([0.0110, 0.0030], (3, 1)), 8, 'darkmetal', side=np.cross(d, V(1, 0, 0))))
    return out + [m.copy().mirror() for m in out]


def nodes():
    out = {}
    for name, l in tyres().items():
        out[name] = [m.move(RA) for m in l]
    out['rim40'] = [m.move(RA) for m in rim40()]
    for k, a in (('rear', RA), ('front', FA)):
        out[f'hub40_{k}'] = [m.move(a) for m in hub(k)]
    # --- short mudguards of moulded plastic
    g = guard(RA, 62, 158, half=0.0262, r=0.3520, drop=0.0140, thick=0.0016, rows=16, mat='paint')
    stem = [tube(np.array([V(s * 0.0120, 0.6350, -0.2170), V(s * 0.0140, 0.6500, -0.1750), V(s * 0.0100, 0.6560, -0.1330)]), np.tile([0.0060, 0.0028], (3, 1)), 8, 'satin', side=(1, 0, 0)) for s in (-1, 1)]
    out['guard_short'] = [K.blank(m) for m in g + stem]
    g = guard(FA, 38, 106, half=0.0262, r=0.3500, drop=0.0130, thick=0.0016, rows=13, mat='paint')
    out['steer_short'] = [K.blank(m) for m in g]
    # --- a bottle under the down tube, low, clear of the front wheel
    b = F.DT0 + F.DT_DIR * 0.0700 - F.DT_UP * (0.0285 + 0.0383)
    l = E.bottle(b, F.DT_DIR, -F.DT_UP, -0.012)
    decals.bottle(l[0], 'bottle1')
    out['bottle_u'] = l + E.cage(b, F.DT_DIR, -F.DT_UP)
    out['steer_susp'], out['steer_roll'], out['steer_cargo'] = springs(), roll(), cargo()
    return out


ORIGIN = lambda name: HT if name[:5] == 'steer' else FA if name == 'hub40_front' else RA if name[:4] == 'tyre' or name in ('rim40', 'hub40_rear') else V()
TURNING = lambda name: name[:4] == 'tyre' or name[:3] in ('rim', 'hub')
