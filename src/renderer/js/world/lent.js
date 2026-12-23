// Lists of a megabyte that each tile near a road needs for a moment (the pictures
// of its roads, of what covers its ground): once they are sent to the graphics
// card they serve the next tile. Thrown away, they make the browser clean its
// whole memory more often, and nothing moves in the meantime.
const free = new Map(), KEPT = 4; // (of each size)

// n bytes, with anything in them: to be filled first.
export function lent(n) {
  const l = free.get(n);
  return (l && l.pop()) || new Uint8Array(n);
}

export function given(a) {
  const l = free.get(a.length);
  if (!l) free.set(a.length, [a]);
  else if (l.length < KEPT) l.push(a);
}

// Materials made once for the page: they serve every landscape. three.js leaves in
// each of them a function of the renderer that drew it, and through it they kept
// this renderer, its canvas and the arrays of its landscape for ever, one more at
// each ride. Told at the end that they go, they forget it; the next landscape
// takes them again. (Pictures and shapes: three.js does it itself.)
const lasting = [];
export const lastingMaterials = (all) => lasting.push(all); // (a function: those there are)

// (the 3D is left)
export function forgetLent() {
  free.clear();
  for (const all of lasting) for (const m of all()) if (m) m.dispose();
}
