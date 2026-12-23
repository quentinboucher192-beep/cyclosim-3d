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

// (the 3D is left)
export const forgetLent = () => free.clear();
