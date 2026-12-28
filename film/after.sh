#!/bin/bash
# (for the whole film: pictures handed back as JPEG 4:4:4 of very high quality, three times lighter)
[ -n "$JPG" ] || exit 0
python3 - "$1" <<'P'
import sys, glob, os
from PIL import Image
for f in glob.glob(sys.argv[1] + '/*.png'): Image.open(f).convert('RGB').save(f[:-3] + 'jpg', quality=97, subsampling=0); os.remove(f)
P
