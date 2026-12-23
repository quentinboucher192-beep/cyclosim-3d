// The parts of the landscape that never move: the tiles with all that stands on
// them, the road, the signs. The engine makes the two matrices of each object
// again every time it draws (600 objects, more than once for a picture): here
// once, when the object comes. What is put in such a group does not move any more.
function settle(o) {
  if (!o.settled || o.matrixWorldNeedsUpdate) {
    if (o.matrixAutoUpdate) o.updateMatrix();
    o.matrixAutoUpdate = false;
    if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    else o.matrixWorld.copy(o.matrix);
    o.matrixWorldNeedsUpdate = false;
    o.settled = true;
  }
  const all = o.children;
  for (let i = 0; i < all.length; i++) settle(all[i]);
}

export function still(group) {
  group.updateMatrixWorld = () => settle(group);
}
