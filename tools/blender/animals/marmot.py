# The marmot: upright on its hind feet at its burrow (0.46 m), and on its four feet
# (marmotlow) to feed and to run in.
import numpy as np
from sculpt import Body, Tube, Ball, noise, step

DOWN = 0


def fur(k):
    def f(Q, d):
        i = np.flatnonzero(np.abs(d) < .03)
        P = Q[i].astype(float)
        d[i] = d[i] - (k * (noise(P * [1, .6, 1], .022, 1) + .6 * noise(P, .011, 2))).astype(np.float32)
        return np.maximum(d, -Q[:, 1])
    return f


def head(b, c, pitch):
    """c: where the skull is; pitch: how much the nose points up (rad)."""
    a, u = np.array([np.cos(pitch), np.sin(pitch), 0]), np.array([-np.sin(pitch), np.cos(pitch), 0])
    at = lambda x, y=0., z=0.: np.array(c) + a * x + u * y + np.array([0, 0, z])
    b.add(Tube([[*at(-.035), .040, .045, .044, 2.1], [*at(.0), .043, .050, .050, 2.2], [*at(.045), .037, .044, .043, 2.2], [*at(.073), .030, .035, .034, 2.2], [*at(.092), .021, .025, .025, 2.2]], up=u, fine=5, cap=.7), .03)
    b.add(Ball(at(.02, -.018, .032), [.032, .028, .022]), .025)  # (cheeks)
    b.add(Ball(at(-.018, .040, .040), [.008, .016, .013]), .006)
    b.cut(Ball(at(.050, .016, .043), [.010, .009, .008]), .006)
    b.add(Ball(at(.049, .014, .035), .0085), .002)
    return at


HEAD = dict(up=([.022, .405, 0], .02), low=([.235, .145, 0], -.12))


def body(up=True):
    b = Body()
    if up:
        b.add(Tube([[-.030, .040, 0, .085, .080, .098], [-.012, .11, 0, .092, .088, .106], [-.004, .19, 0, .080, .078, .092], [.002, .27, 0, .062, .062, .074], [.008, .335, 0, .056, .056, .064], [.014, .385, 0, .050, .050, .055]], up=[1, 0, 0], fine=6), 0)
        b.add(Tube([[.020, .305, .052, .026, .026, .020], [.050, .240, .072, .020, .020, .017], [.092, .238, .050, .014, .015, .013], [.112, .222, .040, .012, .013, .011], [.118, .200, .037, .007, .008, .009]], up=[1, 0, 0], fine=5), .02)
        b.add(Ball([.015, .070, .072], [.075, .062, .042]), .03)
        b.add(Tube([[-.03, .018, .072, .018, .018, .020], [.04, .014, .078, .015, .015, .019], [.095, .010, .082, .010, .010, .018]], fine=4), .02)
        b.add(Tube([[-.09, .045, 0, .028, .028, .030], [-.15, .026, 0, .024, .024, .030], [-.22, .020, 0, .022, .020, .028], [-.27, .016, 0, .010, .010, .012]], fine=5), .03)
        head(b, *HEAD['up'])
    else:
        b.add(Tube([[-.225, .100, 0, .045, .045, .050], [-.17, .108, 0, .072, .068, .082], [-.08, .115, 0, .080, .078, .094], [.03, .118, 0, .072, .072, .084], [.11, .124, 0, .058, .060, .068], [.17, .134, 0, .052, .054, .060], [.215, .142, 0, .047, .048, .053]], fine=6), 0)
        for st in ([[.095, .105, .055, .035, .035, .026], [.095, .055, .066, .021, .021, .019], [.105, .018, .066, .013, .013, .014], [.128, .008, .067, .011, .008, .015]],
                   [[-.135, .100, .062, .055, .050, .034], [-.125, .055, .080, .034, .034, .026], [-.145, .022, .080, .015, .016, .016], [-.110, .010, .082, .012, .010, .018], [-.080, .008, .083, .009, .008, .016]]):
            b.add(Tube(st, up=[1, 0, 0], fine=5), .025)
        b.add(Tube([[-.23, .10, 0, .028, .028, .030], [-.29, .085, 0, .024, .024, .030], [-.36, .070, 0, .021, .021, .027], [-.41, .062, 0, .010, .010, .012]], fine=5), .025)
        head(b, *HEAD['low'])
    b.after.append(fur(.0035))
    return b


