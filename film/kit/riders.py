"""What each rider wears and rides. Colours are linear; no team, no name, no race jersey."""
def c(h): return tuple(((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4))
WHITE, CREAM, BLACK, NAVY = c('e6e4de'), c('dccfae'), (0.014, 0.015, 0.018), c('131d33')
LOOKS = {
    'H':  dict(model='film', jersey=c('0f7f8a'), band=CREAM, panel=c('0b3f4a'), sleeve=c('0f7f8a'), cuff=c('0f7f8a'), sock=CREAM, helmet=(0.95, 0.95, 0.93), shoe=(1, 1, 1), skin=(1.0, 0.98, 0.95), paint=(0.72, 0.71, 0.68), shade=(0.022, 0.024, 0.027)),
    'R2': dict(model='acier', jersey=c('d9cfb8'), band=c('7c2230'), panel=c('7c2230'), sleeve=c('d9cfb8'), cuff=c('7c2230'), sock=c('7c2230'), helmet=c('a31f2b'), shoe=c('30313a'), skin=(0.72, 0.58, 0.48), paint=c('8c1526'), plain=1),
    'R3': dict(model='lame', jersey=c('23282f'), band=c('d8562a'), panel=c('14171c'), sleeve=c('d8562a'), sock=c('d8562a'), helmet=c('1b1d21'), shoe=c('1b1d21'), skin=(1.05, 1.0, 0.96), paint=c('d8562a'), shade=(0.02, 0.02, 0.022)),
    'R4': dict(model='sommet', jersey=c('7fb2dd'), band=WHITE, panel=c('27507f'), sleeve=c('7fb2dd'), bib=NAVY, cuff=c('7fb2dd'), sock=WHITE, helmet=c('d7e6f2'), shoe=WHITE, skin=(0.40, 0.28, 0.21), paint=c('9fc4e4'), shade=c('27507f')),
    'R5': dict(model='titane', jersey=c('5d6d43'), band=c('5d6d43'), panel=c('3d4a2c'), sleeve=c('3d4a2c'), sock=c('b9b49c'), helmet=c('3d4a2c'), shoe=c('b9b49c'), skin=(0.92, 0.85, 0.80), paint=(0.40, 0.385, 0.36), plain='bare'),
    'P':  dict(model='rafale', jersey=c('e07a24'), band=NAVY, panel=NAVY, sleeve=c('e07a24'), bib=NAVY, cuff=c('e07a24'), sock=WHITE, helmet=c('e07a24'), shoe=WHITE, skin=(0.85, 0.74, 0.66), paint=NAVY, shade=c('e07a24')),
    'L2': dict(model='edelweiss', jersey=c('1f5a3a'), band=CREAM, panel=c('123322'), sleeve=c('1f5a3a'), sock=WHITE, helmet=WHITE, shoe=c('1b1d21'), skin=(1.05, 1.0, 0.94), paint=c('dfe2dc'), shade=c('1f5a3a')),
    'L3': dict(model='horizon', jersey=c('8e2f62'), band=c('e9b9c4'), panel=c('4d1838'), sleeve=c('e9b9c4'), sock=c('e9b9c4'), helmet=c('e9d4d8'), shoe=WHITE, skin=(0.62, 0.48, 0.39), paint=c('8e2f62'), shade=c('2a1020')),
    'L4': dict(model='mistral', jersey=WHITE, band=c('1b1d21'), panel=c('8d939b'), sleeve=WHITE, sock=BLACK, helmet=c('2456a6'), shoe=c('2456a6'), skin=(0.98, 0.90, 0.84), paint=c('2456a6'), shade=(0.02, 0.022, 0.03)),
    'L5': dict(model='annees90', jersey=c('d9a92b'), band=c('2b3a55'), panel=c('2b3a55'), sleeve=c('2b3a55'), cuff=c('2b3a55'), sock=WHITE, helmet=c('2b3a55'), shoe=BLACK, skin=(0.34, 0.235, 0.175), paint=c('2b3a55'), plain=1),
}
