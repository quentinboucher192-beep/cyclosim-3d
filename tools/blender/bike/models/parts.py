"""What the other bikes are made of, beside the scripts of the first one
(..): plain tubes, lugs, brakes on the rim, wire cages, classic wheels.

A model (acier.py, ...) changes the module `frame` of the first bike before the
others read it, then gives its nodes; build.py bakes and writes them.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

from common import DEG, Mesh, V, join, rot, unit, vertex_normals  # noqa: E402,F401
from sdf import Sweep, box, capsule, common_part, cut, cylinder, half_space, near, smax, solid, sym, union, whole  # noqa: E402,F401
from solids import aim, bolt, circle, curve, grid, lathe, loft, oval, plate, rounded, stack, tube  # noqa: E402,F401


def pipe(a, b, r, mat='paint', seg=22, rings=9, r2=None, up=(0, 0, 1), ends=(True, True)):
    """A straight round tube with exact normals. (rings: for the occlusion)"""
    s = Sweep([a, b], [[0, r, r], [1, r2 or r, r2 or r]], up=up, side=(1, 0, 0) if abs(unit(np.asarray(b, float) - a)[0]) < 0.9 else (0, 1, 0))
    return loft(s, np.linspace(0, 1, rings), seg, mat)


def about(a, d, side=(1, 0, 0)):
    """Coordinates around an axis: along it, the distance to it, the angle
    from `side`."""
    a, d = np.asarray(a, float), unit(d)
    s = unit(np.asarray(side, float) - (np.asarray(side, float) @ d) * d)
    u = np.cross(d, s)

    def f(P):
        q = P - a
        x, p, r = q @ d, q @ s, q @ u
        return x, np.hypot(p, r), np.arctan2(r, p)

    return f


def sleeve_end(a, d, L, point=0.0, wide=0.55, reach=0.03, both=True, turn=0.0, scallop=0.0):
    """What ends the sleeve of a lug along d from a: at L, with long points on
    both sides of the tube (point: how far they go on; wide: rad)."""
    at = about(a, d)

    def f(P):
        x, r, t = at(P)
        t = t - turn
        e = np.abs((t + math.pi / 2) % math.pi - math.pi / 2) if both else np.abs((t + math.pi) % (2 * math.pi) - math.pi)
        # (a spear: round hips, a fine tip)
        k = np.clip(1 - e / (wide * 1.9), 0, 1)
        edge = L + point * (0.42 * k ** 0.9 + 0.58 * np.clip(1 - e / (wide * 0.9), 0, 1) ** 1.6) - scallop * np.cos(2 * e) * 0
        return np.minimum((x - edge) * 0.8, reach - r)

    return f


def band(axis_a, axis_b, r, t0, t1, mat='metal', seg=22, edge=0.0004):
    """A thin ring on a tube, from t0 to t1 (m) along it."""
    d = unit(np.asarray(axis_b, float) - axis_a)
    m = lathe([(r - 0.0008, t0), (r - edge, t0), (r, t0 + edge), (r, t1 - edge), (r - edge, t1), (r - 0.0008, t1)], seg, mat, sharp=30 * DEG)
    return aim(m, d, (1, 0, 0)).move(axis_a)


INK = None  # (a place of the atlas that is all white ink: see ink())


def ink(m):
    """The whole of a painted part in the colour of the letters."""
    from textures import ZONES, H, W
    x0, y0, x1, y1 = ZONES['badge']
    # (the bar under the badge: 13 pixels of plain white)
    m.uv = np.tile([(x0 + (x1 - x0) * 0.5) / W, (y0 + (y1 - y0) * 0.88) / H], (len(m.v), 1))
    return m


def blank(m):
    from textures import BLANK
    m.uv = np.tile(BLANK, (len(m.v), 1))
    return m


def slash(m, at, n, bands, reach=9.0):
    """Bands of ink between parallel planes; (from, to) in metres along n.
    reach: only that far from the point (one tube, not the others)."""
    import decals
    n = unit(n)
    f = lambda: (m.v - at) @ n
    for t in sorted({x for b in bands for x in b}):
        s = f() - t
        m = decals._split(m, np.where(np.abs(s) < 1e-4, 0, s), np.linalg.norm(m.v[m.f].mean(1) - at, axis=1) < reach)
    mid = f()[m.f].mean(1)
    pick = np.zeros(len(m.f), bool)
    for a, b in bands:
        pick |= (mid > a) & (mid < b)
    pick &= np.linalg.norm(m.v[m.f].mean(1) - at, axis=1) < reach
    out = []
    for k, fn in ((~pick, lambda x: x), (pick, ink)):
        if k.any():
            used, t = np.unique(m.f[k], return_inverse=True)
            out.append(fn(Mesh(m.v[used], t.reshape(-1, 3), m.n[used], m.uv[used], m.ex[used], m.mat, m.ao[used])))
    return out


def cable(pts, r=0.0025, n=18, seg=6, mat='rubber'):
    return tube(curve(pts, n), r, seg, mat, caps=(False, False))


# --- brakes on the rim ---------------------------------------------------------
def rim_brake(at, down, out, reach, rim_x, name, mat='metal', pad_way=None, q=1.0, hang=0.0):
    """A side-pull brake seen from `out`: two arms that cross over the tyre and
    come down on both sides of the rim. at: its bolt; down: towards the axle;
    reach: from the bolt to the middle of the pads; rim_x: half width of the
    rim where they press. Returns the parts, and where the cable comes in."""
    down, out = unit(down), unit(out)
    x_ = V(1, 0, 0)
    P_ = lambda x, d, o: at + x_ * x + down * d + out * o
    to = lambda P: ((P - at) @ x_, (P - at) @ down, (P - at) @ out)
    px = rim_x + 0.0125  # the arm at the height of the pads

    def arm(s, o, half, path, wide):
        """A flat forging along a path in the plane of the brake."""
        pts = np.array([(s * a, b) for a, b in path])
        fine = np.concatenate([pts[i] + np.linspace(0, 1, 9)[:-1, None] * (pts[i + 1] - pts[i]) for i in range(len(pts) - 1)] + [pts[-1:]])
        # round its corners
        for _ in range(10):
            fine[1:-1] = (fine[:-2] + 2 * fine[1:-1] + fine[2:]) / 4
        w = np.interp(np.linspace(0, 1, len(fine)), np.linspace(0, 1, len(wide)), wide)

        def f(P):
            a, b, c = to(P)
            d = np.full(len(P), 1.0)
            for i in range(len(fine) - 1):
                u, e = np.stack([a, b], 1) - fine[i], fine[i + 1] - fine[i]
                t = np.clip((u @ e) / (e @ e), 0, 1)
                d = np.minimum(d, np.hypot(u[:, 0] - t * e[0], u[:, 1] - t * e[1]) - (w[i] + (w[i + 1] - w[i]) * t))
            # (edges rounded by 2 mm: a polished forging)
            r = 0.0020
            p, k = d + r, np.abs(c - o) - half + r
            return np.sqrt(np.maximum(p, 0) ** 2 + np.maximum(k, 0) ** 2) + np.minimum(np.maximum(p, k), 0) - r

        return f

    R = reach
    # the long arm turns about the bolt, the short one about a pin beside it
    a1 = arm(1, 0.0125, 0.0040, [(-0.0010, 0.0), (0.0180, -0.0030), (0.0335, 0.0080), (px + 0.0105, R * 0.55), (px, R + 0.004)], [0.0085, 0.0075, 0.0070, 0.0058, 0.0058])
    a2 = arm(-1, 0.0205, 0.0036, [(-0.0230, -0.0150), (0.0000, -0.0060), (0.0220, -0.0010), (0.0345, 0.0110), (px + 0.0105, R * 0.55), (px, R + 0.004)], [0.0050, 0.0072, 0.0074, 0.0068, 0.0058, 0.0058])
    # (its foot comes back to the plane of the pads)
    foot = lambda s, o: cylinder(P_(s * px, R, 0.0085), P_(s * px, R, o), 0.0058, ends=0.0012)
    out_ = []
    for k, (f, s, o) in enumerate(((a1, 1, 0.0165), (a2, -1, 0.0241))):
        g = union(f, foot(s, o), k=0.0015)
        c = np.array([P_(x, d, z) for x in (-0.052, 0.052) for d in (-0.028, R + 0.016) for z in (0.004, 0.030)])
        out_.append(solid(g, tuple(c.min(0)), tuple(c.max(0)), 0.0011, int(310 * q), mat, name=f'{name}{k}', lam=0.012, parts=1))
    # the bolt through both arms, and the pin of the second one
    for x, d, o, r in ((0, 0, 0.0242, 0.0062), (0.0200, -0.0030, 0.0165, 0.0050)):
        out_.append(aim(lathe([(r, -0.0012), (r, 0.0012), (r - 0.0012, 0.0024), (r * 0.45, 0.0026), (r * 0.42, 0.0010), (0, 0.0010)], 14, 'metal', sharp=30 * DEG), out).move(P_(x, d, o)))
    out_.append(pipe(P_(0, 0, -hang), P_(0, 0, 0.0100), 0.0070, 'metal', 14, 2))
    # pads: their steel shoes, along the rim, and the bolts that hold them
    t = unit(np.cross(x_, down)) if pad_way is None else unit(pad_way)
    for s in (-1, 1):
        c = P_(s * (rim_x + 0.0052), R, 0.0040)
        o = rounded([(-0.0255, -0.0045), (0.0255, -0.0045), (0.0255, 0.0045), (-0.0255, 0.0045)], 0.0036, 3)
        # (bent like the rim)
        for (r0, r1, mat_, i) in ((-0.0046, 0.0012, 'rubber', 0.0), (0.0012, 0.0044, mat, 0.0003)):
            m = stack(o, [(r0, i + 0.0008), (r0 + 0.0008, i), (r1 - 0.0008, i), (r1, i + 0.0008)], V(0, 0, 0), t, unit(np.cross(V(s, 0, 0), t)), mat_)
            m.v = m.v + c
            y = (m.v - c) @ t
            m.v = m.v + down[None] * (y * y / 2 / 0.312)[:, None]
            out_.append(m)
        out_.append(aim(lathe([(0.0046, -0.001), (0.0046, 0.0024), (0.0036, 0.0036), (0, 0.0038)], 10, 'metal', sharp=30 * DEG), (s, 0, 0)).move(P_(s * (px + 0.0052), R, 0.0085)))
        out_.append(pipe(P_(s * (rim_x + 0.0090), R, 0.0060), P_(s * (px + 0.004), R, 0.0085), 0.0032, 'metal', 8, 2))
    # the end of the housing: a knurled screw on the short arm; the bare wire
    # goes down from it to its bolt on the long one
    j = P_(0.0230, -0.0150, 0.0205)
    up = -down
    out_.append(aim(lathe([(0.0040, -0.0075), (0.0040, 0.0060), (0.0052, 0.0064), (0.0052, 0.0118), (0.0040, 0.0124), (0.0034, 0.0150), (0.0028, 0.0150)], 12, 'metal', sharp=30 * DEG), up).move(j))
    out_.append(pipe(j + down * 0.004, P_(0.0290, 0.0175, 0.0190), 0.0008, 'steel', 4, 2))
    out_.append(aim(lathe([(0.0046, 0.0), (0.0046, 0.0030), (0.0034, 0.0040), (0, 0.0040)], 8, 'metal', sharp=30 * DEG), out).move(P_(0.0290, 0.0110, 0.0162)))
    return out_, j + up * 0.0145, up


# --- a cage of bent wire ---------------------------------------------------------
def wire_cage(base, axis, out_dir, gap, r=0.0026, mat='metal', hold=0.0380):
    """One wire bent around the bottle. base: under the middle of the bottle,
    gap: from the axis of the bottle to the skin of the tube."""
    axis, out_dir = unit(axis), unit(out_dir)
    side = np.cross(axis, out_dir)
    at = lambda a, q, h: base + axis * h + out_dir * (q * math.cos(a)) + side * (q * math.sin(a))
    H = hold + r
    out = []
    for s in (-1, 1):
        w = 0.0095 / H
        C = [at(math.pi - s * w, H, 0.118), at(math.pi - s * w, H, 0.060), at(math.pi - s * w, H, 0.012), at(math.pi - s * w * 1.05, H * 0.96, -0.0010), at(math.pi - s * w * 1.8, H * 0.55, -0.0045), at(math.pi - s * 0.9, 0.0120, -0.0045), at(-s * 0.55, 0.0200, -0.0045), at(-s * 0.34, H * 0.93, -0.0010), at(-s * 0.36, H, 0.012),
             at(-s * 0.55, H, 0.034), at(-s * 1.25, H, 0.056), at(-s * 1.95, H, 0.074), at(-s * 2.40, H, 0.094)]
        out.append(tube(curve(C, 34), r, 6, mat, caps=(True, False)))
    # the hoop around the neck of the bottle joins both sides at the back
    a = np.linspace(-2.40, 2.40, 15)
    h = 0.094 + 0.0060 * np.cos(a * 0.5) ** 2 * 0
    q = np.full(15, H)
    out.append(tube(np.stack([at(t, k, z) for t, k, z in zip(a, q, np.broadcast_to(h, 15))]), r, 6, mat, caps=(True, True)))
    # the plate on the tube, its two bolts
    o = rounded([(-0.0130, -0.0530), (0.0130, -0.0530), (0.0130, 0.0530), (-0.0130, 0.0530)], 0.0040, 3)
    m = stack(o, [(0, 0.0004), (0.0004, 0), (0.0016, 0), (0.0020, 0.0004)], V(0, 0, 0), side, axis, mat)
    if np.cross(side, axis) @ out_dir < 0:
        m = stack(o, [(0, 0.0004), (0.0004, 0), (0.0016, 0), (0.0020, 0.0004)], V(0, 0, 0), -side, axis, mat)
    m.v = m.v + base + axis * 0.062 - out_dir * (H + r + 0.0012)
    out.append(m)
    for h in (0.030, 0.094):
        c = base + axis * h - out_dir * gap
        d = gap - H - r - 0.0008
        out.append(aim(lathe([(0.0062, -0.001), (0.0062, d)], 10, mat, sharp=30 * DEG), out_dir).move(c))
        out.append(aim(bolt((0, 0, 0), 0.0046, 0.0030, mat='metal', seg=10, socket=False), out_dir).move(c + out_dir * (d + 0.0020)))
    return out


def skewer(c, x, r=0.0095, lever=None):
    """Quick release: the nut on the right side, the lever on the left one."""
    out = []
    nut = lathe([(r, 0), (r, 0.0030), (r - 0.0012, 0.0050), (r * 0.72, 0.0062), (r * 0.66, 0.0100), (r * 0.40, 0.0118), (0, 0.0122)], 16, 'metal', sharp=32 * DEG)
    out.append(aim(nut, (-1, 0, 0)).move(c - V(x)))
    body = lathe([(r, 0), (r, 0.0034), (r - 0.0010, 0.0046), (0.0066, 0.0050), (0.0066, 0.0128), (0.0056, 0.0138), (0, 0.0140)], 16, 'metal', sharp=32 * DEG)
    out.append(aim(body, (1, 0, 0)).move(c + V(x)))
    d = unit(lever)
    n = unit(np.cross((1, 0, 0), d))
    C = np.stack([c + V(x + a) + d * b for a, b in ((0.0090, 0.0), (0.0092, 0.014), (0.0084, 0.028), (0.0060, 0.042), (0.0050, 0.052))])
    out.append(tube(C, np.array([[0.0062, 0.0030], [0.0052, 0.0024], [0.0058, 0.0021], [0.0066, 0.0019], [0.0040, 0.0014]]), 10, 'metal', side=n))
    return out


# --- bodies of carbon, round posts --------------------------------------------------
def bodies(F, joints, n_frame, n_fork):
    """The frame and the fork that the module `frame` now describes, without
    the recess of its seat bolt."""
    from common import HB, HD, smoothstep
    frame = solid(F.frame_body(), (-0.0850, 0.2350, -0.4300), (0.0850, 0.8350, 0.4600), 0.0014, n_frame, symmetric=True, longest=0.022, name='frame', cuts=list(F.frame_cuts), pitch=0.0040, dense=joints)
    cuts = [(F.fork_cuts[0], 0.0004), F.fork_cuts[1], (F.fork_cuts[2], 0.0024)]
    crown = lambda P: 1 + 7 * smoothstep(-0.090, -0.050, (P - HB) @ HD) + 120 * np.exp(-(F.arch_end(P) / 0.01) ** 2)
    fork = solid(F.fork_body(), (-0.0650, 0.3150, 0.3800), (0.0650, 0.7000, 0.6150), 0.0012, n_fork, symmetric=True, longest=0.022, name='fork', cuts=cuts, pitch=lambda P: np.where(F.arch_end(P) < 0.012, 0.0020, 0.0040), dense=crown)
    return frame, fork


def round_post(top, clamp, r, tube_r):
    """A round seat post and the collar that holds it, its bolt behind.
    top: end of the seat tube, clamp: under the saddle, tube_r: of the tube."""
    from common import BB, SD
    out = [blank(pipe(top - SD * 0.03, BB + SD * 0.6900, r, 'satin', 24, 8))]
    f = union(cylinder(BB + SD * 0.660, BB + SD * 0.690, r, ends=0.002), cylinder(clamp - V(0.0150), clamp + V(0.0150), 0.0100, ends=0.0015), k=0.014)
    out.append(blank(solid(f, (-0.0180, 0.8900, -0.2300), (0.0180, 0.9620, -0.1700), 0.0010, 260, 'satin', name='post_head', symmetric=True, lam=0.02, cuts=[(half_space(-SD, BB + SD * 0.668), 0.0004)], pitch=0.004)))
    out.append(lathe([(0, -0.0182), (0.0086, -0.0182), (0.0097, -0.0171), (0.0097, 0.0171), (0.0086, 0.0182), (0, 0.0182)], 20, 'satin', sharp=30 * DEG).move(clamp))
    c, w = top - SD * 0.0105, tube_r + 0.0032
    out.append(aim(lathe([(tube_r, 0), (w - 0.0006, 0.0002), (w, 0.0010), (w, 0.0112), (w - 0.0006, 0.0122), (r + 0.0005, 0.0126), (r - 0.0001, 0.0122)], 32, 'darkmetal', sharp=30 * DEG), SD, (1, 0, 0)).move(c))
    back = V(0, SD[2], -SD[1])
    e = c + SD * 0.0060 + back * (w + 0.0020)
    f = box(e, (0.0080, 0.0052, 0.0040), 0.0014, np.stack([V(1, 0, 0), SD, back]))
    out.append(solid(f, tuple(e - 0.012), tuple(e + 0.012), 0.0008, 130, 'darkmetal', name='ear', lam=0.01, cuts=[(lambda P: 0.0007 - np.abs(P[:, 0]), 0.0002)]))
    out.append(aim(bolt((0, 0, 0), 0.0034, 0.0020, mat='metal', seg=10), (-1, 0, 0)).move(e - V(0.0080)))
    return out
