"""The old bikes: the steel one (acier.py) with other numbers. A bike keeps its
frame; what they share (forks, bars, wheels, saddle, gear) is in kit_classic.py.

setup(name) changes the numbers acier.py reads, then gives what build.py asks of
a model. Without it acier.py is the first steel bike, as it always was.
"""
import types

import numpy as np

# Lengths in metres.
#  r      radii of the top, down, seat and head tubes
#  drop   how much lower than the head end the top tube meets the seat tube
#  arch   how much the seat stays bend outwards, and back, on their way down
#  lug    material of the lugs; None: tubes simply joined
#  tubes  material of the tubes (the down tube keeps its paint and its name)
#  chrome how much of the ends of the chain stays and of the seat stays is bare
#  panel  light panel on the seat tube: from, to (parts of its length)
#  logo   print on the down tube, how far along, how long
P = dict(r=(0.0131, 0.0146, 0.0146, 0.0180), drop=0.0, arch=0.0, lug='metal', tubes='paint', chrome=(-0.105, -0.070), panel=(0.600, 0.790), logo=('small', 0.345, 0.262))

#  fork   node of the kit: '' the first one, 'w' wide, 's' straight
#  rim    '' alloy; 'b' smaller, for fat tyres; '50', '35' deep
#  hub    '' small flanges, 'h' tall ones
#  brake  '' on the alloy rim, 'b' long arms, 'd' on a deep rim, None
#  seat   'leather' or 'racing'
#  bars   nodes of the kit on the bar
#  adds   other nodes of the kit: {node: [names]}
#  one    single speed
BIKES = {
    # levers on the down tube, straps on the pedals, cables in the wind
    'annees70': dict(P=dict(panel=(0.40, 0.86), chrome=(-0.105, -0.140), logo=('logo', 0.305, 0.300)), hub='h', bars=['levers', 'loops'], adds={'frame': ['c_shift', 'c_bottle_d', 'c_bottle_s'], 'pedal_right': ['clip_right'], 'pedal_left': ['clip_left']}),
    # thin tubes without lugs, a sloping top tube, gears in the brake levers
    'annees90': dict(P=dict(r=(0.0127, 0.0143, 0.0143, 0.0178), drop=0.0560, lug=None, chrome=(0, 0), panel=None, logo=('logo', 0.335, 0.360)), rim='35', brake='d', seat='racing', bars=['levers', 'cables', 'shiftloops', 'comp'], adds={'frame': ['c_bottle_d', 'c_bottle_s']}),
    # chrome from end to end, stays that curve
    'dolcevita': dict(P=dict(arch=0.0170, chrome=(-0.330, -0.400), panel=(0.30, 0.70), logo=('small', 0.345, 0.300)), hub='h', bars=['levers', 'cables'], adds={'frame': ['c_bottle_d'], 'pedal_right': ['clip_right'], 'pedal_left': ['clip_left']}),
    # two flasks on the bar, a pump under the top tube, a spare tyre under the saddle
    'annees50': dict(P=dict(panel=(0.70, 0.88), chrome=(0, 0), logo=('small', 0.320, 0.262)), hub='h', bars=['levers', 'loops', 'flasks'], adds={'frame': ['c_pump', 'c_spare', 'c_shift'], 'pedal_right': ['clip_right'], 'pedal_left': ['clip_left']}),
    # one gear, no brakes, wooden rims, fat tyres
    'pionnier': dict(P=dict(r=(0.0125, 0.0135, 0.0135, 0.0170), lug='paint', chrome=(0, 0), panel=None), fork='w', rim='b', brake=None, one=True, bars=['grips', 'carbide'], adds={'frame': ['c_spare', 'c_pouch'], 'pedal_right': ['clip_right'], 'pedal_left': ['clip_left']}),
    # mudguards, a rack in front and its bag, fat tyres on smaller rims
    'porteur': dict(P=dict(panel=None, chrome=(0, 0), logo=('small', 0.345, 0.262)), fork='w', rim='b', brake='b', bars=['levers', 'cables', 'rack'], adds={'frame': ['c_guard', 'c_pump', 'c_bottle_d']}),
    # nothing but a frame and two wheels
    'pignonfixe': dict(P=dict(r=(0.0143, 0.0170, 0.0146, 0.0186), drop=-0.0160, lug=None, chrome=(0, 0), panel=None, logo=('logo', 0.330, 0.390)), fork='s', rim='50', brake=None, one=True, seat='racing', bars=['grips'], adds={'pedal_right': ['clip_right'], 'pedal_left': ['clip_left']}),
    # fat tubes of carbon glued in polished lugs
    'carbone99': dict(P=dict(r=(0.0158, 0.0196, 0.0148, 0.0200), tubes='carbon', chrome=(-0.050, -0.045), panel=None, logo=('logo', 0.335, 0.350)), fork='s', rim='50', brake='d', seat='racing', bars=['levers', 'cables', 'comp'], adds={'frame': ['c_bottle_d', 'c_bottle_s']}),
}
RIM_END = {'': 0.2992, 'b': 0.2842, '35': 0.2815, '50': 0.2665}
TRACK = {'': (0.3105, 0.0098), 'b': (0.2955, 0.0098), 'd': (0.3080, 0.0147)}  # where the pads press


