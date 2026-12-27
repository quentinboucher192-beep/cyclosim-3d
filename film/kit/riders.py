"""What the rider wears and rides. Colours are linear; no team, no name, no race jersey."""
def c(h): return tuple(((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4))
LOOKS = {'A': dict(model='titane', jersey=c('d8402a'), band=c('eee6d8'), panel=c('7c1f1a'), sleeve=c('d8402a'), sock=c('eee6d8'), helmet=c('eee6d8'), shoe=c('e4e2dc'), skin=(0.86, 0.74, 0.66), paint=(0.40, 0.385, 0.36), plain='bare', warm=c('24262b'))}
