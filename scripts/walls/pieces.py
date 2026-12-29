# 3. The joinery of the houses, modelled at its true size and seen from the front:
# windows, shutters, doors, garage doors. Three pictures of each sheet:
#   col: how light (r), what (g: 0 metal, 0.5 bare wood, 1 paint), glass (b)
#   nrm: the normal (right, up, towards us)
#   ao:  how open each point is (r), how far forward (g)
# python pieces.py <sheet A to F> 1024 $WALLS_WORK/out   (with Blender's bpy)
import bpy, bmesh, sys, math, os, json
import numpy as np
from mathutils import Matrix, Vector
from random import Random

SHEET, SIZE, OUT = sys.argv[1], int(sys.argv[2]), sys.argv[3]
W = 3.2  # metres across a sheet
SP = os.environ.get('WALLS_WORK', 'walls-work')
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rnd = Random(7 + ord(SHEET))

MATS = ['paint', 'varnish', 'pvc', 'iron', 'steel', 'glass', 'wood', 'plastic', 'rubber', 'leaf']
V, F, FM, FR, FG = [], [], [], [], []


def add(bm, mat, grain='v', r=None):
    r = rnd.random() if r is None else r
    base = len(V)
    bm.verts.ensure_lookup_table()
    for v in bm.verts:
        V.append((v.co.x, v.co.y, v.co.z))
    for f in bm.faces:
        F.append([base + v.index for v in f.verts])
        FM.append(MATS.index(mat))
        FR.append(r)
        FG.append(1.0 if grain == 'h' else 0.0)
    bm.free()


