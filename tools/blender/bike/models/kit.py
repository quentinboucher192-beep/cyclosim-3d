"""What the bikes of gamme.py share, and that bike.glb has not on its own: the
gear, the saddle, the rear brake, the bottles, two pairs of wheels. Each is a
node that a bike asks for by its name (extras.kit: [name, x, y, z])."""
import numpy as np

import parts as K
from parts import DEG, V, lathe
from common import BB, FA, RA, SD
import frame as F
import decals
import drivetrain as D
import extras as E
import saddle as S
import wheels as W

DEPTH = {
    # (radius, half width) from the bead of the tyre to the spokes
    35: ('satin', [(0.3174, 0.0112), (0.3163, 0.0136), (0.3030, 0.0150), (0.2920, 0.0126), (0.2845, 0.0068)], 0.2815),
    65: ('rim', [(0.3174, 0.0112), (0.3163, 0.0135), (0.2930, 0.0150), (0.2700, 0.0132), (0.2560, 0.0076)], 0.2505),
}


def nodes():
    bf, _ = E.brakes()
    af, _ = E.axles()
    # (its two bolts under the stay are with the frame)
    bf = bf[:-2]
    out = {'gear': D.bearing_cups() + D.rear_derailleur(0.9) + D.front_derailleur(0.9) + af, 'saddle': [q for m in S.build(0.8)['frame'] for q in (decals.saddle(m) if m.mat == 'saddle' else [m])], 'brake': bf}
    b0, sf = F.DT0 + F.DT_DIR * 0.196 + F.DT_UP * 0.0735, E.SF
    b1 = BB + SD * 0.118 + sf * 0.0660
    d = E.bottle(b0, F.DT_DIR, F.DT_UP, 0.0)
    s = E.bottle(b1, SD, sf, -0.012)
    decals.bottle(d[0], 'bottle1')
    decals.bottle(s[0], 'bottle2')
    out['bottle_d'] = d + E.cage(b0, F.DT_DIR, F.DT_UP)
    out['bottle_s'] = s + E.cage(b1, SD, sf)
    for depth, (mat, side, end) in DEPTH.items():
        p = side + [(end, 0)] + [(r, -x) for r, x in side[::-1]]
        rim = lathe(p, 100, mat, sharp=60 * DEG)
        out[f'rim{depth}'] = [K.blank(rim) if mat == 'satin' else rim]
        keep, W.RIM_IN = W.RIM_IN, end
        for k in ('front', 'rear'):
            s = W.SPEC[k]
            # (the track of the rotor and its rivets are those of bike.glb)
            out[f'hub{depth}_{k}'] = W.hub(k) + W.spokes(s) + [W.valve(s)] + [m for m in W.rotor(s) if m.mat == 'darkmetal']
        W.RIM_IN = keep
    for name, l in out.items():
        at = RA if name.endswith('rear') else FA if name[:3] in ('rim', 'hub') else None
        if at is not None:
            for m in l:
                m.move(at)
    return out


ORIGIN = lambda name: RA if name.endswith('rear') else FA if name[:3] in ('rim', 'hub') else V()
