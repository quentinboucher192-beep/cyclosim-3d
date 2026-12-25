"""Bikes made from a few numbers each: the same axes and the same places for the
rider, other tubes. What they have in common (gear, saddle, rear brake, bottles,
wheels) is in a file of its own, see kit.py; a bike keeps its frame, its fork,
its post and sometimes its bar.

setup(name) changes the module `frame` of the first bike, then gives an object
with what build.py asks of a model.

The rear face of the fork blades, the top of the chain stays and the width of
the seat tube at the front mech do not vary: parts of the kit lie on them.
"""
import math
import types

import numpy as np

import parts as K
from parts import DEG, V, aim, half_space, lathe, near, unit, Sweep
from common import BB, FA, HB, HD, HT, R, RA, SD, smoothstep
import frame as F

L = -math.cos(73.5 * DEG) / math.sin(73.5 * DEG)  # z of the seat tube, per metre up
on_tube = lambda y: (y - BB[1]) * L

# Lengths in metres. Sections: half width, half depth up or forward, down or back.
#  head   the middle of the head tube
#  down   the down tube: its middle, and `e` its exponents (2 round, 4 boxy)
#  top    the top tube: heights in front, in the middle and behind; its half
#         width, its half depth in front and behind; its exponent
#  seat   end of the seat tube along its axis; sections in the middle and at the
#         top; exponent of its back. bow: its middle, that much forward
#  stay   height where the seat stays leave the seat tube; their section; arch:
#         how much they bend outwards on their way down
#  fork   half depth forward at the top, in the middle, at the tip; half width;
#         sway: how much the blades swing forward under the crown
#  post   the seat post; None: a round one
#  hole   an opening through the seat tube: height, half width, half length
#  bar    mono (that of the first bike), vee, wye, plain
#  wheels front, rear: 35, 50 (first bike), 65
#  logo   print, how far along the down tube, how long, how high
#  ends   where the paint ends (ENDS)
#  bands  of ink: (tube, how far along it 0..1, slant in degrees, [(from, to), ...])
ENDS = {
    # a point of the frame, one of the fork, the normal towards the bare carbon
    'all': (V(0, 0.0, -9.0), V(0, 0.0, 9.0), V(0, 0, -1)),
    'rear': (V(0, 0.4700, -0.1400), V(0, 0.5000, 0.5100), V(0, -0.35, -0.937)),
    'low': (V(0, 0.2900, -0.1500), V(0, 0.4500, 0.5350), V(0, -0.7419, -0.6706)),
    'slant': (V(0, 0.5600, -0.0600), V(0, 0.5000, 0.5060), V(0, -0.50, -0.866)),
    'tips': (V(0, 0.4000, -0.3000), V(0, 0.4000, 0.5600), V(0, -0.55, -0.835)),
    # (the front triangle below, all that is above and behind it bare)
    'nose': (V(0, 0.3900, 0.0800), V(0, 0.5000, 0.5100), V(0, 0.50, -0.866)),
}


def bike(**k):
    return {**dict(e=(2.4, 2.2), bow=0.0, arch=0.0, sway=0.0, post=(0.0128, 0.0168, 0.0186, 3.0), hole=None, bar='mono', wheels=(50, 50), bottles=('d', 's'), logo=('logo', 0.335, 0.360, -0.0040), ends='low', bands=[], fork_bands=[]), **k}


