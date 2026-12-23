# clumps.py <work dir>
# Pieces of crown for the light meshes and for the inside of the detailed
# ones: groups of sprays as they grow on the plants, seen from outside and
# packed closer, with leaves of the right size. They take the places that
# atlas.py left for them.
import sys, os, json, math
import numpy as np
from scipy.ndimage import gaussian_filter, binary_dilation, label
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plant
from plant import UP, unit, perp, density, sky_light
from atlas import CLUMPS, put, save
from species import GROW, SEED
from raster import Tree, DEEP, OUTER

WORK = sys.argv[1]
ONLY = sys.argv[2].split(',') if len(sys.argv) > 2 else None
SS = 5
# how much of the piece must be opaque, and its depth (share of its height)
FULL = {'spruce': (0.82, 0.5), 'pine': (0.70, 0.6), 'oak': (0.76, 0.5), 'birch': (0.72, 0.45), 'hornbeam': (0.84, 0.45), 'box': (0.90, 0.42)}
CENTRE = {'spruce': 6.5, 'pine': 9.5, 'oak': 7.0, 'birch': 8.0, 'hornbeam': 1.1, 'box': 0.45}
X, Y, Z = np.eye(3)


def mesh_of(cards, grid):
    """The cards alone, as a mesh that raster.py can draw."""
    m = plant.Mesh()
    for c in cards:
        m.card(c, c['rows'])
    P, N, U, T, E, S, I = m.arrays()
    ao, bent = sky_light(E, grid)
    b = bent / np.maximum(np.linalg.norm(bent, axis=1, keepdims=True), 1e-6)
    n = b * 0.5 + Z * 0.5 + S
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    T[:, 0] = ao
    return dict(P=P, N=n.astype(np.float32), U=U, T=T, S=np.ones((len(P), 4), np.float32), I=I)


def places(groups, grid, kind):
    """The end of each group of sprays, the direction it is seen from, and
    which ones are good: at the outside, neither too high nor too low."""
    tip = np.array([max((c['spine'][-1] for c in g), key=lambda q: math.hypot(q[0], q[2])) for g in groups])
    ao, bent = sky_light(tip, grid)
    norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-6)
    out = norm(bent) * 0.4 + norm(tip - (0, CENTRE[kind], 0))
    if kind == 'spruce':
        out[:, 1] = 0  # tiers are level: always seen from the side
    out = norm(out)
    y = (tip[:, 1] - tip[:, 1].min()) / np.ptp(tip[:, 1])
    return tip, out, np.nonzero((ao > np.median(ao)) & (np.abs(out[:, 1]) < 0.8) & (y > 0.10) & (y < 0.88))[0]


