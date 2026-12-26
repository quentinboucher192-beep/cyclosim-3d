import './bench.js';
import './c1-cpu.js';
import * as THREE from 'three';
window.ready2 = async () => {
  const W = window.W, R = W.renderer, gl = R.getContext(), P = Object.getPrototypeOf(gl), out = {};
  // sends
  const send = {}, stack = () => new Error().stack.split('\n').slice(3, 30).map((l) => (l.match(/at ([\w.$ ]+?) \(/) || [])[1]).filter((x) => x && !/^(Object|update|render|renderScene|projectObject|updateBuffer|WebGLRenderer|window|async|Array|get|createBuffer)/.test(x)).slice(0, 4).join('<');
  const bufs = new WeakMap(); const attr = [];
  W.scene.traverse((o) => { const g = o.geometry; if (!g) return; let p = o, n = ''; while (p) { if (p.name) { n = p.name; break; } p = p.parent; } for (const [k, a] of Object.entries(g.attributes)) attr.push([a, k, o.type + ' ' + n + ' ' + (o.material.name || String(o.material.customProgramCacheKey()).slice(0, 26))]); if (g.index) attr.push([g.index, 'index', o.type]); if (o.instanceMatrix) attr.push([o.instanceMatrix, 'im', o.type]); });
  gl.bufferSubData = function (...a) { const arr = a[2], h = attr.find(([x]) => (x.array || x.data?.array) === arr); const k = (h ? h[1] + ' ' + h[2] : '?' + stack()) + ' ' ; const q = (send[k] ??= [0, 0]); q[0]++; q[1] += (a[4] ? a[4] * arr.BYTES_PER_ELEMENT : arr.byteLength); return P.bufferSubData.apply(gl, a); };
  // visits
  const visit = {}, L = THREE.Object3D.prototype.layers; let n = 0, who = {};
  const test = THREE.Layers.prototype.test; let lists = 0;
  const top = new WeakMap(); W.scene.traverse((o) => { let p = o; while (p.parent && p.parent !== W.scene) p = p.parent; top.set(o.layers, p.name || p.type + ' ' + p.children.length + (p === W.terrain.group ? ' terrain' : p === W.road.group ? ' road' : p === W.props.group ? ' props' : '')); });
  THREE.Layers.prototype.test = function (l) { n++; const k = top.get(this) || 'other'; who[k] = (who[k] || 0) + 1; return test.call(this, l); };
  await window.pics(40, 0.16);
  THREE.Layers.prototype.test = test; delete gl.bufferSubData;
  out.visits = n / 40; out.who = Object.fromEntries(Object.entries(who).map(([k, v]) => [k, v / 40]).sort((a, b) => b[1] - a[1]).slice(0, 14)); out.send = Object.entries(send).map(([k, v]) => [k, v[0] / 40, Math.round(v[1] / 40)]).sort((a, b) => b[1] - a[1]).slice(0, 14);
  { // tiles kept, and those with something in the picture
    const F = new THREE.Frustum(), M = new THREE.Matrix4(), f = R.render.bind(R), k = { n: 0, kept: 0, some: 0, kids: 0, kidsIn: 0 }, before = W.scene.onBeforeRender;
    W.scene.onBeforeRender = function (r, s, c) { before.apply(this, arguments); if (c !== W.two.land) return; k.n++; F.setFromProjectionMatrix(M.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth); for (const t of W.terrain.tiles.values()) if (t.group.visible) { k.kept++; let any = 0; t.group.traverseVisible((o) => { k.kids++; if (o.isMesh && (!o.frustumCulled || F.intersectsObject(o))) { any = 1; k.kidsIn++; } }); k.some += any; } };
    await window.pics(20, 0.16); W.scene.onBeforeRender = before; out.cull = Object.fromEntries(Object.entries(k).map(([a, b]) => [a, b / k.n])); out.size = W.terrain.size;
  }
  // in the tiles: kinds
  const kinds = {}; W.terrain.group.traverse((o) => { if (o === W.terrain.group) return; const k = o.type + ' ' + (o.isMesh ? (o.material.name || String(o.material.customProgramCacheKey()).replace(/\s+/g, ' ').slice(0, 30)) : o.children.length ? '+' : 'empty') + (o.visible ? '' : ' HIDDEN'); kinds[k] = (kinds[k] || 0) + 1; }); out.kinds = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 40); out.tiles = W.terrain.tiles.size;
  const far = [...W.terrain.tiles.values()].find((t) => t.photo && t.lod === 1); if (far) { const p = R.properties.get(far.mesh.material); out.far = [Object.keys(p.uniforms || {}).length, (p.uniformsList || []).length, far.mesh.material.type]; }
  const rd = []; W.rider.traverse((o) => { if (o.isMesh) rd.push([o.name || o.parent.name, o.material.type, o.layers.mask, o.visible ? 1 : 0, o.geometry.drawRange.count, R.properties.get(o.material).uniformsList?.length]); }); out.rider = rd;
  return out;
};