lying = lambda: body(False)


def marks(P, b, lie=False):
    A = np.array(P) * [1, 1, 0] + np.abs(P) * [0, 0, 1]
    c, pitch = HEAD['low' if lie else 'up']
    a, u = np.array([np.cos(pitch), np.sin(pitch), 0]), np.array([-np.sin(pitch), np.cos(pitch), 0])
    t, f = (A - c) @ a, (A - c) @ u
    at = lambda q, r0, r1: 1 - step(r0, r1, np.linalg.norm(A - q, axis=1))
    eye = at(np.array(c) + a * .050 + u * .015 + [0, 0, .038], .009, .0125)
    n = noise(P, .03, 5)
    hd = t > -.03
    if lie:
        hd = hd & (A[:, 1] > .08)
        tail, belly = step(.33, .38, -A[:, 0]), 1 - step(.055, .095, A[:, 1] + .015 * n)
    else:
        hd = hd & (A[:, 1] > .36)
        tail, belly = step(.17, .23, -A[:, 0]), step(.015, .055, A[:, 0] + .015 * n) * (A[:, 1] < .33)
    fixed, coat = np.outer(eye, [.008, .006, .005]), 1 - eye
    # dark: the top of the head, the end of the tail; pale: the muzzle, the belly
    dark = np.maximum(hd * step(-.005, .022, f + .006 * n) * (1 - step(.075, .09, t)), tail)
    white = np.maximum(hd * step(.056, .074, t - .5 * f), .62 * belly * (1 - dark))
    p1 = .5 + .6 * noise(P, .10, 21) + .3 * noise(P, .04, 22)
    return fixed, coat, dark, white, p1, np.full(len(P), .5)


BONES = {'neck': ([.0, .33, 0], None), 'nape': ([.008, .36, 0], 'neck'), 'head': ([.012, .385, 0], 'nape')}
LOW = {'neck': ([.13, .125, 0], None), 'nape': ([.165, .13, 0], 'neck'), 'head': ([.195, .138, 0], 'nape'),
       'arm': ([.095, .10, .055], None), 'thigh': ([-.135, .10, .062], None), 'tail': ([-.225, .10, 0], None)}
REACH, TURNS = .10, 4
BOX = [-.44, -.006, -.14], [.37, .49, .14]
MID, FAR = (.02, .22, 0), 1.25


def weights(P, lie):
    from build import ORDER
    x, y, z = P.T
    W = np.zeros((len(P), len(ORDER)))
    if lie:
        s = x
        k = [step(.09, .15, s), step(.145, .185, s), step(.175, .215, s)]
        for n, x0, w in (('arm', .10, .05), ('thigh', -.125, .06)):
            t = (1 - step(.035, .095, y)) * (1 - step(w * .9, w * 1.35, np.abs(x - x0))) * step(.02, .05, np.abs(z))
            for g, side in ((1, '+'), (-1, '-')):
                W[:, ORDER.index(n + side)] = t * (z * g > 0)
        W[:, ORDER.index('tail')] = step(.205, .25, -x)
    else:
        k = [step(.30, .36, y), step(.345, .375, y), step(.37, .40, y)]
    f = 1 - W.sum(1)
    W[:, 0], W[:, 1], W[:, 2], W[:, 3] = f * (1 - k[0]), f * k[0] * (1 - k[1]), f * k[1] * (1 - k[2]), f * k[2]
    i = np.argsort(-W, 1)[:, :3]
    w = np.take_along_axis(W, i, 1)
    w /= w.sum(1, keepdims=True)
    return i.astype(np.uint8), w[:, :2]


def keep(P):
    return np.full(len(P), .5)