BIKES = {
    # --- aero
    # a head tube like a wing, a bar that forks, stays that leave very low
    'fleche': bike(
        head=(0.0172, 0.0400, 0.0860), down=(0.0205, 0.0320, 0.0500), e=(2.7, 2.2), top=((0.7820, 0.7640, 0.7450), (0.0135, 0.0160, 0.0190), 2.6),
        seat=(0.5250, (0.0168, 0.0240, 0.0640), (0.0148, 0.0230, 0.0380), 2.5), bow=0.0100, stay=(0.5250, (0.0052, 0.0125, 0.0135)), fork=(0.0270, 0.0270, 0.0160, 0.0074),
        post=(0.0122, 0.0200, 0.0320, 2.6), bar='wye', wheels=(65, 65), bottles=('d',), logo=('logo', 0.310, 0.380, -0.0080), ends='rear', bands=[('top', 0.80, 28, [(-0.030, 0.004), (0.010, 0.014)])]),
    # a stem open in the middle, a level top tube, the deepest nose
    'lame': bike(
        head=(0.0178, 0.0500, 0.0560), down=(0.0190, 0.0380, 0.0620), e=(2.8, 2.2), top=((0.7960, 0.7920, 0.7860), (0.0150, 0.0185, 0.0190), 2.8),
        seat=(0.5680, (0.0165, 0.0290, 0.0660), (0.0152, 0.0250, 0.0440), 2.5), stay=(0.5900, (0.0052, 0.0150, 0.0155)), fork=(0.0300, 0.0310, 0.0195, 0.0072),
        post=(0.0126, 0.0215, 0.0350, 2.6), bar='vee', wheels=(65, 65), logo=('logo', 0.335, 0.405, -0.0100), bands=[('seat', 0.62, 0, [(-0.034, -0.028), (-0.022, 0.022)])], fork_bands=[(-0.050, -0.040)]),
    # square shoulders, a back that falls to a low seat, stays lower still
    'rafale': bike(
        head=(0.0195, 0.0480, 0.0480), down=(0.0235, 0.0290, 0.0420), e=(4.2, 2.3), top=((0.7960, 0.7720, 0.6900), (0.0165, 0.0165, 0.0180), 3.4),
        seat=(0.4700, (0.0168, 0.0225, 0.0460), (0.0156, 0.0215, 0.0290), 3.4), stay=(0.5300, (0.0054, 0.0125, 0.0120)), fork=(0.0230, 0.0215, 0.0135, 0.0076),
        post=(0.0128, 0.0180, 0.0230, 3.6), wheels=(50, 65), ends='slant', bands=[('down', 0.18, -30, [(-0.012, 0.012)])]),
    # a high level line from the bar to a tall mast, stays that bend as they go
    'faucon': bike(
        head=(0.0180, 0.0340, 0.0700), down=(0.0200, 0.0280, 0.0440), e=(3.2, 2.2), top=((0.7950, 0.7840, 0.7680), (0.0150, 0.0145, 0.0150), 3.0),
        seat=(0.6000, (0.0165, 0.0230, 0.0520), (0.0142, 0.0205, 0.0300), 2.8), stay=(0.5650, (0.0050, 0.0115, 0.0115)), arch=0.0220, fork=(0.0240, 0.0230, 0.0150, 0.0072),
        post=(0.0118, 0.0175, 0.0260, 2.8), wheels=(50, 50), ends='rear', logo=('logo', 0.325, 0.375, -0.0060), bands=[('seat', 0.92, 0, [(-0.016, 0.016)])]),
    # an opening through the seat tube under the saddle
    'cobalt': bike(
        head=(0.0185, 0.0350, 0.0520), down=(0.0225, 0.0290, 0.0410), e=(3.2, 2.2), top=((0.7900, 0.7560, 0.7360), (0.0160, 0.0160, 0.0240), 2.8),
        seat=(0.5350, (0.0168, 0.0260, 0.0560), (0.0160, 0.0350, 0.0560), 2.6), hole=(0.6750, 0.0170, 0.0440), stay=(0.6250, (0.0054, 0.0130, 0.0130)), fork=(0.0240, 0.0230, 0.0150, 0.0074),
        post=(0.0126, 0.0190, 0.0300, 2.8), wheels=(65, 65), ends='tips', bands=[('top', 0.30, -20, [(-0.050, -0.042), (-0.036, 0.0)])]),
    # an arched back, a slender rear
    'eclair': bike(
        head=(0.0185, 0.0330, 0.0560), down=(0.0205, 0.0300, 0.0470), e=(2.6, 2.2), top=((0.7850, 0.8000, 0.7560), (0.0145, 0.0140, 0.0170), 2.5),
        seat=(0.5380, (0.0165, 0.0250, 0.0600), (0.0150, 0.0230, 0.0340), 2.5), stay=(0.5900, (0.0046, 0.0085, 0.0085)), fork=(0.0250, 0.0240, 0.0150, 0.0070),
        post=(0.0122, 0.0190, 0.0280, 2.6), bar='plain', wheels=(65, 65), ends='slant', bottles=('d',), fork_bands=[(-0.030, -0.022)]),
    # small and steep, a very long post
    'mistral': bike(
        head=(0.0190, 0.0340, 0.0460), down=(0.0220, 0.0290, 0.0430), e=(3.4, 2.2), top=((0.7760, 0.7080, 0.6440), (0.0160, 0.0165, 0.0160), 2.8),
        seat=(0.4200, (0.0168, 0.0240, 0.0560), (0.0156, 0.0220, 0.0360), 2.6), stay=(0.6050, (0.0052, 0.0115, 0.0115)), fork=(0.0240, 0.0230, 0.0150, 0.0074),
        post=(0.0124, 0.0195, 0.0320, 2.6), wheels=(50, 65), ends='low', bands=[('top', 0.55, 24, [(-0.040, -0.008), (0.0, 0.004)])], fork_bands=[(-0.060, -0.030)]),
    # the deepest down tube, straight lines
    'comete': bike(
        head=(0.0195, 0.0330, 0.0640), down=(0.0235, 0.0420, 0.0900), e=(3.4, 2.1), top=((0.7800, 0.7600, 0.7360), (0.0170, 0.0290, 0.0260), 3.6),
        seat=(0.5240, (0.0170, 0.0260, 0.0620), (0.0158, 0.0300, 0.0460), 3.0), stay=(0.6550, (0.0056, 0.0110, 0.0110)), fork=(0.0280, 0.0250, 0.0160, 0.0078),
        post=(0.0128, 0.0190, 0.0230, 3.2), wheels=(65, 65), bottles=('d',), logo=('logo', 0.325, 0.420, -0.0150), ends='all', bands=[('seat', 0.50, 0, [(-0.050, -0.044), (-0.038, 0.030)])]),
    # nothing straight: blades, stays and tubes that swing
    'foudre': bike(
        head=(0.0182, 0.0380, 0.0600), down=(0.0215, 0.0290, 0.0480), e=(2.9, 2.2), top=((0.7900, 0.7480, 0.7400), (0.0150, 0.0150, 0.0190), 2.7),
        seat=(0.5240, (0.0166, 0.0250, 0.0580), (0.0152, 0.0230, 0.0360), 2.6), bow=0.0060, stay=(0.6150, (0.0054, 0.0135, 0.0130)), arch=-0.0200, fork=(0.0270, 0.0240, 0.0150, 0.0076), sway=0.0150,
        post=(0.0124, 0.0195, 0.0300, 2.6), wheels=(50, 50), ends='slant', bands=[('top', 0.40, 35, [(-0.012, -0.006), (0.0, 0.014)])], fork_bands=[(-0.040, -0.028), (-0.022, -0.018)]),
    # --- climbing
    'sommet': bike(
        head=(0.0186, 0.0280, 0.0290), down=(0.0212, 0.0220, 0.0255), top=((0.7900, 0.7620, 0.7290), (0.0138, 0.0120, 0.0120), 2.3),
        seat=(0.5070, (0.0166, 0.0180, 0.0205), (0.0154, 0.0172, 0.0186), 2.8), stay=(0.6500, (0.0046, 0.0074, 0.0076)), arch=0.0200, fork=(0.0180, 0.0120, 0.0090, 0.0072),
        post=(0.0126, 0.0152, 0.0162, 3.0), wheels=(35, 35), logo=('small', 0.335, 0.330, 0.0), ends='tips', bands=[('top', 0.88, 24, [(-0.030, -0.006), (0.0, 0.0035)])]),
    # round tubes as they always were
    'plume': bike(
        head=(0.0184, 0.0225, 0.0230), down=(0.0182, 0.0182, 0.0184), e=(2.05, 2.05), top=((0.7930, 0.7760, 0.7580), (0.0134, 0.0134, 0.0134), 2.0),
        seat=(0.5290, (0.0158, 0.0160, 0.0162), (0.0154, 0.0154, 0.0154), 2.0), stay=(0.7300, (0.0042, 0.0058, 0.0058)), fork=(0.0165, 0.0105, 0.0086, 0.0068),
        post=None, bar='plain', wheels=(35, 35), bottles=('d',), logo=('small', 0.345, 0.300, 0.0), ends='all', bands=[('seat', 0.60, 0, [(-0.050, -0.047), (-0.041, 0.041), (0.047, 0.050)])]),
    'equilibre': bike(
        head=(0.0190, 0.0305, 0.0350), down=(0.0225, 0.0250, 0.0310), e=(3.0, 2.2), top=((0.7900, 0.7560, 0.7160), (0.0155, 0.0135, 0.0140), 2.6),
        seat=(0.4960, (0.0166, 0.0200, 0.0290), (0.0156, 0.0190, 0.0215), 3.2), stay=(0.5350, (0.0050, 0.0105, 0.0108)), fork=(0.0190, 0.0150, 0.0105, 0.0074),
        bar='plain', wheels=(50, 50), logo=('logo', 0.335, 0.350, -0.0020), ends='tips', fork_bands=[(-0.040, -0.030), (-0.024, -0.0210)]),
    # a steep top tube, stays that leave low and break their line
    'edelweiss': bike(
        head=(0.0186, 0.0265, 0.0270), down=(0.0205, 0.0205, 0.0230), e=(2.6, 2.6), top=((0.7860, 0.7420, 0.6950), (0.0142, 0.0125, 0.0130), 2.8),
        seat=(0.4720, (0.0162, 0.0175, 0.0190), (0.0154, 0.0165, 0.0170), 2.6), stay=(0.5750, (0.0046, 0.0070, 0.0072)), arch=0.0160, fork=(0.0175, 0.0120, 0.0090, 0.0070),
        post=None, wheels=(35, 35), bottles=('d',), logo=('small', 0.330, 0.330, 0.0), ends='slant', bands=[('top', 0.20, -24, [(-0.012, 0.012)])]),
    # a big square down tube, everything behind it as thin as wire
    'isard': bike(
        head=(0.0190, 0.0290, 0.0320), down=(0.0245, 0.0260, 0.0290), e=(4.0, 3.2), top=((0.7930, 0.7800, 0.7640), (0.0150, 0.0110, 0.0110), 3.0),
        seat=(0.5350, (0.0160, 0.0165, 0.0180), (0.0150, 0.0160, 0.0165), 3.0), stay=(0.7000, (0.0040, 0.0050, 0.0052)), fork=(0.0180, 0.0115, 0.0088, 0.0070),
        post=(0.0126, 0.0145, 0.0150, 2.8), wheels=(35, 35), logo=('logo', 0.335, 0.360, 0.0), ends='slant', bands=[('top', 0.24, -20, [(-0.010, 0.004), (0.010, 0.013)])]),
    'altitude': bike(
        head=(0.0186, 0.0300, 0.0400), down=(0.0205, 0.0230, 0.0330), e=(2.5, 2.2), top=((0.7900, 0.7700, 0.7480), (0.0135, 0.0125, 0.0135), 2.4),
        seat=(0.5280, (0.0160, 0.0190, 0.0300), (0.0142, 0.0175, 0.0200), 2.5), stay=(0.6050, (0.0046, 0.0080, 0.0082)), arch=-0.0100, fork=(0.0200, 0.0160, 0.0110, 0.0070),
        post=(0.0120, 0.0155, 0.0180, 2.6), wheels=(50, 50), logo=('logo', 0.330, 0.330, -0.0040), ends='all', bands=[('seat', 0.77, 0, [(-0.030, 0.0), (0.008, 0.012)])]),
    # top tube and stays in one line, down to the axle
    'neve': bike(
        head=(0.0190, 0.0290, 0.0330), down=(0.0215, 0.0240, 0.0300), e=(2.8, 2.2), top=((0.7900, 0.7520, 0.7020), (0.0145, 0.0130, 0.0140), 2.6),
        seat=(0.4840, (0.0162, 0.0185, 0.0230), (0.0152, 0.0175, 0.0195), 2.8), stay=(0.6760, (0.0048, 0.0090, 0.0090)), arch=0.0060, fork=(0.0190, 0.0140, 0.0100, 0.0072),
        post=(0.0124, 0.0165, 0.0190, 2.8), wheels=(50, 50), bottles=('d',), logo=('logo', 0.335, 0.340, -0.0020), ends='nose', bands=[]),
    # a climber with the front of a fast one, level, a deeper wheel behind
    'galibier': bike(
        head=(0.0188, 0.0350, 0.0520), down=(0.0225, 0.0260, 0.0350), e=(3.6, 2.2), top=((0.7850, 0.7860, 0.7860), (0.0155, 0.0135, 0.0130), 3.0),
        seat=(0.5640, (0.0162, 0.0180, 0.0210), (0.0152, 0.0170, 0.0185), 3.0), stay=(0.6550, (0.0046, 0.0078, 0.0078)), fork=(0.0220, 0.0180, 0.0120, 0.0074),
        post=(0.0126, 0.0160, 0.0175, 3.0), wheels=(35, 50), logo=('logo', 0.330, 0.355, -0.0040), ends='rear', bands=[('top', 0.14, 0, [(-0.012, 0.030), (0.036, 0.039)])]),
    # a mast that goes on up to the saddle
    'aigle': bike(
        head=(0.0184, 0.0265, 0.0280), down=(0.0205, 0.0215, 0.0240), e=(2.5, 2.3), top=((0.7900, 0.7780, 0.7520), (0.0135, 0.0120, 0.0125), 2.4),
        seat=(0.6420, (0.0160, 0.0180, 0.0200), (0.0146, 0.0165, 0.0180), 2.7), stay=(0.6650, (0.0044, 0.0068, 0.0068)), fork=(0.0175, 0.0120, 0.0090, 0.0070), sway=0.0060,
        post=(0.0122, 0.0140, 0.0150, 2.7), bar='plain', wheels=(35, 35), bottles=('d',), logo=('small', 0.335, 0.340, 0.0), ends='tips', bands=[('seat', 0.90, 0, [(-0.050, -0.046), (-0.040, 0.026)])]),
}

