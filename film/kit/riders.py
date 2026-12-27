"""What each rider wears and rides. Colours are linear; no team, no name, no race jersey."""
def c(h): return tuple(((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4))
LOOKS = {
    'A': dict(model='pave', jersey=c('1f55b5'), band=c('dfe3e6'), panel=c('10244a'), sleeve=c('1f55b5'), cuff=c('1f55b5'), sock=c('d8dadb'), helmet=c('dfe3e6'), shoe=c('d8dadb'), skin=(0.98, 0.92, 0.88), paint=c('c9ced2'), shade=(0.02, 0.022, 0.026), mud=1.0),
    'R': dict(model='boue', jersey=c('d99a1c'), band=c('23262b'), panel=c('23262b'), sleeve=c('23262b'), sock=c('23262b'), helmet=c('d99a1c'), shoe=c('2b2d31'), skin=(0.66, 0.52, 0.43), paint=c('3f5a3c'), shade=c('24331f'), mud=1.15),
}