def setup(name):
    b = dict(fork='', rim='', hub='', brake='', seat='leather', bars=[], adds={}, one=False)
    b.update(BIKES[name])
    P.update(b['P'])
    import frame as F
    clamp = F.CLAMP
    import acier as A
    import parts as K
    import decals
    from parts import V, pipe, unit, loft
    from common import BB, FA, HB, HD, HT, RA, SD
    M = types.SimpleNamespace()
    M.CONTEXT = lambda: A.tubes()

    def nodes():
        decals.SPLIT_N = unit(V(0, -1, 0))
        decals.SPLIT_AT = decals.SPLIT_FORK = V(0, -9, 0)
        down, seat, top, head, *stays = A.tubes()
        out = []
        zone, along, length = P['logo']
        out += decals.apply(down, decals.both_sides(zone, BB + A.D_DIR * along, A.D_DIR, A.D_UP, length))
        if P['panel']:
            a, c = (x * A._k for x in P['panel'])
            low, rest = A.plated(K.blank(seat), BB, SD, a, 'x')
            rest.mat = 'paint'
            mid, high = A.plated(rest, BB, SD, c, 'x')
            high.mat = 'paint'
            out += [low, K.ink(mid), high]
            for s in (a - 0.0065, c + 0.0040):
                out.append(K.ink(K.band(BB, A.SEAT_TOP, A.R_SEAT + 0.0002, s, s + 0.0025, 'paint')))
        else:
            seat.mat = P['tubes']
            out.append(K.blank(seat) if seat.mat == 'paint' else seat)
        top.mat = P['tubes']
        out.append(K.blank(top) if top.mat == 'paint' else top)
        c, n = F.on_surface(A.head_f, HB + (HT - HB) * 0.47 + A.FWD * 0.05)
        out += decals.apply(head, [decals.Print('badge', c, (-1, 0, 0), HD, 0.0235, n, turn=0.35, reach=0.02, mat='decal')])
        ends = [unit(A.chain_stay.T[-1]), unit(A.seat_stay.T[-1])]
        for i, st in enumerate(stays):
            k, s, S_ = i // 2, -1 if i % 2 else 1, (A.chain_stay, A.seat_stay)[i // 2]
            cut = P['chrome'][k]
            st = K.blank(st)
            parts = A.plated(st, S_.C[-1] * [s, 1, 1], ends[k] * [s, 1, 1], cut) if cut else [st]
            for m in parts:
                m.mat = P['tubes'] if m.mat == 'paint' else m.mat
            out += parts
        if P['lug']:
            for m in A.lugs():
                out.append(K.blank(m) if P['lug'] == 'paint' and m.mat == 'metal' and m.tris > 150 else m)
                if P['lug'] == 'paint' and m.tris > 150:
                    out[-1].mat = 'paint'
        else:
            # (welded: a thin bead where the tubes meet, a collar on the seat tube)
            out.append(K.band(BB, A.SEAT_TOP, A.R_SEAT + 0.0024, A._k + 0.0100, A._k + 0.0228, 'metal', 24))
        shell = A.shell()
        shell.mat = 'metal' if P['tubes'] == 'carbon' else 'paint'
        caps = A.stay_caps()
        if P['lug'] != 'metal':
            for m in caps:
                m.mat = 'paint'
                K.blank(m)
        rear, _ = A.dropouts()
        at, br = A.bridge()
        for m in br:
            m.mat = P['tubes']
        out += [shell] + caps + rear + br
        if b['brake'] is not None:
            track, rim_x = TRACK[b['brake']]
            d = unit((RA - at) * [0, 1, 1])
            o = unit(np.cross(d, V(1, 0, 0)))
            o = o if o[2] < 0 else -o
            bk, j, w = K.rim_brake(at + o * 0.0040, d, o, np.linalg.norm((at - RA)[1:]) - track, rim_x, 'brake_r', hang=0.0095)
            out += bk
            under = lambda t, x=0.0: A.T_HEAD + (A.T_SEAT - A.T_HEAD) * t - V(0, A.R_TOP + 0.0030, 0) + V(x)
            TS = A.T_SEAT
            out.append(K.cable([under(0.17, 0.004), under(0.35), under(0.6), under(0.80, 0.004), TS + V(0.0245, -0.0165, 0.0180), TS + V(0.0315, -0.0200, -0.0300), 0.5 * (TS + V(0.0350, -0.0350, -0.0700)) + 0.5 * (j + w * 0.062), j + w * 0.022, j - w * 0.002], n=30))
            for t in (0.30, 0.52, 0.74):
                p = A.T_HEAD + (A.T_SEAT - A.T_HEAD) * t
                out.append(K.band(p - A.T_DIR * 0.0025, p + A.T_DIR * 0.01, A.R_TOP + 0.0006, 0, 0.0050, 'metal', 20))
        if b['seat'] == 'leather':
            out += A.post()
        else:
            out += K.round_post(A.SEAT_TOP, clamp, 0.0136, A.R_SEAT)
        return {'frame': out}

    M.nodes = nodes
    kit = {'frame': ([['c_nuts']] if b['one'] else [['gear'], ['c_axle']]) + [['c_saddle'] if b['seat'] == 'leather' else ['saddle']], 'steer': [['steer_fork' + b['fork']], ['steer_quill']] + ([] if b['brake'] is None else [['steer_brake' + b['brake']]]) + [['steer_' + n] for n in b['bars']]}
    share = {'steer': (['hood', 'carbon'] if 'levers' in b['bars'] else []) + (['screen'] if 'comp' in b['bars'] else [])}
    for node, names in b['adds'].items():
        kit[node] = kit.get(node, []) + [[n] for n in names]
    M.MORE = ['classic']
    if b['one']:
        import kit_tt
        M.CHAIN = kit_tt.CHAIN
        M.MORE = ['classic', 'tt']
        kit.update({'crank': [['crank1']], 'cassette': [['cog1']], 'jockey_up': [['dot']], 'jockey_low': [['dot']]})
    M.SPECS = {}
    for k in ('rear', 'front'):
        w, r = 'wheel_' + k, b['rim']
        hub = {'': b['hub'], 'b': '35', '35': '35', '50': '50'}[r]
        kit[w] = [[f'c_hub{hub}_{k}']] + {'': [['c_rim'], ['c_tyre']], 'b': [['c_rimb'], ['c_tyreb']], '35': [['rim35']], '50': []}[r]
        share[w] = {'': [], 'b': [], '35': ['tyre'], '50': ['rim', 'tyre']}[r]
        s = flange(A.SPOKES[k], hub)
        M.SPECS[k] = [s['n'], s['hole'], s['cross'], *s['flange'], 0, 0, RIM_END[r]]
    M.KIT, M.SHARE = kit, share
    return M


def flange(s, hub):
    """Tall flanges carry the spokes further out."""
    return dict(s, hole=0.0310, cross=74) if hub == 'h' else s