RIM_IN = {35: 0.2815, 50: 0.2665, 65: 0.2505}


def tubes(p):
    """The lines of the bike, given to the module `frame`."""
    w, f, r = p['head']
    F.head_tube = Sweep([HB - HD * 0.012, HT + HD * 0.018], [
        [0.0, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
        [0.07, 0.0245, 0.0310, 0.0370, 2.1, 2.6],
        # (flush with the crown for a while: the nose begins above it)
        [0.18, 0.0238, 0.0308, max(0.0370, 0.0370 + 0.2 * (r - 0.0370)), 2.1, 2.5],
        [0.36, (w + 0.0225) / 2, 0.4 * 0.0310 + 0.6 * f, 0.3 * 0.0370 + 0.7 * r, 2.0, 2.4],
        [0.55, w, f, r, 2.0, 2.3],
        [0.72, (w + 0.0200) / 2, 0.45 * 0.0290 + 0.55 * f, 0.4 * 0.0320 + 0.6 * r, 2.0, 2.4],
        [0.91, 0.0211, 0.0290, 0.0320, 2.1, 2.6],
        [1.0, 0.0212, 0.0290, 0.0320, 2.1, 2.6],
    ], up=(0, 0, 1), ends=0.0012)
    w, u, d = p['down']
    a, b = p['e']
    F.down_tube = Sweep([F.DT0, F.DT1], [
        [0.0, 0.0335, 0.0235, 0.0240, 3.0, 2.3],
        [0.13, max(0.0255, w * 1.10), 0.4 * 0.0235 + 0.6 * u, 0.4 * 0.0240 + 0.6 * d, max(2.4, a), 2.3],
        [0.30, w * 1.03, u, d, a, b],
        [0.65, w, u, d, a, b],
        [0.90, max(w * 0.97, 0.0190), min(u, 0.0270), min(d * 0.96, 0.0380), a, b],
        [1.0, max(w * 0.96, 0.0190), min(u * 0.97, 0.0200), min(d * 0.94, 0.0250), a, b],  # (all inside the head tube, or it swells over the crown)
    ], up=F.DT_UP, ends=0.018)
    (y0, y1, y2), (w, d1, d2), e = p['top']
    F.top_tube = Sweep([V(0, y0, 0.390), V(0, y1, 0.130), V(0, y2, on_tube(y2) + 0.004)], [
        [0.0, 0.0195, max(0.0180, d1 * 1.15), max(0.0195, d1 * 1.25), 2.4, 2.4],
        [0.28, w * 1.10, d1, d1 * 1.05, e, e],
        [0.75, w, (d1 + d2) / 2, (d1 + d2) / 2, e, e],
        [1.0, w, d2, d2 * 1.05, e, e],
    ], up=(0, 1, 0))
    p['cluster'] = y2
    top, (w, f, r), (w1, f1, r1), e = p['seat']
    F.SEAT_TOP = BB + SD * top
    # (the front mech lies on it: the bow is above)
    line = [BB, F.SEAT_TOP + SD * 0.015]
    if p['bow']:
        at = lambda t, z: BB + (line[1] - BB) * t + V(0, 0, z)
        line = [BB, at(0.24, 0.0), at(0.48, p['bow']), at(0.74, p['bow'] * 0.4), at(0.88, 0.0), line[1]]
    F.seat_tube = Sweep(line, [
        [0.0, 0.0310, 0.0260, 0.0340, 2.2, 3.0],
        [0.20, 0.0186, 0.5 * (f + 0.0205), 0.25 * 0.0300 + 0.75 * r, 2.0, e],
        [0.28, 0.0180, f, r, 2.0, e],
        [0.52, w, f, r, 2.0, e],
        [0.80, (w + w1) / 2, (f + f1) / 2, 0.35 * r + 0.65 * r1, 2.0, e],
        [0.97, w1, f1, r1, 2.0, e],
        [1.0, w1, f1, r1, 2.0, e],
    ], up=(0, 0, 1), ends=0.0014)
    y, (w, u, d) = p['stay']
    z = on_tube(y) - 0.0080
    a, b = V(0.0195 + 0.0025 * smoothstep(0.62, 0.55, y), y - 0.0240, z - 0.0340), V(0.0650, 0.3770, -0.3780)
    out_ = unit(np.cross((b - a) * [0, 1, 1], V(1, 0, 0))) * p['arch']
    out_ = out_ if out_[1] * p['arch'] > 0 else -out_
    bend = lambda t, x: a * [0, 1 - t, 1 - t] + b * [0, t, t] + V(x) + out_ * math.sin(math.pi * t ** 0.8)
    F.seat_stay = Sweep([V(0.0030, y, z), a, bend(0.30, 0.0312), bend(0.68, 0.0472), b, V(0.0736, 0.3440, -0.4060)], [
        [0.0, 0.0050, u * 0.65, d * 0.65],
        [0.12, w * 1.15, u * 1.15, d * 1.12, 2.2, 2.5],
        [0.4, w, u, d, 2.1, 2.5],
        [0.8, w * 0.95, (u + 0.0075) / 2, (d + 0.0080) / 2, 2.1, 2.4],
        [1.0, 0.0046, 0.0078, 0.0083, 2.1, 2.4],
    ], up=(0, 0.72, 0.69), mirror=True, ends=0.0044)
    f0, f1, f2, w = p['fork']
    # (no deeper than the crown at its height, or it comes out of its hollow)
    c0 = min(f0, 0.0190)
    rows = [[0.0, 0.0090, c0 * 0.92, 0.0215, 2.0, 2.6], [0.13, 0.0095, c0, 0.0230, 2.0, 2.8], [0.27, 0.0088, max(c0, (f0 + f1) / 2), 0.0215, 2.0, 2.8], [0.45, w, f1, 0.0190, 2.0, 2.8], [0.85, w * 0.79, f2, 0.0125, 2.0, 2.6], [1.0, 0.0048, min(f2, 0.0105), 0.0110, 2.0, 2.4]]
    F.fork_blade = Sweep([
        HB + HD * -0.030 + V(0.0130), HB + HD * -0.056 + V(0.0282, 0, 0.002),
        V(0.0342, 0.5400, 0.4830 + p['sway']), V(0.0428, 0.4300, 0.5440), V(0.0512, 0.3560, 0.5820), V(0.0528, 0.3340, 0.5885),
    ], rows, up=(0, 0.42, 0.9), mirror=True, ends=0.0046)
    # (a mast goes higher than the box in which the frame is made)
    make = F.solid
    F.solid = lambda f, lo, hi, *a, **k: make(f, lo, (hi[0], max(hi[1], F.SEAT_TOP[1] + 0.012), hi[2]) if k.get('name') == 'frame' else hi, *a, **k)
    F.frame_cuts[2] = near(half_space(SD, F.SEAT_TOP), F.SEAT_TOP, max(0.045, r1 + 0.022))
    # (the hollow for the crown of the fork opens in front along a slant, so that
    # a deep nose does not hang over it; nothing of the head tube is left above
    # its bearing)
    fwd = V(0, -HD[2], HD[1])
    F.frame_cuts[5:] = [
        (lambda P: np.minimum(0.0005 - (P - HB) @ HD - 0.62 * np.maximum(0.0300 - (P - HB) @ fwd, 0), (P - HB) @ fwd + 0.0060), 0.0004),
        lambda P: np.minimum(P[:, 1] - 0.8345, P[:, 2] - 0.1000),
    ]
    if p['post']:
        w, f, r, e = p['post']
        F.seat_post = Sweep([F.SEAT_TOP + SD * -0.030, BB + SD * 0.7000], [
            [0.0, w, f, r, 2.0, e], [0.74, w, f, r, 2.0, e], [0.93, 0.0132, min(f, 0.0140), min(r, 0.0180), 2.1, 2.8], [1.0, 0.0140, 0.0088, 0.0090, 2.4, 2.6],
        ], up=(0, 0, 1))

    def bolt_place():
        c, _, _, up = F.top_tube.frame(0.84)
        return F.on_surface(F.top_tube, c + up * 0.014)

    F.seat_bolt = bolt_place
    from_stay, cluster = V(0, y - 0.018, z - 0.014), V(0, p['top'][0][2] - 0.012, on_tube(p['top'][0][2]) + 0.010)

    def joints(P):
        d = np.min([np.linalg.norm((P - c) * [0.6, 1, 1], axis=1) - q for c, q in (
            (HB + V(0, 0.010, -0.020), 0.060), (HT + V(0, -0.040, -0.030), 0.050), (cluster, 0.050), (BB + V(0, 0.010, 0.010), 0.050),
            (BB + V(0, 0.012, -0.046), 0.040), (from_stay, 0.030))], 0)
        rim = np.hypot(P[:, 1] - BB[1], P[:, 2] - BB[2]) - 0.0265
        k = smoothstep(0.018, 0.006, rim) * smoothstep(0.018, 0.028, np.abs(P[:, 0]))
        return (1 + 11 * smoothstep(0.030, -0.005, d)) * (1 + 6 * k)

    F.joints = joints
    if p['hole']:
        y, a, b = p['hole']
        c, body = V(0, y, on_tube(y) - 0.0110), F.frame_body

        def opening(P):
            u, w = (P - c) @ SD, (P - c) @ V(0, -SD[2], SD[1])
            return np.hypot(np.maximum(np.abs(u) - (b - a), 0), w * np.interp(u, [-b, b], [0.85, 1.25])) - a

        F.frame_body = lambda: K.cut(body(), opening, k=0.0080)


# --- bars ----------------------------------------------------------------------------
def bar(kind, q=1.0):
    """The stem and the tops, up to the tape. The hands, the tape, the levers
    and the computer are where they are on the first bike."""
    import cockpit as C
    from sdf import cylinder, solid, union
    y, z = C.BAR_Y, C.BAR_Z
    clamp = Sweep([C.TOP - HD * 0.012, C.TOP + HD * 0.0296], [
        [0.0, 0.0207, 0.0284, 0.0314, 2.1, 2.6], [0.3, 0.0207, 0.0284, 0.0314, 2.1, 2.6], [1.0, 0.0194, 0.0245, 0.0272, 2.1, 2.6]], up=(0, 0, 1), ends=0.0026)
    c = C.TOP + HD * 0.0160
    flat = C.FLAT
    more = []
    if kind == 'vee':
        # two blades that open from the steerer to the tops, daylight between them
        arm = Sweep([c + V(0.0070) - C.FWD * 0.004, V(0.0250, 0.8715, 0.4180), V(0.0470, y - 0.0012, 0.4560), V(0.0640, y - 0.0004, 0.4780)], [
            [0.0, 0.0125, 0.0126, 0.0135, 2.8, 2.8], [0.4, 0.0088, 0.0112, 0.0128, 2.8, 2.8], [0.8, 0.0100, 0.0096, 0.0106, 2.8, 2.8], [1.0, 0.0150, 0.0084, 0.0086, 2.8, 2.8],
        ], up=(0, 1, 0), mirror=True, ends=0.004)
        f = union(union(clamp, arm, k=0.010), C.TOPS, k=0.012)
    elif kind == 'wye':
        # one arm that forks early, its two branches are the tops
        stalk = Sweep([c - C.FWD * 0.004, V(0, 0.8735, 0.4120), V(0, y - 0.0010, 0.4480)], [
            [0.0, 0.0186, 0.0126, 0.0135, 2.8, 2.8], [0.5, 0.0150, 0.0112, 0.0125, 2.8, 2.8], [1.0, 0.0180, 0.0092, 0.0096, 2.8, 2.8]], up=(0, 1, 0), ends=0.004)
        wing = Sweep([V(0.0040, y - 0.0010, 0.4400), V(0.0450, y - 0.0004, 0.4580), V(0.0900, y, 0.4760), V(0.1260, y, z), V(0.1500, y, z)], [
            [0.0, 0.0150, 0.0092, 0.0096, 2.6, 2.6], [0.35, 0.0165, 0.0088, 0.0092, flat, flat], [0.80, 0.0205, 0.0092, 0.0093, flat, flat], [0.94, 0.0210, 0.0092, 0.0093, flat, flat], [1.0, 0.0150, 0.0105, 0.0105, 2, 2]],
            side=(0, 0, 1), up=(0, 1, 0), mirror=True, ends=0.001)
        nose = Sweep([V(0, y - 0.0010, 0.4380), V(0, y, 0.4920)], [[0.0, 0.0120, 0.0088, 0.0090, 2.8, 2.8], [1.0, 0.0115, 0.0078, 0.0080, 2.8, 2.8]], up=(0, 1, 0), ends=0.002)
        f = union(union(union(clamp, stalk, k=0.014), wing, k=0.012), nose, k=0.010)
    else:
        # a round stem with its face plate, a round bar that flattens towards the tape
        half = [[0.0, 0.0125, 0.0118, 0.0118, 2, 2], [0.30, 0.0125, 0.0118, 0.0118, 2, 2], [0.72, 0.0190, 0.0096, 0.0098, 2.2, 2.2], [0.90, 0.0210, 0.0092, 0.0093, flat, flat], [1.0, 0.0150, 0.0105, 0.0105, 2, 2]]
        tops = Sweep([V(-0.1500, y, z), V(0.1500, y, z)], [[0.5 - 0.5 * r[0], *r[1:]] for r in half[::-1]] + [[0.5 + 0.5 * r[0], *r[1:]] for r in half[1:]], side=(0, 0, 1), up=(0, 1, 0), ends=0.001)
        arm = Sweep([c - C.FWD * 0.004, V(0, y - 0.0010, 0.4640)], [[0.0, 0.0165, 0.0135, 0.0140, 2.2, 2.2], [0.6, 0.0142, 0.0136, 0.0140, 2.1, 2.1], [1.0, 0.0175, 0.0150, 0.0150, 2.4, 2.4]], up=(0, 1, 0), ends=0.003)
        jaw = K.common_part(cylinder(V(-0.0200, y, z), V(0.0200, y, z), 0.0165, ends=0.0016), half_space(V(0, 0, 1), V(0, y, z + 0.0010)), k=0.001)
        f = union(union(union(clamp, arm, k=0.012), jaw, k=0.006), tops, k=0.0012)
        face = K.common_part(cylinder(V(-0.0200, y, z), V(0.0200, y, z), 0.0165, ends=0.0016), half_space(V(0, 0, -1), V(0, y, z + 0.0024)), k=0.001)
        more.append(solid(face, (-0.022, y - 0.019, z - 0.001), (0.022, y + 0.019, z + 0.019), 0.0009, 360, 'satin', name='face', symmetric=True, lam=0.012))
        for sx in (-1, 1):
            for sy in (-1, 1):
                more.append(aim(K.bolt((0, 0, 0), 0.0028, 0.0012, mat='metal', seg=9, socket=False), (0, 0, 1)).move(V(sx * 0.0158, y + sy * 0.0116, z + 0.0112)))
    seat = cylinder(C.TOP + HD * 0.0274, C.TOP + HD * 0.05, 0.0158, ends=0.0002)
    cuts = [near(half_space(-HD, C.TOP), C.TOP, 0.050), (lambda P: -seat(P), 0.0009)]
    m = solid(f, (-0.1560, 0.8300, 0.3200), (0.1560, 0.9030, 0.5130), 0.0011, int(1300 * q), 'satin', symmetric=True, longest=0.022, name='stem', lam=0.03, cuts=cuts, pitch=0.0034)
    return [K.blank(x) for x in [m] + more]


# --- all of it ------------------------------------------------------------------------
def setup(name):
    p = BIKES[name]
    tubes(p)
    import decals
    import extras as E
    at, fork_at, n = ENDS[p['ends']]
    decals.SPLIT_AT, decals.SPLIT_FORK, decals.SPLIT_N = at, fork_at, unit(n)
    M = types.SimpleNamespace()

    def nodes():
        parts = F.build(0.55)
        body, post, head = parts['frame']
        # (the reduction may leave a thread between two far edges)
        e = np.max([np.linalg.norm(body.v[body.f[:, i]] - body.v[body.f[:, i - 1]], axis=1) for i in range(3)], 0)
        if (e > 0.12).any():
            print('  threads left out:', np.round(body.v[body.f[e > 0.12]], 3).tolist())
            body.f = body.f[e < 0.12]
        fork = parts['steer'][0]
        c, nn = F.on_surface(F.frame_field(), V(0, 0.7600, 0.4600 + p['head'][1] - 0.0315))
        zone, along, length, up = p['logo']
        fr = decals.apply(body, [
            decals.Print('badge', c, (-1, 0, 0), V(0, 1, 0) - nn * nn[1], 0.0230, nn, turn=0.5, reach=0.02, mat='decal'),
            *decals.both_sides(zone, F.DT0 + F.DT_DIR * along + F.DT_UP * up, F.DT_DIR, F.DT_UP, length),
        ])
        for tube, t, slant, bands in p['bands']:
            c, d, _, _ = getattr(F, tube + '_tube').frame(t)
            d = K.rot((1, 0, 0), slant * DEG) @ unit(d)
            fr = [k for m in fr for k in (K.slash(m, c, d, bands, 0.115) if m.mat == 'paint' else [m])]
        fork.ex[:] = 1
        K.blank(fork)
        fork = K.slash(fork, fork_at, decals.SPLIT_N, p['fork_bands']) if p['fork_bands'] else [fork]
        if p['post']:
            w, f, r, e = p['post']
            sf = V(0, -SD[2], SD[1])
            lip = K.stack(K.oval(w + 0.0022, f + 0.0022, r + 0.0025, 2.0, e, 32), [(0, 0), (0.0022, 0), (0.0034, 0.0012), (0.0036, 0.0022)], F.SEAT_TOP - SD * 0.0008, (-1, 0, 0), sf, 'rubber', caps=(False, False))
            b, nb = F.seat_bolt()
            seat = [post, head, lip, aim(K.bolt((0, 0, 0), 0.0040, 0.0010, mat='metal', seg=12, depth=0.0009), nb).move(b - nb * 0.0013)]
        else:
            seat = K.round_post(F.SEAT_TOP, F.CLAMP, 0.0136, p['seat'][2][0])
        # the bolts of the rear brake, under the stay
        al = unit(V(0, -0.0160, 0.0860))
        bolts = []
        for a in (0.0450, 0.0790):
            g, m = F.on_surface(F.frame_field(), RA + V(0.0553 + 0.0115) + al * a - V(0, 0.0120, 0))
            bolts.append(aim(K.bolt((0, 0, 0), 0.0041, 0.0020, mat='metal', seg=9), m).move(g - m * 0.0002))
        steer = list(fork) + ([] if p['bar'] == 'mono' else bar(p['bar']))
        return {'frame': fr + seat + bolts, 'steer': steer}

    M.nodes = nodes
    # (from bike.glb)
    M.SHARE = {'steer': ['darkmetal', 'metal', 'rubber', 'carbon', 'hood', 'tape', 'plastic', 'screen'] + (['satin'] if p['bar'] == 'mono' else [])}
    M.KIT = {'frame': [['gear'], ['saddle'], ['brake']]}
    # (the cage lies on the tube, whatever its depth)
    if 'd' in p['bottles']:
        gap = F.down_tube.S[int(len(F.down_tube.S) * 0.48), 1] - 0.0290
        M.KIT['frame'].append(['bottle_d', *(F.DT_UP * gap).tolist()])
    if 's' in p['bottles']:
        gap = F.seat_tube.S[int(len(F.seat_tube.S) * 0.40), 1] - 0.0208
        M.KIT['frame'].append(['bottle_s', *(V(0, -SD[2], SD[1]) * gap).tolist()])
    M.SPECS = {}
    import wheels as W
    for k, depth in zip(('front', 'rear'), p['wheels']):
        s, node = W.SPEC[k], 'wheel_' + k
        M.SHARE[node] = ['rim', 'tyre', 'darkmetal', 'metal'] if depth == 50 else ['tyre', 'metal']
        if depth != 50:
            M.KIT[node] = [[f'rim{depth}'], [f'hub{depth}_{k}']]
        M.SPECS[k] = [s['n'], s['hole'], s['cross'], *s['flange'], s['rotor'], s['disc'], RIM_IN[depth] + 0.004]
    return M
