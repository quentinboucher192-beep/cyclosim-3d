# The sheep: a white mountain ewe, 0.74 m at the withers, half grown wool.
import numpy as np
from sculpt import Body, Tube, Ball, Moved, noise, step

HEAD0, HEAD1 = np.array([.675, .770, 0]), np.array([.865, .590, 0])
AX = (HEAD1 - HEAD0) / np.linalg.norm(HEAD1 - HEAD0)
FRONT = np.array([-AX[1], AX[0], 0])
LONG = np.linalg.norm(HEAD1 - HEAD0)
face = lambda t, f=0.0, z=0.0: HEAD0 + AX * t * LONG + FRONT * f + np.array([0, 0, z])


def wool_at(P):
    """1 where the wool grows, 0 on the short hair of the head and the legs."""
    x, y = P[:, 0], P[:, 1]
    n = noise(P, .05, 3) * .02
    head = (P - HEAD0) @ np.array([.93, .37, 0])
    ear = (np.abs(P[:, 2]) > .075) & (x > .58)
    w = 1 - step(-.055, -.015, head + n)
    w = np.where(ear, 0, w)
    return w * step(.335, .375, y + n + .25 * np.maximum(-x - .30, 0))


def body(legs=True):
    b = Body()
    trunk = []
    for x, t, l, w, at, e in [
        (-.485, .66, .50, .06, .6, 2.0), (-.45, .705, .44, .115, .6, 2.1), (-.37, .735, .385, .160, .58, 2.2), (-.22, .742, .345, .185, .55, 2.2),
        (-.02, .738, .315, .198, .50, 2.1), (.16, .742, .310, .190, .48, 2.1), (.30, .752, .325, .165, .48, 2.1), (.40, .735, .365, .135, .48, 2.0), (.47, .69, .43, .095, .5, 2.0)]:
        y = l + (t - l) * at
        trunk.append([x, y, 0, t - y, y - l, w, e])
    b.add(Tube(trunk, fine=6), 0)
    b.add(Tube([[.32, .60, 0, .155, .175, .125], [.44, .645, 0, .125, .152, .102], [.56, .695, 0, .100, .118, .082], [.645, .728, 0, .078, .088, .067], [.685, .745, 0, .05, .055, .052]], up=[-.5, 1, 0], fine=6), .09)
    if legs:
        standing(b)
    # tail, down to the hocks' height
    b.add(Tube([[-.46, .655, 0, .035, .035, .04], [-.505, .60, 0, .026, .026, .032], [-.515, .50, 0, .022, .022, .028], [-.512, .40, 0, .020, .020, .024], [-.508, .345, 0, .012, .012, .015]], up=[1, 0, 0]), .025)
    H = [(-.02, .030, .050, .050, 2.1), (.14, .044, .068, .058, 2.2), (.32, .048, .082, .057, 2.2), (.48, .047, .072, .047, 2.2), (.66, .041, .054, .036, 2.2), (.82, .035, .044, .031, 2.3), (.93, .031, .038, .030, 2.4), (1.0, .020, .026, .023, 2.3)]
    b.add(Tube([[*face(t), f, j, w, e] for t, f, j, w, e in H], up=FRONT, fine=5, cap=.7), .03)
    b.add(Tube([[*face(.24, .024, .046), .013, .013, .012], [*face(.40, .024, .048), .012, .012, .011]], up=FRONT), .015)
    b.cut(Ball(face(.35, .008, .058), [.016, .015, .009]), .008)
    b.add(Ball(face(.35, .007, .046), .0135), .002)
    b.cut(Ball(face(.945, .020, .022), [.010, .007, .009]), .006)
    b.cut(Tube([[*face(1.03, -.016, 0), .002, .002, .05], [*face(.90, -.017, 0), .002, .002, .05], [*face(.76, -.022, 0), .0015, .0015, .04]], up=FRONT), .006)
    out = np.array([-.045, -.030, .115])
    e0 = face(.12, .008, .050)
    up = np.array([.35, .9, .1])
    b.add(Tube([[*e0, .013, .013, .011], [*(e0 + out * .3), .023, .023, .011], [*(e0 + out * .62), .025, .025, .0095], [*(e0 + out * .88), .017, .018, .008], [*(e0 + out), .008, .008, .0065]], up=up, fine=6), .012)
    b.cut(Tube([[*(e0 + out * .25 + [.011, 0, 0]), .010, .010, .005], [*(e0 + out * .6 + [.0105, 0, 0]), .015, .015, .005], [*(e0 + out * .88 + [.009, 0, 0]), .007, .007, .003]], up=up, fine=6), .004)

    def wool(Q, d):
        # locks: they stand out all over the fleece
        i = np.flatnonzero(np.abs(d) < .09)
        P = Q[i].astype(float)
        P[:, 2] = P[:, 2] * np.sign(P[:, 2] + 1e-9)
        w = wool_at(Q[i])
        warp = P + .012 * np.stack([noise(P, .06, 5), noise(P, .06, 6), noise(P, .06, 7)], 1)
        k = .014 + .0075 * noise(warp * [1, .8, 1], .030, 1) + .010 * noise(P, .11, 2) + .003 * noise(P, .014, 4)
        d[i] = d[i] - (w * k).astype(np.float32)
        return np.maximum(d, -Q[:, 1])

    b.after.append(wool)
    return b


