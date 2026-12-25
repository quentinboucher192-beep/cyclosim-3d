(() => { const W = window.W, out = [], cam = W.camera, R = new THREE.Raycaster(); W.scene.updateMatrixWorld(true);
 for (const [u, v] of [[560, 196], [640, 205], [700, 200], [880, 236], [1090, 180], [1200, 225], [1240, 235]]) {
  R.setFromCamera(new THREE.Vector2((u / 1280) * 2 - 1, 1 - (v / 720) * 2), cam); R.far = 5000; const h = [];
  W.scene.traverse((o) => { if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.geometry.attributes.position) return; try { const l = []; o.raycast(R, l); for (const i of l) h.push([Math.round(i.distance), o.name || o.material.name || o.material.type, String((o.material.customProgramCacheKey && o.material.customProgramCacheKey()) || '').slice(0, 40), i.point.toArray().map((q) => +q.toFixed(1)).join()]); } catch {} });
  h.sort((a, b) => a[0] - b[0]); const p = h[0] && h[0][3].split(',').map(Number); const c = []; if (p) W.field.geo.color(p[0], p[2], c); out.push([u, v, JSON.stringify(h.slice(0, 3)), 'photo ' + c.map(Math.round), p ? 'sol ' + W.field.height(p[0], p[2]).toFixed(1) + ' eau ' + W.field.geo.waterAt(p[0], p[2]).toFixed(2) + ' alt ' + W.field.geo.elevation(p[0], p[2]).toFixed(1) : ''].join(' ')); }
 return out.join('\n'); })()