def box(x0, x1, z0, z1, y0, y1, mat, bevel=0.003, seg=2, grain='v', rx=0.0, ry=0.0, r=None):
    """x across, z up, y: towards us when smaller"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    s = (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0))
    for v in bm.verts:
        v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(s) * 0.45), segments=seg, profile=0.5, affect='EDGES')
    M = Matrix.Translation(c) @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
    for v in bm.verts:
        v.co = M @ v.co
    bm.verts.index_update()
    add(bm, mat, grain, r)


def rod(p, q, rad, mat, n=12):
    bm = bmesh.new()
    a, b = Vector(p), Vector(q)
    d = b - a
    bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=rad, radius2=rad, depth=d.length)
    M = Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    for v in bm.verts:
        v.co = M @ v.co
    bm.verts.index_update()
    add(bm, mat)


def ball(x, y, z, rad, mat, sq=1.0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=rad)
    for v in bm.verts:
        v.co = Vector((v.co.x + x, v.co.y * sq + y, v.co.z + z))
    bm.verts.index_update()
    add(bm, mat)


def raised(x0, x1, z0, z1, y, mat, m=0.03, out=0.012, grain='v'):
    """a raised panel: its bevel all round, its field in front"""
    bm = bmesh.new()
    co = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), (x0 + m, y - out, z0 + m), (x1 - m, y - out, z0 + m), (x1 - m, y - out, z1 - m), (x0 + m, y - out, z1 - m)]
    vs = [bm.verts.new(c) for c in co]
    for f in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)):
        bm.faces.new([vs[i] for i in f])
    bm.verts.index_update()
    add(bm, mat, grain)


def moulding(x0, x1, z0, z1, y, mat, w=0.014, out=0.008):
    for a in ((x0, x1, z0, z0 + w), (x0, x1, z1 - w, z1)):
        box(*a, y - out, y + 0.004, mat, 0.005, 3, 'h')
    for a in ((x0, x0 + w, z0, z1), (x1 - w, x1, z0, z1)):
        box(*a, y - out, y + 0.004, mat, 0.005, 3, 'v')


def glass(x0, x1, z0, z1, y):
    box(x0, x1, z0, z1, y, y + 0.004, 'glass', 0)


# ----------------------------------------------------------------- windows ---
# (x, z: the corner of the opening on the sheet; w, h: its size)
def casement(x, z, w, h, mat, rows, stile=0.05, bottom=0.085, y=0.018, bar=0.024, solid=0.0, sag=0.0):
    """one leaf: stiles, rails, glazing bars; rows: panes one above the other"""
    d = 0.036
    box(x, x + stile, z, z + h, y, y + d, mat, 0.004, 2, 'v')
    box(x + w - stile, x + w, z, z + h, y, y + d, mat, 0.004, 2, 'v')
    box(x + stile - 0.004, x + w - stile + 0.004, z + h - stile, z + h, y + 0.0005, y + d, mat, 0.004, 2, 'h')
    zb = z + bottom
    box(x + stile - 0.004, x + w - stile + 0.004, z, zb, y + 0.0005, y + d, mat, 0.004, 2, 'h')
    if solid > 0:
        zp = zb + solid
        box(x + stile - 0.004, x + w - stile + 0.004, zp, zp + 0.075, y + 0.0005, y + d, mat, 0.004, 2, 'h')
        box(x + stile, x + w - stile, zb, zp, y + 0.02, y + 0.03, mat, 0, 1, 'v')
        raised(x + stile + 0.012, x + w - stile - 0.012, zb + 0.012, zp - 0.012, y + 0.02, mat, 0.03, 0.01)
        moulding(x + stile, x + w - stile, zb, zp, y + 0.016, mat)
        zb = zp + 0.075
    x0, x1, z1 = x + stile, x + w - stile, z + h - stile
    glass(x0, x1, zb, z1, y + 0.017)
    # the putty round the panes, then the bars
    k = [zb + (z1 - zb) * i / rows for i in range(rows + 1)]
    for i in range(1, rows):
        box(x0 - 0.003, x1 + 0.003, k[i] - bar / 2, k[i] + bar / 2, y + 0.002, y + 0.03, mat, 0.007, 2, 'h')
    for i in range(rows):
        a, b = k[i] + (bar / 2 if i else 0), k[i + 1] - (bar / 2 if i < rows - 1 else 0)
        s = 0.0075
        for q in ((x0, x1, a, a + s), (x0, x1, b - s, b)):
            box(*q, y + 0.008, y + 0.02, mat, 0.004, 1, 'h')
        for q in ((x0, x0 + s, a, b), (x1 - s, x1, a, b)):
            box(*q, y + 0.008, y + 0.02, mat, 0.004, 1, 'v')


def frame(x, z, w, h, mat, t=0.04, y=0.0, d=0.07, sill=0.035):
    box(x, x + t, z, z + h, y, y + d, mat, 0.004, 2, 'v')
    box(x + w - t, x + w, z, z + h, y, y + d, mat, 0.004, 2, 'v')
    box(x + t - 0.003, x + w - t + 0.003, z + h - t, z + h, y + 0.0005, y + d, mat, 0.004, 2, 'h')
    box(x + t - 0.003, x + w - t + 0.003, z, z + sill, y + 0.0005, y + d, mat, 0.004, 2, 'h')


def wood_window(x, z, w, h, rows, solid=0.0, mat='paint', leaves=2):
    frame(x, z, w, h, mat)
    a, b, zi, hi = x + 0.036, x + w - 0.036, z + 0.03, h - 0.066
    if leaves == 1:
        casement(a, zi, b - a, hi, mat, rows, solid=solid)
    else:
        m = (a + b) / 2
        casement(a, zi, m - a - 0.001, hi, mat, rows, solid=solid)
        casement(m + 0.001, zi, b - m - 0.001, hi, mat, rows, solid=solid)
        box(m - 0.021, m + 0.021, zi + 0.012, zi + hi - 0.012, 0.004, 0.022, mat, 0.008, 3, 'v')
    # the drip rail at the foot: a rounded nose
    rod((a + 0.004, 0.012, zi + 0.052), (b - 0.004, 0.012, zi + 0.052), 0.022, mat, 16)
    box(a + 0.004, b - 0.004, zi + 0.028, zi + 0.052, -0.008, 0.03, mat, 0.004, 2, 'h')
    for zz in (zi + hi * 0.12, zi + hi * 0.5, zi + hi * 0.88):
        rod((a + 0.002, 0.006, zz - 0.03), (a + 0.002, 0.006, zz + 0.03), 0.006, mat, 8)
        rod((b - 0.002, 0.006, zz - 0.03), (b - 0.002, 0.006, zz + 0.03), 0.006, mat, 8)


def pvc_leaf(x, z, w, h, mat='pvc', t=0.072, y=0.012, bot=None, solid=0.0):
    bot = t if bot is None else bot
    d = 0.05
    for q in ((x, x + t, z, z + h), (x + w - t, x + w, z, z + h)):
        box(*q, y, y + d, mat, 0.007, 3, 'v')
    box(x + t - 0.008, x + w - t + 0.008, z + h - t, z + h, y + 0.0004, y + d, mat, 0.007, 3, 'h')
    box(x + t - 0.008, x + w - t + 0.008, z, z + bot, y + 0.0004, y + d, mat, 0.007, 3, 'h')
    zb = z + bot
    if solid > 0:
        box(x + t, x + w - t, zb, zb + solid, y + 0.018, y + 0.03, mat, 0, 1)
        moulding(x + t, x + w - t, zb, zb + solid, y + 0.014, mat, 0.012, 0.006)
        box(x + t - 0.008, x + w - t + 0.008, zb + solid, zb + solid + t, y + 0.0004, y + d, mat, 0.007, 3, 'h')
        zb += solid + t
    g = (x + t, x + w - t, zb, z + h - t)
    box(g[0], g[1], g[2], g[2] + 0.006, y + 0.012, y + 0.026, 'rubber', 0.001, 1)
    box(g[0], g[1], g[3] - 0.006, g[3], y + 0.012, y + 0.026, 'rubber', 0.001, 1)
    box(g[0], g[0] + 0.006, g[2], g[3], y + 0.012, y + 0.026, 'rubber', 0.001, 1)
    box(g[1] - 0.006, g[1], g[2], g[3], y + 0.012, y + 0.026, 'rubber', 0.001, 1)
    glass(*g, y + 0.02)


def pvc_window(x, z, w, h, leaves=2, solid=0.0):
    frame(x, z, w, h, 'pvc', 0.042, 0.0, 0.07, 0.042)
    a, b, zi, hi = x + 0.036, x + w - 0.036, z + 0.036, h - 0.072
    if leaves == 1:
        pvc_leaf(a, zi, b - a, hi, solid=solid)
    else:
        m = (a + b) / 2
        pvc_leaf(a, zi, m - a - 0.0015, hi, solid=solid)
        pvc_leaf(m + 0.0015, zi, b - m - 0.0015, hi, solid=solid)
        box(m - 0.03, m + 0.03, zi + 0.004, zi + hi - 0.004, 0.004, 0.02, 'pvc', 0.006, 3)
    for q in (0.25, 0.75):  # the drains of the frame
        box(x + w * q - 0.018, x + w * q + 0.018, z + 0.014, z + 0.022, -0.004, 0.01, 'pvc', 0.002, 1)


def alu_window(x, z, w, h):
    frame(x, z, w, h, 'pvc', 0.034, 0.0, 0.08, 0.034)
    a, b, zi, hi, m = x + 0.03, x + w - 0.03, z + 0.03, h - 0.06, x + w / 2
    pvc_leaf(a, zi, m - a + 0.022, hi, t=0.045, y=0.014)
    pvc_leaf(m - 0.022, zi, b - m + 0.022, hi, t=0.045, y=0.044)
    box(m + 0.004, m + 0.016, zi + hi * 0.4, zi + hi * 0.4 + 0.16, 0.006, 0.02, 'rubber', 0.003, 2)


# ---------------------------------------------------------------- shutters ---
def strap(x0, x1, z, y, side):
    """a strap hinge across the boards"""
    box(x0, x1, z - 0.017, z + 0.017, y - 0.005, y + 0.002, 'iron', 0.002, 1)
    e = x0 if side < 0 else x1
    rod((e, y - 0.006, z - 0.035), (e, y - 0.006, z + 0.035), 0.011, 'iron', 10)
    n = 4
    for i in range(n):
        ball(x0 + (x1 - x0) * (i + 0.7) / (n + 0.4), y - 0.005, z, 0.0065, 'iron', 0.6)


def louvred(x, z, w, h, side=-1, solid=0.0):
    t, y, d = 0.062, 0.0, 0.032
    box(x, x + t, z, z + h, y, y + d, 'paint', 0.004, 2, 'v')
    box(x + w - t, x + w, z, z + h, y, y + d, 'paint', 0.004, 2, 'v')
    rails = [(z, z + 0.095), (z + h - 0.075, z + h)]
    if h > 1.7 or solid:
        c = z + (solid if solid else h * 0.44)
        rails.insert(1, (c, c + 0.075))
    for a, b in rails:
        box(x + t - 0.004, x + w - t + 0.004, a, b, y + 0.0006, y + d, 'paint', 0.004, 2, 'h')
    for i in range(len(rails) - 1):
        a, b = rails[i][1], rails[i + 1][0]
        if solid and i == 0:
            box(x + t, x + w - t, a, b, y + 0.014, y + 0.024, 'paint', 0, 1)
            raised(x + t + 0.012, x + w - t - 0.012, a + 0.012, b - 0.012, y + 0.014, 'paint', 0.032, 0.01)
            moulding(x + t, x + w - t, a, b, y + 0.01, 'paint')
            continue
        n = max(2, round((b - a) / 0.041))
        p = (b - a) / n
        for k in range(n):
            zc = a + (k + 0.5) * p
            box(x + t - 0.006, x + w - t + 0.006, zc - 0.026, zc + 0.026, y + 0.0095, y + 0.0185, 'paint', 0.003, 2, 'h', rx=-math.radians(38 + rnd.uniform(-1.5, 1.5)), ry=rnd.uniform(-0.002, 0.002))
    for q in (0.13, 0.86):
        e = x if side < 0 else x + w
        zz = z + h * q
        box(min(e, e - side * 0.085), max(e, e - side * 0.085), zz - 0.014, zz + 0.014, y - 0.005, y + 0.002, 'iron', 0.002, 1)
        rod((e, y - 0.004, zz - 0.034), (e, y - 0.004, zz + 0.034), 0.009, 'iron', 10)


def boarded(x, z, w, h, side=-1, brace=True, bars=2, n=None, heart=False):
    n = n or max(3, round(w / 0.115))
    k = [0.0]
    for i in range(n):
        k.append(k[-1] + rnd.uniform(0.9, 1.1))
    k = [q / k[-1] * w for q in k]
    for i in range(n):
        dy = rnd.uniform(-0.0015, 0.0015)
        box(x + k[i] + 0.0012, x + k[i + 1] - 0.0012, z + rnd.uniform(0, 0.003), z + h - rnd.uniform(0, 0.003), dy, dy + 0.027, 'paint', 0.0045, 2, 'v', ry=rnd.uniform(-0.001, 0.001))
    zz = [z + h * 0.15, z + h * 0.85] if bars == 2 else [z + h * 0.12, z + h * 0.5, z + h * 0.88]
    bw = 0.1
    for c in zz:
        box(x + 0.012, x + w - 0.012, c - bw / 2, c + bw / 2, -0.024, 0.001, 'paint', 0.006, 2, 'h')
        strap(x + (0.0 if side < 0 else w * 0.22), x + (w * 0.78 if side < 0 else w), c, -0.024, side)
    if brace:
        for i in range(len(zz) - 1):
            a, b = (x + 0.05, zz[i] + bw / 2), (x + w - 0.05, zz[i + 1] - bw / 2)
            if side > 0:
                a, b = (x + w - 0.05, zz[i] + bw / 2), (x + 0.05, zz[i + 1] - bw / 2)
            dx, dz = b[0] - a[0], b[1] - a[1]
            L = math.hypot(dx, dz)
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            for v in bm.verts:
                v.co = Vector((v.co.x * 0.095, v.co.y * 0.024, v.co.z * (L + 0.03)))
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.006, segments=2, profile=0.5, affect='EDGES')
            M = Matrix.Translation(((a[0] + b[0]) / 2, -0.0115, (a[1] + b[1]) / 2)) @ Matrix.Rotation(math.atan2(dx, dz), 4, 'Y')
            for v in bm.verts:
                v.co = M @ v.co
            bm.verts.index_update()
            add(bm, 'paint', 'v')


def folding(x, z, w, h):
    """a metal shutter that folds in leaves, small slots pressed in it"""
    n = 3
    for i in range(n):
        a, b = x + w * i / n, x + w * (i + 1) / n
        box(a + 0.0015, b - 0.0015, z, z + h, 0.0, 0.012, 'plastic', 0.003, 2)
        rod((b, -0.001, z), (b, -0.001, z + h), 0.006, 'plastic', 8)
        m = int((h - 0.3) / 0.034)
        for q in range(m):
            zz = z + 0.15 + q * 0.034
            if abs(zz - z - h * 0.5) < 0.05:
                continue
            box(a + 0.03, b - 0.03, zz, zz + 0.02, -0.0065, 0.004, 'plastic', 0.006, 2, rx=math.radians(-20))


def roller(x, z, w, h):
    n = round(h / 0.042)
    p = h / n
    for i in range(n):
        box(x - 0.02, x + w + 0.02, z + i * p + 0.001, z + (i + 1) * p - 0.001, 0.0, 0.014, 'plastic', 0.0065, 4, 'h', rx=math.radians(-3), r=0.3)


def plain(x, z, w, h):
    """closed: the boards seen from the street, with their hinges"""
    n = max(3, round(w / 0.115))
    k = [0.0]
    for i in range(n):
        k.append(k[-1] + rnd.uniform(0.9, 1.1))
    k = [q / k[-1] * w for q in k]
    for i in range(n):
        dy = rnd.uniform(-0.0015, 0.0015)
        box(x + k[i] + 0.0012, x + k[i + 1] - 0.0012, z + rnd.uniform(0, 0.003), z + h - rnd.uniform(0, 0.003), dy, dy + 0.027, 'paint', 0.0045, 2, 'v')
    for c in ([0.15, 0.85] if h < 1.7 else [0.12, 0.5, 0.88]):
        strap(x, x + w * 0.8, z + h * c, 0.0, -1)
    box(x + w - 0.05, x + w - 0.02, z + h * 0.48, z + h * 0.48 + 0.1, -0.012, 0.0, 'iron', 0.003, 2)


def bars_window(x, z, w, h):
    """a new window that imitates small panes: thin white bars"""
    pvc_window(x, z, w, h)
    for a, b in ((x + 0.108, x + w / 2 - 0.074), (x + w / 2 + 0.074, x + w - 0.108)):
        box((a + b) / 2 - 0.011, (a + b) / 2 + 0.011, z + 0.108, z + h - 0.108, 0.026, 0.034, 'pvc', 0.004, 2)
        for q in (1 / 3, 2 / 3):
            zz = z + 0.108 + (h - 0.216) * q
            box(a, b, zz - 0.011, zz + 0.011, 0.026, 0.034, 'pvc', 0.004, 2)


# ------------------------------------------------------------------- doors ---
def handle(x, z, y, mat='steel'):
    box(x - 0.018, x + 0.018, z - 0.11, z + 0.09, y - 0.007, y, mat, 0.004, 2)
    rod((x, y - 0.045, z + 0.03), (x, y, z + 0.03), 0.009, mat)
    rod((x, y - 0.045, z + 0.03), (x + (0.11 if x < 1e9 else 0), y - 0.045, z + 0.03), 0.009, mat)


def door_panelled(x, z, w, h, fan=0.42):
    frame(x, z, w, h, 'paint', 0.05, 0.0, 0.09, 0.0)
    a, b, zi, hd = x + 0.05, x + w - 0.05, z, h - 0.05 - fan
    y, st = 0.03, 0.1
    if fan > 0:
        box(a - 0.003, b + 0.003, z + hd, z + hd + 0.06, 0.0, 0.09, 'paint', 0.006, 2, 'h')
        g = (a, b, z + hd + 0.06, z + h - 0.05)
        glass(*g, 0.045)
        for k in (1 / 3, 2 / 3):
            xx = a + (b - a) * k
            box(xx - 0.012, xx + 0.012, g[2], g[3], 0.022, 0.05, 'paint', 0.006, 2)
        moulding(g[0], g[1], g[2], g[3], 0.038, 'paint', 0.012, 0.01)
    box(a, a + st, zi, zi + hd, y, y + 0.045, 'paint', 0.004, 2, 'v')
    box(b - st, b, zi, zi + hd, y, y + 0.045, 'paint', 0.004, 2, 'v')
    rails = [(zi, zi + 0.17), (zi + 0.62, zi + 0.76), (zi + hd * 0.72, zi + hd * 0.72 + 0.09), (zi + hd - 0.11, zi + hd)]
    for q in rails:
        box(a + st - 0.004, b - st + 0.004, q[0], q[1], y + 0.0006, y + 0.045, 'paint', 0.004, 2, 'h')
    m = (a + b) / 2
    for i in range(3):
        c0, c1 = rails[i][1], rails[i + 1][0]
        if i != 1:
            box(m - 0.045, m + 0.045, c0 - 0.004, c1 + 0.004, y + 0.0006, y + 0.045, 'paint', 0.004, 2, 'v')
            cells = [(a + st, m - 0.045), (m + 0.045, b - st)]
        else:
            cells = [(a + st, b - st)]
        for p0, p1 in cells:
            box(p0, p1, c0, c1, y + 0.026, y + 0.036, 'paint', 0, 1)
            raised(p0 + 0.02, p1 - 0.02, c0 + 0.02, c1 - 0.02, y + 0.026, 'paint', 0.036, 0.015)
            moulding(p0, p1, c0, c1, y + 0.022, 'paint', 0.02, 0.014)
    box(a, b, zi, zi + 0.1, y - 0.014, y + 0.006, 'paint', 0.007, 3, 'h')
    ball(a + 0.055, y - 0.04, zi + 1.02, 0.03, 'steel', 0.8)
    box(a + 0.037, a + 0.073, zi + 0.86, zi + 1.1, y - 0.006, y, 'steel', 0.003, 2)
    box(m - 0.13, m + 0.13, zi + 0.668, zi + 0.712, y - 0.008, y + 0.002, 'steel', 0.003, 2)


def door_boards(x, z, w, h, leaves=1, arch=False, win=False):
    frame(x, z, w, h, 'paint', 0.055, 0.0, 0.09, 0.0)
    a, b = x + 0.055, x + w - 0.055
    hd = h - 0.055
    for lf in range(leaves):
        x0, x1 = a + (b - a) * lf / leaves + 0.002, a + (b - a) * (lf + 1) / leaves - 0.002
        n = max(4, round((x1 - x0) / 0.14))
        k = [0.0]
        for i in range(n):
            k.append(k[-1] + rnd.uniform(0.85, 1.15))
        k = [x0 + q / k[-1] * (x1 - x0) for q in k]
        ztop = z + hd
        zw = ztop - 0.46 if win else ztop
        for i in range(n):
            dy = rnd.uniform(-0.002, 0.002)
            box(k[i] + 0.0015, k[i + 1] - 0.0015, z + 0.004, zw - 0.001, 0.03 + dy, 0.06 + dy, 'paint', 0.005, 2, 'v')
            for c in (z + hd * 0.13, z + hd * 0.82 if not win else zw - 0.12):
                for e in (0.3, 0.7):
                    ball(k[i] + (k[i + 1] - k[i]) * e, 0.028 + dy, c + rnd.uniform(-0.006, 0.006), 0.007, 'iron', 0.5)
        if win:
            box(x0, x1, zw, zw + 0.06, 0.026, 0.06, 'paint', 0.005, 2, 'h')
            box(x0, x1, ztop - 0.06, ztop, 0.026, 0.06, 'paint', 0.005, 2, 'h')
            box(x0, x0 + 0.06, zw, ztop, 0.0255, 0.06, 'paint', 0.005, 2, 'v')
            box(x1 - 0.06, x1, zw, ztop, 0.0255, 0.06, 'paint', 0.005, 2, 'v')
            glass(x0 + 0.06, x1 - 0.06, zw + 0.06, ztop - 0.06, 0.045)
            for q in (1, 2, 3):
                xx = x0 + 0.06 + (x1 - x0 - 0.12) * q / 4
                box(xx - 0.01, xx + 0.01, zw + 0.05, ztop - 0.05, 0.032, 0.05, 'paint', 0.004, 2)
        s = -1 if lf == 0 else 1
        for c in (z + hd * 0.13, (z + hd * 0.82) if not win else zw - 0.12):
            strap(x0 + (0 if s < 0 else (x1 - x0) * 0.3), x0 + (x1 - x0) * (0.7 if s < 0 else 1.0), c, 0.028, s)
    c = b - 0.075 if leaves == 1 else (a + b) / 2 + 0.07
    box(c - 0.03, c + 0.03, z + 0.94, z + 1.14, 0.022, 0.032, 'iron', 0.003, 2)
    rod((c, -0.02, z + 1.08), (c, 0.03, z + 1.08), 0.008, 'iron')
    rod((c - 0.05, -0.02, z + 1.08), (c + 0.05, -0.02, z + 1.08), 0.009, 'iron')
    if leaves == 2:
        m = (a + b) / 2
        box(m - 0.03, m + 0.03, z + 0.01, z + (hd - 0.46 if win else hd) - 0.01, 0.014, 0.034, 'paint', 0.006, 2, 'v')


def door_modern(x, z, w, h):
    frame(x, z, w, h, 'pvc', 0.055, 0.0, 0.09, 0.0)
    a, b, hd = x + 0.055, x + w - 0.055, h - 0.055
    box(a + 0.003, b - 0.003, z + 0.008, z + hd - 0.003, 0.022, 0.07, 'pvc', 0.004, 2)
    for i in range(1, 6):
        zz = z + hd * i / 6
        box(a + 0.005, b - 0.24, zz - 0.0045, zz + 0.0045, 0.0212, 0.0235, 'rubber', 0.001, 1)
    gx = b - 0.2
    glass(gx, gx + 0.11, z + 0.26, z + hd - 0.22, 0.0195)
    moulding(gx - 0.012, gx + 0.122, z + 0.248, z + hd - 0.208, 0.022, 'steel', 0.012, 0.006)
    rod((a + 0.075, -0.03, z + 0.55), (a + 0.075, -0.03, z + 1.65), 0.015, 'steel', 14)
    for q in (0.7, 1.5):
        rod((a + 0.075, -0.03, z + q), (a + 0.075, 0.025, z + q), 0.009, 'steel')
    rod((a + 0.075, 0.012, z + 1.02), (a + 0.075, 0.024, z + 1.02), 0.02, 'steel', 16)


def door_grille(x, z, w, h):
    frame(x, z, w, h, 'paint', 0.05, 0.0, 0.09, 0.0)
    a, b, hd, y, st = x + 0.05, x + w - 0.05, h - 0.05, 0.03, 0.105
    box(a, a + st, z, z + hd, y, y + 0.045, 'paint', 0.004, 2, 'v')
    box(b - st, b, z, z + hd, y, y + 0.045, 'paint', 0.004, 2, 'v')
    for q in ((z, z + 0.16), (z + 0.78, z + 0.93), (z + hd - 0.11, z + hd)):
        box(a + st - 0.004, b - st + 0.004, q[0], q[1], y + 0.0006, y + 0.045, 'paint', 0.004, 2, 'h')
    p0, p1 = a + st, b - st
    box(p0, p1, z + 0.16, z + 0.78, y + 0.026, y + 0.036, 'paint', 0, 1)
    raised(p0 + 0.02, p1 - 0.02, z + 0.18, z + 0.76, y + 0.026, 'paint', 0.04, 0.015)
    moulding(p0, p1, z + 0.16, z + 0.78, y + 0.022, 'paint', 0.02, 0.014)
    g = (p0, p1, z + 0.93, z + hd - 0.11)
    glass(*g, y + 0.028)
    moulding(*g, y + 0.02, 'paint', 0.018, 0.012)
    n = 5
    for i in range(1, n):
        xx = g[0] + (g[1] - g[0]) * i / n
        rod((xx, y + 0.004, g[2]), (xx, y + 0.004, g[3]), 0.0062, 'iron', 8)
    for q in (0.22, 0.78):
        zz = g[2] + (g[3] - g[2]) * q
        rod((g[0], y + 0.002, zz), (g[1], y + 0.002, zz), 0.0062, 'iron', 8)
    cx, cz, R = (g[0] + g[1]) / 2, (g[2] + g[3]) / 2, 0.1
    for i in range(20):
        t0, t1 = i / 20 * 2 * math.pi, (i + 1) / 20 * 2 * math.pi
        rod((cx + R * math.cos(t0), y, cz + R * 1.5 * math.sin(t0)), (cx + R * math.cos(t1), y, cz + R * 1.5 * math.sin(t1)), 0.0062, 'iron', 8)
    box(a + 0.03, a + 0.07, z + 0.9, z + 1.12, y - 0.006, y, 'steel', 0.003, 2)
    rod((a + 0.05, y - 0.045, z + 1.05), (a + 0.05, y, z + 1.05), 0.008, 'steel')
    rod((a + 0.05, y - 0.045, z + 1.05), (a + 0.16, y - 0.045, z + 1.05), 0.008, 'steel')
    box(a, b, z, z + 0.09, y - 0.012, y + 0.006, 'paint', 0.006, 3, 'h')


def garage_sections(x, z, w, h):
    n = 4
    p = h / n
    for i in range(n):
        a, b = z + i * p, z + (i + 1) * p
        box(x - 0.01, x + w + 0.01, a + 0.002, b - 0.002, 0.0, 0.04, 'plastic', 0.004, 2, 'h', r=0.4)
        for q in range(1, 5):
            zz = a + p * q / 5
            box(x - 0.01, x + w + 0.01, zz - 0.004, zz + 0.004, -0.0006, 0.004, 'rubber', 0.001, 1)
    box(x + w / 2 - 0.06, x + w / 2 + 0.06, z + 0.62, z + 0.65, -0.016, 0.0, 'rubber', 0.004, 2)
    box(x - 0.01, x + w + 0.01, z, z + 0.018, -0.002, 0.03, 'rubber', 0.003, 1)


def garage_tilt(x, z, w, h):
    t = 0.05
    frame(x, z, w, h, 'plastic', t, 0.0, 0.07, 0.05)
    n = round((w - 2 * t) / 0.1)
    p = (w - 2 * t) / n
    for i in range(n):
        a = x + t + i * p
        box(a, a + p * 0.62, z + t, z + h - t, 0.012, 0.03, 'plastic', 0.005, 2, r=0.5)
        box(a + p * 0.6, a + p * 1.01, z + t, z + h - t, 0.024, 0.034, 'plastic', 0.0, 1, r=0.5)
    c = x + w / 2
    box(c - 0.05, c + 0.05, z + 0.86, z + 0.98, 0.004, 0.014, 'rubber', 0.003, 2)
    rod((c, -0.02, z + 0.92), (c, 0.01, z + 0.92), 0.01, 'steel')
    rod((c - 0.045, -0.02, z + 0.92), (c + 0.045, -0.02, z + 0.92), 0.009, 'steel')


def meter_box(x, z, w, h):
    box(x, x + w, z, z + h, 0.0, 0.03, 'plastic', 0.008, 3)
    box(x + 0.025, x + w - 0.025, z + 0.025, z + h - 0.025, -0.008, 0.004, 'plastic', 0.006, 3)
    rod((x + w - 0.05, -0.012, z + h / 2), (x + w - 0.05, 0.0, z + h / 2), 0.012, 'rubber', 12)


def vent(x, z, w, h):
    box(x, x + w, z, z + h, 0.0, 0.012, 'plastic', 0.004, 2)
    n = 7
    for i in range(n):
        zz = z + 0.02 + (h - 0.04) * (i + 0.5) / n
        box(x + 0.02, x + w - 0.02, zz - 0.006, zz + 0.006, -0.008, 0.006, 'plastic', 0.002, 1, rx=math.radians(-30))
        box(x + 0.02, x + w - 0.02, zz + 0.004, zz + 0.009, -0.0012, 0.004, 'rubber', 0, 1)


def letterbox(x, z, w, h):
    box(x, x + w, z, z + h, -0.12, 0.0, 'plastic', 0.008, 3)
    box(x + 0.03, x + w - 0.03, z + h - 0.085, z + h - 0.05, -0.126, -0.115, 'rubber', 0.002, 1)
    box(x + 0.02, x + w - 0.02, z + 0.02, z + h - 0.11, -0.124, -0.115, 'plastic', 0.004, 2)
    rod((x + w / 2, -0.13, z + h * 0.42), (x + w / 2, -0.12, z + h * 0.42), 0.011, 'steel')


def skylight(x, z, w, h):
    frame(x, z, w, h, 'rubber', 0.055, -0.03, 0.09, 0.055)
    frame(x + 0.05, z + 0.05, w - 0.1, h - 0.1, 'plastic', 0.05, -0.045, 0.06, 0.05)
    glass(x + 0.1, x + w - 0.1, z + 0.1, z + h - 0.1, -0.02)


# ------------------------------------------------------------------ sheets ---
RECTS = {}


def put(name, x, z, w, h, f, *a, scale=1.0, **k):
    # (scale: a large piece is drawn smaller than it is; w, h: its true size)
    RECTS[name] = [round(q, 4) for q in (x, z, w * scale, h * scale, w, h)]
    n = len(V)
    f(x, z, w, h, *a, **k)
    if scale != 1.0:
        for i in range(n, len(V)):
            q = V[i]
            V[i] = (x + (q[0] - x) * scale, q[1] * scale, z + (q[2] - z) * scale)


G = 0.045  # between two pieces
if SHEET == 'A':  # old joinery
    put('wood32', G, G, 1.0, 1.4, wood_window, 3)
    put('french', 1.0 + 2 * G, G, 1.0, 2.15, wood_window, 4, solid=0.45)
    put('small', 2.0 + 3 * G, G, 0.62, 0.82, wood_window, 2, leaves=1)
    put('farm', 2.0 + 3 * G, 0.82 + 2 * G, 0.85, 1.05, wood_window, 2)
    put('chalet', 2.0 + 3 * G, 1.87 + 3 * G, 1.02, 1.06, wood_window, 2, mat='varnish')
    put('tall', G, 1.4 + 2 * G, 0.95, 1.62, wood_window, 4)
    put('wide1', 1.0 + 2 * G, 2.15 + 2 * G, 0.98, 0.8, wood_window, 1)
elif SHEET == 'B':  # plastic
    put('pvc', G, G, 1.2, 1.3, pvc_window)
    put('pvcdoor', 1.2 + 2 * G, G, 1.3, 2.15, pvc_window)
    put('pvcsmall', 2.5 + 3 * G, G, 0.5, 0.75, pvc_window, leaves=1)
    put('sky', 2.5 + 3 * G, 0.75 + 2 * G, 0.52, 0.8, skylight)
    put('pvctall', G, 1.3 + 2 * G, 1.1, 1.66, pvc_window)
    put('pvcbars', 1.2 + 2 * G, 2.15 + 2 * G, 1.25, 1.3, bars_window, scale=0.7)
    put('chaletdoor', 2.5 + 3 * G, 1.55 + 3 * G, 1.0, 2.15, wood_window, 3, solid=0.5, mat='varnish', scale=0.5)
elif SHEET == 'C':  # doors
    put('panelled', G, G, 0.98, 2.45, door_panelled)
    put('boards', 0.98 + 2 * G, G, 0.95, 2.1, door_boards)
    put('modern', 1.93 + 3 * G, G, 0.95, 2.15, door_modern)
    put('letter', 0.98 + 2 * G, 2.15 + 2 * G, 0.36, 0.3, letterbox)
    put('shed', 1.34 + 3 * G, 2.15 + 2 * G, 1.6, 0.8, alu_window)
elif SHEET == 'D':  # a garage, a large sliding window, the last door
    put('sections', G, G, 2.4, 2.05, garage_sections, scale=0.84)
    put('patio', G, 1.722 + 2 * G, 2.4, 2.15, alu_window, scale=0.62)
    put('grille', 2.016 + 2 * G, G, 0.98, 2.15, door_grille)
    put('meter', 2.016 + 2 * G, 2.15 + 2 * G, 0.36, 0.52, meter_box)
    put('vent', 2.016 + 2 * G, 2.67 + 3 * G, 0.18, 0.18, vent)
    put('roll', 2.376 + 3 * G, 2.15 + 2 * G, 0.5, 0.84, roller)
elif SHEET == 'E':  # shutters: the left leaf of each
    put('louvre', G, G, 0.5, 1.4, louvred)
    put('zed', 0.5 + 2 * G, G, 0.5, 1.4, boarded)
    put('bars', 1.0 + 3 * G, G, 0.5, 1.4, boarded, brace=False)
    put('half', 1.5 + 4 * G, G, 0.5, 1.4, louvred, solid=0.5)
    put('fold', 2.0 + 5 * G, G, 0.42, 1.4, folding)
    put('plain', 2.42 + 6 * G, G, 0.46, 1.4, plain)
    put('louvreT', G, 1.4 + 2 * G, 0.5, 2.15, louvred, scale=0.76)
    put('zedT', 0.38 + 2 * G, 1.4 + 2 * G, 0.5, 2.15, boarded, bars=3, scale=0.76)
    put('barsT', 0.76 + 3 * G, 1.4 + 2 * G, 0.5, 2.15, boarded, brace=False, bars=3, scale=0.76)
    put('halfT', 1.14 + 4 * G, 1.4 + 2 * G, 0.5, 2.15, louvred, solid=0.7, scale=0.76)
    put('foldT', 1.52 + 5 * G, 1.4 + 2 * G, 0.5, 2.15, folding, scale=0.76)
    put('plainT', 1.9 + 6 * G, 1.4 + 2 * G, 0.5, 2.15, plain, scale=0.76)
elif SHEET == 'F':  # large doors
    put('barn', G, G, 2.6, 2.6, door_boards, leaves=2, scale=0.61)
    put('garagew', 1.586 + 2 * G, G, 2.4, 2.1, door_boards, leaves=2, win=True, scale=0.61)
    put('tilt', 1.586 + 2 * G, 1.281 + 2 * G, 2.4, 2.05, garage_tilt, scale=0.61)
    put('alu', G, 1.586 + 2 * G, 1.9, 1.25, alu_window, scale=0.82)
json.dump({'w': W, 'rects': RECTS}, open(f'{OUT}/{SHEET}.json', 'w'))

# -------------------------------------------------------------------- mesh ---
me = bpy.data.meshes.new('sheet')
me.from_pydata(V, [], F)
ob = bpy.data.objects.new('sheet', me)
scene.collection.objects.link(ob)
a = me.attributes.new('rnd', 'FLOAT', 'FACE')
a.data.foreach_set('value', np.array(FR, np.float32))
b = me.attributes.new('grain', 'FLOAT', 'FACE')
b.data.foreach_set('value', np.array(FG, np.float32))
me.polygons.foreach_set('material_index', np.array(FM, np.int32))
me.update()


def img(name):
    im = bpy.data.images.load(f'{SP}/src/{name}')
    im.colorspace_settings.name = 'Non-Color'
    return im


GRAIN = img('rough_wood_Diffuse.jpg')
PEEL = img('peel.png')
OUTS = {}


def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    N, L = t.nodes.new, t.links.new

    def math_(op, x, y=None, clamp=False):
        n = N('ShaderNodeMath')
        n.operation = op
        n.use_clamp = clamp
        for i, q in enumerate((x, y)):
            if q is None:
                continue
            if isinstance(q, (int, float)):
                n.inputs[i].default_value = q
            else:
                L(q, n.inputs[i])
        return n.outputs[0]

    out = N('ShaderNodeOutputMaterial')
    em = N('ShaderNodeEmission')
    L(em.outputs[0], out.inputs[0])
    tc = N('ShaderNodeTexCoord')
    sep = N('ShaderNodeSeparateXYZ')
    L(tc.outputs['Object'], sep.inputs[0])
    at, ag = N('ShaderNodeAttribute'), N('ShaderNodeAttribute')
    at.attribute_name, ag.attribute_name = 'rnd', 'grain'
    r, gr = at.outputs['Fac'], ag.outputs['Fac']
    # along the grain, across it
    inv = math_('SUBTRACT', 1.0, gr)
    along = math_('ADD', math_('MULTIPLY', sep.outputs[2], inv), math_('MULTIPLY', sep.outputs[0], gr))
    across = math_('ADD', math_('MULTIPLY', sep.outputs[0], inv), math_('MULTIPLY', sep.outputs[2], gr))
    # (the depth too: the sides are not one line)
    across = math_('ADD', across, math_('MULTIPLY', sep.outputs[1], 1.0))
    cb = N('ShaderNodeCombineXYZ')
    L(math_('ADD', math_('MULTIPLY', across, 1.6), math_('MULTIPLY', r, 7.31)), cb.inputs[0])
    L(math_('ADD', math_('MULTIPLY', along, 0.8), math_('MULTIPLY', r, 3.17)), cb.inputs[1])
    gt = N('ShaderNodeTexImage')
    gt.image = GRAIN
    L(cb.outputs[0], gt.inputs[0])
    gl = N('ShaderNodeRGBToBW')
    L(gt.outputs[0], gl.inputs[0])
    grain = math_('SUBTRACT', gl.outputs[0], 0.42)
    cp = N('ShaderNodeCombineXYZ')
    # (on the scan, the grain runs from left to right)
    L(math_('ADD', math_('MULTIPLY', along, 1.0), math_('MULTIPLY', r, 9.1)), cp.inputs[0])
    L(math_('ADD', math_('MULTIPLY', across, 1.7), math_('MULTIPLY', r, 5.7)), cp.inputs[1])
    pt = N('ShaderNodeTexImage')
    pt.image = PEEL
    L(cp.outputs[0], pt.inputs[0])
    noise = N('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 3.1
    noise.inputs['Detail'].default_value = 4.0
    L(tc.outputs['Object'], noise.inputs['Vector'])
    nz = noise.outputs[0]
    lum, what, glassy, height = None, 1.0, 0.0, None
    tone = math_('ADD', math_('MULTIPLY', r, 0.1), 0.95)
    if name in ('paint', 'varnish'):
        # the paint has gone where the wood swells: here and there, more at the edges of the sheet's patches
        w = math_('SUBTRACT', math_('ADD', math_('MULTIPLY', pt.outputs[0], 0.7), math_('MULTIPLY', nz, 1.6)), 1.42 if name == 'paint' else 1.8)
        w = math_('MULTIPLY', w, 9.0, True)
        k = 0.5 if name == 'paint' else 1.5
        body = math_('MULTIPLY', math_('ADD', math_('MULTIPLY', grain, k), 0.74), tone)
        bare = math_('MULTIPLY', math_('ADD', math_('MULTIPLY', grain, 1.4), 0.5), 0.7)
        lum = math_('ADD', math_('MULTIPLY', body, math_('SUBTRACT', 1.0, w)), math_('MULTIPLY', bare, w))
        what = math_('SUBTRACT', 1.0, math_('MULTIPLY', w, 0.5))
        height = math_('SUBTRACT', math_('MULTIPLY', grain, 0.0011 if name == 'paint' else 0.0016), math_('MULTIPLY', w, 0.0007))
    elif name in ('pvc', 'plastic'):
        lum = math_('MULTIPLY', math_('ADD', math_('MULTIPLY', nz, 0.06), 0.73), 1.0 if name == 'pvc' else tone)
        height = math_('MULTIPLY', nz, 0.0002)
    elif name == 'iron':
        lum = math_('ADD', math_('MULTIPLY', nz, 0.09), 0.04)
        what = math_('MULTIPLY', math_('SUBTRACT', nz, 0.5, True), 0.9)
        height = math_('MULTIPLY', nz, 0.0006)
    elif name == 'steel':
        lum, what, height = math_('ADD', math_('MULTIPLY', nz, 0.1), 0.42), 0.0, math_('MULTIPLY', nz, 0.0001)
    elif name == 'rubber':
        lum, what, height = math_('ADD', math_('MULTIPLY', nz, 0.02), 0.06), 0.0, math_('MULTIPLY', nz, 0.0001)
    else:
        lum, glassy, height = math_('MULTIPLY', nz, 0.0), 1.0, math_('MULTIPLY', nz, 0.0)
    co = N('ShaderNodeCombineColor')
    for i, q in enumerate((lum, what, glassy)):
        if isinstance(q, (int, float)):
            co.inputs[i].default_value = q
        else:
            L(q, co.inputs[i])
    bump = N('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 1.0
    bump.inputs['Distance'].default_value = 1.0
    L(height, bump.inputs['Height'])
    ns = N('ShaderNodeSeparateXYZ')
    L(bump.outputs[0], ns.inputs[0])
    nc = N('ShaderNodeCombineColor')
    half = lambda q: math_('ADD', math_('MULTIPLY', q, 0.5), 0.5)
    L(half(ns.outputs[0]), nc.inputs[0])
    L(half(ns.outputs[2]), nc.inputs[1])
    L(half(math_('MULTIPLY', ns.outputs[1], -1.0)), nc.inputs[2])
    ao = N('ShaderNodeAmbientOcclusion')
    ao.samples = 8
    ao.inputs['Distance'].default_value = 0.09
    ac = N('ShaderNodeCombineColor')
    L(ao.outputs['AO'], ac.inputs[0])
    L(math_('ADD', math_('MULTIPLY', sep.outputs[1], -4.0), 0.5), ac.inputs[1])
    OUTS[name] = (t, em, {'col': co.outputs[0], 'nrm': nc.outputs[0], 'ao': ac.outputs[0]})
    return m


for n in MATS:
    me.materials.append(material(n))
# a dark ground behind (what is not a piece)
cam = bpy.data.cameras.new('c')
cam.type = 'ORTHO'
cam.ortho_scale = W
co = bpy.data.objects.new('c', cam)
co.location = (W / 2, -5, W / 2)
co.rotation_euler = (math.pi / 2, 0, 0)
scene.collection.objects.link(co)
scene.camera = co
world = bpy.data.worlds.new('w')
scene.world = world
r = scene.render
r.engine = 'CYCLES'
r.resolution_x = r.resolution_y = SIZE
r.resolution_percentage = 100
r.film_transparent = True
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
scene.cycles.use_adaptive_sampling = False
scene.cycles.pixel_filter_type = 'BOX'
scene.cycles.filter_width = 1.0
scene.cycles.max_bounces = 0
scene.view_settings.view_transform = 'Raw'
scene.render.image_settings.file_format = 'OPEN_EXR'
scene.render.image_settings.color_depth = '16'
r.threads_mode = 'FIXED'
r.threads = 4
for pas, spp in (('col', 24), ('nrm', 24), ('ao', 40)):
    if pas not in os.environ.get('PASSES', 'col nrm ao'):
        continue
    for t, em, o in OUTS.values():
        t.links.new(o[pas], em.inputs[0])
    scene.cycles.samples = spp
    f = f'{OUT}/{SHEET}-{pas}.exr'
    r.filepath = f
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(f)
    im.colorspace_settings.name = 'Non-Color'
    p = np.empty(SIZE * SIZE * 4, np.float32)
    im.pixels.foreach_get(p)
    np.save(f'{OUT}/{SHEET}-{pas}.npy', p.reshape(SIZE, SIZE, 4)[::-1].astype(np.float16))  # (row 0: the top)
    os.remove(f)
print('END', SHEET, len(F))