def main():
    plant.load_cards(WORK)
    z = np.load(os.path.join(WORK, 'cards.npz'))
    col, nrm, alp = (z[k].astype(np.float32) for k in ('col', 'nrm', 'alpha'))
    cards = dict(plant.CARDS)
    for kind, sizes in CLUMPS.items():
        if ONLY and kind not in ONLY:
            continue
        tall = sizes['clump'][2] > 1.4
        rng = np.random.default_rng(SEED[kind])
        t = GROW[kind](rng)
        for c in t.cards:
            c['rnd'] = float(rng.random())
        grid = density(t.cards, 0.25 if tall else 0.12)
        groups = {}
        for c in t.cards:
            groups.setdefault(c['group'], []).append(c)
        whole = list(groups.values())
        # (a branch of the spruce is longer than a small piece: its ends then)
        single = [[c] for c in t.cards if '_end' in c['spray']] if kind == 'spruce' else whole
        print(f'  {kind}: {len(t.cards)} sprays in {len(whole)} groups, {len(t.wood)} branches', flush=True)
        for size, q in ((z, q) for z in sizes for q in range(sizes[z][0])):
            groups = whole if size == 'clump' else single
            if q == 0:
                tip, out, good = places(groups, grid, kind)
            _, w, h, ppm = sizes[size]
            full, deep = FULL[kind]
            full, deep = (full, deep * h) if size == 'clump' else (full * 0.90, deep * h * 1.3)
            n = f'{kind}_{size}_{"abcde"[q]}'
            rng = np.random.default_rng(100 * SEED[kind] + q + 50 * (size == 'tuft'))
            ph = rng.uniform(0, 6.28, 4)
            sel, tries, pic = [], 0, np.zeros((60, 60), bool)
            win = (-w / 2, -h / 2, w / 2, h / 2)
            while True:
                for _ in range(12 if size == 'clump' else 5):
                    tries += 1
                    i = good[rng.integers(len(good))]
                    g = groups[i]
                    back = out[i]
                    right = unit(np.cross(UP, back))
                    R = np.array([right, np.cross(back, right), back])  # tree -> clump
                    pts = np.concatenate([plant.reach(c) for c in g]) @ R.T
                    lo, hi = pts.min(0), pts.max(0)
                    # somewhere in the piece, its tip not too far back
                    a, r = rng.uniform(0, 6.28), rng.random() ** 0.38
                    at = np.array([math.cos(a) * r * (w - hi[0] + lo[0]) / 2, math.sin(a) * r * (h - hi[1] + lo[1]) / 2, rng.uniform(-0.6, 0.4) * deep])
                    mv = at - np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]])
                    p = pts + mv
                    x, y = p[:, 0] / (w * 0.5), p[:, 1] / (h * 0.5)
                    b = np.arctan2(y, x)
                    # (a few of them stand out of the others, and the outline
                    # goes in and out: a piece of crown is not a ball)
                    if ((np.abs(x) ** 2.8 + np.abs(y) ** 2.8) ** (1 / 2.8) * (1.10 + 0.09 * np.sin(2 * b + ph[0]) + 0.09 * np.sin(3 * b + ph[1]) + 0.08 * np.sin(5 * b + ph[2]) + 0.05 * np.sin(9 * b + ph[3]))).max() > rng.choice([0.80, 0.90, 1.12]) or max(np.abs(x).max(), np.abs(y).max()) > 0.985:
                        continue
                    # rather where there are holes left
                    px, py = np.clip((x * 0.5 + 0.5) * pic.shape[1], 0, pic.shape[1] - 1), np.clip((0.5 - y * 0.5) * pic.shape[0], 0, pic.shape[0] - 1)
                    if pic[int(py.min()): int(py.max()) + 1, int(px.min()): int(px.max()) + 1].mean() > full * 0.96:
                        continue
                    for c in g:
                        sel.append({**c, 'spine': c['spine'] @ R.T + mv, 'side': R @ c['side']})
                if len(sel) < 4:
                    if tries > 4000:
                        raise SystemExit(f'{n}: nothing fits')
                    continue
                tr = Tree(WORK, mesh=mesh_of(sel, density(sel, 0.2 if tall else 0.10)))
                pic = tr.draw(X.astype(np.float32), Y.astype(np.float32), Z.astype(np.float32), win, 120, round(120 * h / w))[1] >= 0
                body = gaussian_filter(pic.astype(float), 5) > 0.45
                cover = pic[body].mean() if body.any() else 0
                if (cover > full and body.mean() > (0.50 if size == 'clump' else 0.42)) or tries > 6000:
                    break
            cell = cards[n]['cell']
            x, y, cw, ch = cell
            s = tr.shade(*tr.draw(X.astype(np.float32), Y.astype(np.float32), Z.astype(np.float32), win, cw * SS, ch * SS))
            m = s['mask']
            down = lambda v: v.reshape(ch, SS, cw, SS, *v.shape[2:]).mean((1, 3))

            def layer(v):
                f = np.zeros((ch * SS, cw * SS) + v.shape[1:], np.float32)
                f[m] = v
                return down(f)
            a = down(m.astype(np.float32))
            # (without the crumbs beside it)
            lab, _ = label(binary_dilation(a > 0.25, iterations=2))
            a *= lab == np.bincount(lab.ravel())[1:].argmax() + 1
            a[[0, -1]] = 0
            a[:, [0, -1]] = 0
            k = 1 / np.maximum(a, 1e-3)[..., None]
            shade = np.clip(s['ao'] / s['ao'].mean(), 0.30, 1.6) ** 0.7
            leaves = s['rgb'] / (DEEP + (OUTER - DEEP) * s['ao'][:, None])
            # (as bright as the sprays it is made of)
            shade *= leaves.sum() / (leaves * shade[:, None]).sum()
            c = layer(leaves * shade[:, None]) * k
            nn = layer(s['N'][:, :2]) * k
            # the number of a leaf, and if it is one: those of a single sample
            f, some = np.zeros((ch * SS, cw * SS, 2), np.float32), np.zeros((ch * SS, cw * SS), bool)
            f[m] = np.stack([s['leaf'], s['num']], -1)
            some[m] = True
            one, got = np.zeros((ch, cw, 2), np.float32), np.zeros((ch, cw), bool)
            for dy, dx in [(2, 2), (1, 3), (3, 1), (1, 1), (3, 3), (0, 2), (4, 2), (2, 0), (2, 4), (0, 0), (4, 4), (0, 4), (4, 0)]:
                u = some[dy::SS, dx::SS] & ~got
                one[u] = f[dy::SS, dx::SS][u]
                got |= u
            put(WORK, col, nrm, alp, cards, n, (x, y), c, nn, one[..., 0], one[..., 1], a, (-w / 2, -h / 2, w, h))
            cards[n]['cell'] = cell
            print(f'    {n:18s} {len(sel):3d} sprays, covers {cards[n]["cover"]:.2f} of {w} x {h} m, {cover:.2f} inside', flush=True)
    save(WORK, cards, col, nrm, alp)


main()