def standing(b):
    leg = [[.285, .52, .100, .10, .10, .055], [.28, .42, .112, .066, .075, .046], [.272, .34, .110, .042, .046, .034], [.274, .27, .105, .027, .029, .025], [.279, .215, .103, .023, .024, .0225],
           [.278, .185, .103, .018, .019, .018], [.275, .12, .103, .0145, .016, .0145], [.277, .080, .103, .018, .021, .0175], [.287, .052, .103, .015, .017, .016], [.294, .036, .103, .019, .020, .0195]]
    b.add(Tube(leg, up=[1, 0, 0], fine=5), .05)
    hind = [[-.33, .56, .085, .11, .13, .06], [-.33, .46, .105, .105, .115, .056], [-.345, .38, .108, .080, .075, .044], [-.385, .31, .104, .044, .045, .030],
            [-.428, .255, .101, .028, .031, .022], [-.436, .215, .101, .022, .024, .020], [-.428, .15, .101, .0165, .018, .016], [-.424, .090, .101, .019, .022, .0185], [-.414, .055, .101, .0155, .017, .0165], [-.407, .036, .101, .019, .020, .0195]]
    b.add(Tube(hind, up=[1, 0, 0], fine=5), .05)
    b.add(Ball([-.452, .272, .101], [.014, .024, .011]), .025)
    for x in (.294, -.407):
        b.add(Tube([[x - .006, .032, .103, .021, .021, .021, 2.4], [x + .008, 0, .103, .034, .025, .026, 2.6]], up=[1, 0, 0], cap=.6), .008)
        b.cut(Tube([[x + .046, .04, .103, .016, .016, .0035], [x + .030, -.006, .103, .026, .026, .0045]], up=[1, 0, 0]), .005)


DOWN = .355


def lying():
    b = Body()
    b.add(Moved(body(False), DOWN, [-.62, .20, -.28], [.95, .98, .28]), 0)
    leg = [[.29, .27, .12, .06, .06, .035], [.33, .17, .150, .05, .05, .036], [.385, .085, .155, .034, .036, .030], [.40, .036, .15, .026, .026, .025], [.33, .024, .14, .018, .018, .018], [.25, .022, .13, .017, .017, .016], [.21, .022, .13, .020, .020, .018], [.17, .023, .13, .022, .022, .022], [.145, .023, .13, .018, .018, .019]]
    b.add(Tube(leg, up=[0, 1, 0], fine=5), .05)
    hind = [[-.34, .28, .11, .09, .09, .05], [-.28, .19, .165, .095, .095, .05], [-.20, .115, .19, .05, .06, .036], [-.27, .07, .195, .034, .036, .027], [-.36, .034, .19, .024, .026, .023], [-.28, .022, .185, .017, .017, .017], [-.20, .022, .18, .020, .020, .018], [-.16, .023, .18, .022, .022, .022], [-.135, .023, .18, .018, .018, .019]]
    b.add(Tube(hind, up=[0, 1, 0], fine=5), .05)
    b.after.append(lambda Q, d: np.maximum(d, -Q[:, 1]))
    return b


