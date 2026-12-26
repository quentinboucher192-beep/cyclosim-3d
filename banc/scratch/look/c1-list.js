// All that is drawn, picture by picture: what, where, how much of it. And the points of the picture.
import './bench.js';
import './c1-cpu.js';
import * as THREE from 'three';
window.ready2 = async (o = {}) => {
  const W = window.W, R = W.renderer, out = [], f = R.renderBufferDirect; let list = null;
  const h = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return (x >>> 0).toString(36); };
  R.renderBufferDirect = function (cam, sc, g, m, o, grp) {
    if (list) { const t = R.getRenderTarget(), u = o.matrixWorld.elements, r = g.drawRange, own = [...u].map((x) => +x.toFixed(4)).join(), c = [...cam.projectionMatrix.elements, ...cam.matrixWorldInverse.elements].map((x) => +x.toFixed(4)).join(); let p = o, n = ''; while (p && !n) { n = p.name; p = p.parent; } list.push(`${m.name || m.type}|${n}|${t ? t.width + 'x' + t.height : 'screen'}|${g.index ? g.index.count : 0}|${r.start}+${r.count === Infinity ? 'all' : r.count}|${g.instanceCount ?? o.count ?? 1}|${h(own)}|${h(c)}`); }
    f.call(this, cam, sc, g, m, o, grp);
  };
  W.time = 100; await W.terrain.whenDraped(90000);
  const modes = ['chase', 'side', 'drone', 'front', 'fpv', 'chase'];
  for (let k = 0; k < modes.length; k++) {
    W.cameraMode = modes[k]; W.snap(); 
    for (let i = 0; i < 12; i++) {
      list = []; W.setState(W.s + 0.16, 8, 85, 220); W.update(0.016); W.render(); const l = list; list = null;
      const gl = R.getContext(), w = gl.drawingBufferWidth, he = gl.drawingBufferHeight, px = new Uint8Array(w * he * 4); gl.readPixels(0, 0, w, he, gl.RGBA, gl.UNSIGNED_BYTE, px); let x = 2166136261; for (const v of px) x = Math.imul(x ^ v, 16777619);
      out.push([modes[k] + i, l.length, h(l.join('\n')), h([...l].sort().join('\n')), (x >>> 0).toString(36), l]);
      await new Promise((r) => setTimeout(r, 5));
    }
  }
  R.renderBufferDirect = f; return out;
};
