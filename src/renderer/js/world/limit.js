// The most points the 3D may be drawn at, whatever the screen: on a 4K television it is
// not dearer than on the screen of the computer (0: no limit but the one of the quality).
const heard = new Set();
export const limit = { pixels: 0 };
export function setLimit(n) {
  if (limit.pixels === n) return;
  limit.pixels = n;
  for (const f of heard) f();
}
export const onLimit = (f) => (heard.add(f), () => heard.delete(f));