def marks(P, b, lie=False):
    Q = np.array(P, float)
    if lie:
        Q[:, 1] += DOWN
    A = Q * [1, 1, 0] + np.abs(Q) * [0, 0, 1]
    x, y, z = A.T
    t, f = (A - HEAD0) @ AX / LONG, (A - HEAD0) @ FRONT
    at = lambda c, r0, r1: 1 - step(r0, r1, np.linalg.norm(A - np.array(c), axis=1))
    head = x > .60
    fixed, coat = np.zeros((len(P), 3)), np.ones(len(P))
    wool = wool_at(A)

    def own(w, c):
        nonlocal coat
        fixed[:] = fixed * (1 - w[:, None]) + np.array(c) * w[:, None]
        coat = coat * (1 - w)
    own(at(face(.35, .010, .050), .0105, .0155) * head, [.012, .009, .006])
    if lie:
        hoof = np.maximum.reduce([1 - step(.028, .038, np.linalg.norm((np.array(P) * [1, 1, 0] + np.abs(P) * [0, 0, 1]) - c, axis=1)) for c in ([.150, .023, .13], [-.14, .023, .18])])
    else:
        hoof = 1 - step(.026, .032, y)
    own(hoof, [.07, .058, .046])
    n = noise(Q, .05, 11) * .5 + noise(Q, .02, 12) * .25
    # dark points: all the short hair; (of a white face) only the nose and around the eyes
    dark = np.maximum(1 - wool, 0)
    white = np.maximum(head * step(.88, .97, t + .02 * n), .55 * head * at(face(.35, .007, .046), .018, .032))
    p1 = .5 + .62 * noise(Q, .30, 21) + .30 * noise(Q, .12, 22)
    return fixed, coat, dark, white, p1, wool


BONES = {'neck': ([.30, .54, 0], None), 'nape': ([.49, .63, 0], 'neck'), 'head': ([.640, .720, 0], 'nape'), 'jaw': ([.705, .665, 0], 'head'),
         'tail': ([-.47, .65, 0], None), 'switch': ([-.515, .50, 0], 'tail'), 'ear': ([.69, .765, .048], 'head'),
         'arm': ([.285, .50, .10], None), 'knee': ([.278, .200, .103], 'arm'), 'foot': ([.277, .078, .103], 'knee'),
         'thigh': ([-.33, .50, .10], None), 'hock': ([-.428, .240, .101], 'thigh'), 'toe': ([-.422, .088, .101], 'hock')}
NECK = dict(line=([.30, .54], [.640, .720]), soft=(.13, .07, .028), base=.0)

BOX = [-.60, -.01, -.27], [.93, .97, .27]
MID = (.15, .42, 0)
FAR = 2.7
REACH, TURNS = .16, 5
SOFT = .07, .09, .028


def leg(P, l):
    x, y, z = P.T
    return 1 - step(.30, .42, x) * step(.28, .36, y) if l == 'arm' else np.ones(len(P))


def tail(P):
    x, y, z = P.T
    return step(.475, .505, -x) * (np.abs(z) < .06) * step(.29, .32, y)


def _head(P):
    return (P - HEAD0) @ AX / LONG, (P - HEAD0) @ FRONT


def jaw(P):
    t, f = _head(P)
    return step(.42, .60, t) * (1 - step(-.023, -.014, f)) * (t < 1.1)


def ear(P):
    t, f = _head(P)
    return step(.056, .072, np.abs(P[:, 2])) * (P[:, 0] > .62) * (t < .45)


def keep(P):
    t, f = _head(P)
    h = (t > -.05) & (P[:, 0] > .62)
    return np.clip(.3 + .55 * h + .3 * (P[:, 1] < .30), 0, 1)
