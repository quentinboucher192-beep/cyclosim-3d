# pinholes.py <assets dir>
# Last touch to far_col.webp, after impostor.py: a gap of one point deep in the
# crown of a conifer lets a bright wall or the sky through as a white dot. A
# point whose eight neighbours are all leaves becomes a leaf, as dense as they
# are on the whole; the same in the smaller sizes of the picture, where it is a
# gap of 2, 4 or 8 points. What touches the outside of the tree is never
# touched: its outline stays. Colour, normal and sun are there already under the
# gaps (spread() in atlas.py): only the coverage changes, and only that part of
# the file is written again, the colours stay as they are, bit for bit.
import io, os, struct, sys
import numpy as np
from PIL import Image
from scipy import ndimage

# (x, y, width, height: see CELLS in impostor.py; the front, then the right side)
CELLS = {'spruce': (0, 0, 512, 1024), 'pine': (512, 0, 512, 1024), 'spruce2': (0, 1024, 512, 1024), 'pine2': (512, 1024, 512, 1024)}
SIZES = 4  # the picture, then a half, a quarter and an eighth of it
LEAF = 128
AROUND = np.array([[1, 1, 1], [1, 0, 1], [1, 1, 1]])


def half(x):
    return (x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2]) / 4


def outside(a, least):
    gaps, _ = ndimage.label(a < least, np.ones((3, 3)))
    return gaps == gaps[0, 0]


def once(a, steps, may):
    """The pinholes of each size filled, only where they may be."""
    for size in range(SIZES):
        q = a
        for _ in range(size):
            q = half(q)
        leaf = q >= LEAF
        hole = ~leaf & (ndimage.convolve(leaf.astype(int), AROUND, mode='constant') == 8)
        dense = np.where(hole, ndimage.convolve(q, AROUND / 8, mode='constant'), 0)
        # (few values: the file stays small)
        dense = np.where(hole, steps[np.minimum(np.searchsorted(steps, dense), len(steps) - 1)], 0)
        dense = dense.repeat(2 ** size, 0).repeat(2 ** size, 1)
        a = np.where(may & (dense > a), dense, a)
    return a


def fill(alpha):
    """alpha of one tree (0 to 255, its corner is outside), without its pinholes."""
    old, steps = alpha.astype(np.float32), np.unique(alpha).astype(np.float32)
    may = ~outside(old, LEAF)
    while True:
        new, last = old, None
        while last is None or (new != last).any():
            last, new = new, once(new, steps, may)
        # what would thicken the outline, in any size and for any threshold of
        # the shaders that draws one, is left as it was
        bad = np.zeros(old.shape, bool)
        a, b = old, new
        for size in range(7):
            for least in (46, 64, 96, LEAF):
                grown = (b >= least) & (a < least) & outside(a, least)
                bad |= grown.repeat(2 ** size, 0).repeat(2 ** size, 1)
            a, b = half(a), half(b)
        bad &= new != old
        if not bad.any():
            return new.astype(np.uint8)
        may &= ~bad


def chunks(data):
    at = 12
    while at < len(data):
        n = struct.unpack('<I', data[at + 4:at + 8])[0]
        yield data[at:at + 4], data[at + 8:at + 8 + n]
        at += 8 + n + (n & 1)


def main():
    path = os.path.join(sys.argv[1], 'far_col.webp')
    with open(path, 'rb') as f:
        old = f.read()
    rgba = np.array(Image.open(io.BytesIO(old)).convert('RGBA'))
    for name, (x, y, w, h) in CELLS.items():
        cell = rgba[y:y + h, x:x + w, 3]
        new = fill(cell)
        print(f'  {name}: {(new != cell).sum()} points filled, {(cell >= LEAF).sum()} were leaves')
        rgba[y:y + h, x:x + w, 3] = new
    out = io.BytesIO()
    Image.fromarray(rgba, 'RGBA').save(out, 'WEBP', quality=1, alpha_quality=100, method=6, exact=True)
    cover = dict(chunks(out.getvalue()))[b'ALPH']
    body = b'WEBP'
    for tag, part in chunks(old):
        part = cover if tag == b'ALPH' else part
        body += tag + struct.pack('<I', len(part)) + part + b'\0' * (len(part) & 1)
    with open(path + '.new', 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', len(body)) + body)
    os.replace(path + '.new', path)
    print(f'  far_col.webp: {len(old)} -> {len(body) + 8} bytes')


if __name__ == '__main__':
    main()
