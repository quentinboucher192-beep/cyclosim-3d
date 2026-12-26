// What the page makes for the graphics card (pictures, shapes) is there twice:
// in the memory of the page, and in the memory the card draws from. Once sent,
// the copy of the page is of no use: hundreds of MB that a small computer does
// not have. Only for what never changes afterwards.
// (A graphics card that loses everything: the whole 3D is built again, see
// screens/ride.js. Nothing here could be sent a second time.)
import './bounds.js';

// A large list of which nothing is read any more: its memory goes back now. (Dropped, it
// stays until the browser cleans up: during a calm ride, minutes later.)
// (held: packed.js still reads it, a layer after the other)
const held = new WeakSet();
export const hold = (a) => void held.add(a);
export function letGo(a) {
  const b = a && a.buffer;
  if (b && !held.has(a) && b.byteLength === a.byteLength && b.transfer) b.transfer(0);
}
// (last: nobody else needs it)
export function release(a, last) {
  held.delete(a);
  if (last) letGo(a);
}

// A picture. (then: once it is gone)
export function onceSent(tex, then = null) {
  tex.onUpdate = () => {
    const im = tex.image;
    tex.onUpdate = null;
    tex.image = { data: null, width: im.width, height: im.height, depth: im.depth || 1 };
    if (im.getContext) im.width = im.height = 0; // (a canvas)
    if (then) then();
    else if (im.data && im.data.byteLength > 1048576) letGo(im.data);
  };
  return tex;
}

// A shape: drawn by one mesh, its bounds already known.
const drop = function () {
  this.array = null;
};
export function shapeOnceSent(g) {
  if (!g.boundingSphere) g.computeBoundingSphere();
  for (const a of [...Object.values(g.attributes), g.index]) if (a && !a.isInterleavedBufferAttribute) a.onUpload(drop);
  return g;
}
