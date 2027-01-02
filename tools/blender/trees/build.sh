#!/bin/bash
# build.sh <sources dir> <work dir>
# Rebuilds every file of assets/models/trees from scratch, always the same.
# About an hour on two cores, most of it in sprays.py (Cycles).
#   BPY  a Python with bpy (Blender 5 as a module), pillow and scipy
#   PY   a Python with numpy, scipy, pillow, numba and OpenEXR
# The two folders can be thrown away afterwards; keep them out of the app.
set -e
[ $# = 2 ] || { echo "usage: BPY=... PY=... build.sh <sources dir> <work dir>"; exit 1; }
SRC=$(realpath -m "$1") WORK=$(realpath -m "$2")
HERE=$(dirname "$(realpath "$0")")
OUT=$(realpath "$HERE/../../..")/assets/models/trees
OUT=${OUT_DIR:-$OUT} BPY=${BPY:-python3} PY=${PY:-python3}
export PYTHONDONTWRITEBYTECODE=1 NUMBA_CACHE_DIR="$WORK/numba"
mkdir -p "$SRC" "$WORK" "$OUT"
"$PY" -I "$HERE/fetch.py" "$SRC"
# the photographed leaves on their twigs, by Cycles
for group in spruce pine leaves foot; do "$BPY" "$HERE/sprays.py" "$SRC" "$WORK" $group; done
"$PY" "$HERE/atlas.py" pack "$WORK"
"$PY" "$HERE/bark.py" "$SRC" "$WORK" "$OUT"
# pieces of crown for the light meshes, then the whole atlas
"$PY" "$HERE/clumps.py" "$WORK"
"$PY" "$HERE/atlas.py" write "$WORK" "$OUT"
# the plants, and their pictures
"$PY" "$HERE/grow.py" "$WORK"
"$PY" "$HERE/impostor.py" "$WORK" "$OUT"
# last touches to the meshes, the sun on the pictures, the .glb
"$PY" "$HERE/gather.py" "$WORK" "$WORK/last"
for kind in spruce pine oak birch hornbeam box; do "$PY" "$HERE/sunmap.py" trace "$WORK/last" "$OUT" $kind; done
"$PY" "$HERE/sunmap.py" write "$WORK/last" "$OUT"
"$PY" "$HERE/pinholes.py" "$OUT"
"$PY" "$HERE/pack.py" "$WORK/last" "$OUT"
# the boughs of the crowns, from close by
"$PY" "$HERE/masses.py" "$OUT"
# the cushions of the pines, and their pictures
"$PY" "$HERE/pines.py" "$OUT"
# the twigs of the pines from close by: shoots wide enough to be seen from the road
"$PY" "$HERE/needles.py" "$OUT"
