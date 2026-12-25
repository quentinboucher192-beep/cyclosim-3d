"""The file of one of the other bikes: only the parts that are not those of
bike.glb.
  BIKE_CACHE=<folder> <python with bpy> build.py <model> <out.glb> [--quick]
"""
import importlib
import os
import pickle
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
t0 = time.time()
model, path = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(HERE, '..'))
if os.path.exists(os.path.join(HERE, model + '.py')):
    M = importlib.import_module(model)  # (first: it changes the frame that the others read)
else:
    import classic
    M = (classic if model in classic.BIKES else importlib.import_module('gamme')).setup(model)
import ao  # noqa: E402
import decals  # noqa: E402
import glb  # noqa: E402
import hidden  # noqa: E402
import numpy as np  # noqa: E402
from common import FA, HT, RA, V, join  # noqa: E402

ORIGIN = {'wheel_rear': RA, 'wheel_front': FA, 'steer': HT}
KIT = model.startswith('kit')
quick = '--quick' in sys.argv
say = lambda *a: print(f'[{time.time() - t0:.0f} s]', *a, flush=True)


def by_material(parts):
    d = {}
    for m in parts:
        d.setdefault(m.mat, []).append(m)
    return [join(v) for v in d.values()]


def sound(m):
    """No point without a normal (thin ends of rings)."""
    bad = ~(np.linalg.norm(m.n, axis=1) > 0.5)
    if bad.any():
        a, b, c = (m.v[m.f[:, i]] for i in range(3))
        n = np.zeros_like(m.v)
        for i in range(3):
            np.add.at(n, m.f[:, i], np.cross(b - a, c - a))
        m.n[bad] = n[bad] + 1e-12
        m.n[bad] /= np.linalg.norm(m.n[bad], axis=1, keepdims=True)
    return m


def main():
    nodes = {k: [sound(m) for m in v] for k, v in M.nodes().items()}
    same, share = getattr(M, 'SAME', {}), getattr(M, 'SHARE', {})
    say({k: sum(m.tris for m in v) for k, v in nodes.items()})
    for k, (a, names) in same.items():
        d = ORIGIN[k] - ORIGIN[a]
        nodes[k] = nodes[k] + [m.copy().move(d) for m in nodes[a] if m.mat in names]
    # --- occlusion, as for the first bike: its drive train is in the way too
    import drivetrain as D
    groups = dict(nodes)
    solid = [m.copy() for k in ('wheel_rear', 'wheel_front') for m in nodes.get(k, []) if not m.ex.any()]
    drive = getattr(M, 'DRIVE', None) or [m for m in D.cassette()] + [m for m in D.chainrings()[0]]
    groups['still'] = solid + [m.copy() for m in drive]
    if getattr(M, 'KIT', None) or KIT:
        # the parts that come from the files they share are in the way too
        import wheels as W
        groups['still'] += [m.copy().move(a) for a in (RA, FA) for m in (W.rim(), W.tyre())]
    jobs = [(k, [], 0.12) for k in ('wheel_rear', 'wheel_front') if k in nodes] + [('frame', ['steer', 'still'] if 'steer' in nodes else ['still'], 0.22)] + ([('steer', ['frame', 'still'], 0.22)] if 'steer' in nodes else [])
    if KIT:
        import frame as F
        groups['frame'] = M.CONTEXT() if hasattr(M, 'CONTEXT') else F.build(0.5)['frame']
        turns = getattr(M, 'TURNING', lambda k: k[:3] in ('rim', 'hub'))
        jobs = [(k, [] if turns(k) else ['frame'] if k == 'saddle' else ['frame', 'still'], 0.12 if turns(k) else 0.22) for k in nodes]
    ao.bake(groups, jobs, 32 if quick else 256)
    say('occlusion')
    for k in nodes:
        nodes[k], n = hidden.drop(nodes[k])
        say(f'{k}: {n} hidden triangles left out')
        gone = share.get(k, []) + (same[k][1] if k in same else [])
        nodes[k] = [m for m in nodes[k] if m.mat not in gone]
    data = {k: (M.ORIGIN(k) if KIT else ORIGIN.get(k, V()), by_material(v)) for k, v in nodes.items()}
    extras = {} if KIT else {
        'share': share, 'same': {k: {a: n} for k, (a, n) in same.items()}, 'spokes': M.SPECS,
        'split': {'normal': decals.SPLIT_N.tolist(), 'at': [decals.SPLIT_AT.tolist(), (decals.SPLIT_FORK - HT).tolist()]},
    }
    if getattr(M, 'KIT', None):
        extras['kit'] = M.KIT
    if getattr(M, 'MORE', None):
        extras['more'] = M.MORE
    if getattr(M, 'CHAIN', None):
        extras['chain'] = M.CHAIN
    st = glb.write(path, data, {}, extras)
    total = 0
    for k, v in st.items():
        t = sum(a for a, _ in v.values())
        total += t
        print(f'  {k}: {t} triangles', {m: a for m, (a, _) in v.items()})
    say(f'total {total} triangles, {os.path.getsize(path) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
