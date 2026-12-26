import './bench.js';
window.order = async () => {
  await window.look({ demo: 0, km: 1, quality: 'medium', w: 320, h: 180 });
  const W = window.W, R = W.renderer, out = []; W.pace = null; let on = '';
  const f = R.renderBufferDirect;
  R.renderBufferDirect = function (cam, sc, g, m, o, grp) { if (on && /^veil/.test(o.name)) { const E = cam.projectionMatrix.elements; out.push([on, o.name, o.parent.name || (o.parent === W.rider.bike ? 'bike' : '?'), g.drawRange.start, g.drawRange.count, E[10], E[14], cam.reversedDepth, o.matrixWorld.elements.slice(12, 15).map((x) => +x.toFixed(2)), cam.matrixWorld.elements.slice(12, 15).map((x) => +x.toFixed(2))]); } return f.call(this, cam, sc, g, m, o, grp); };
  for (const mode of ['chase', 'front']) { W.cameraMode = mode; for (let i = 0; i < 3; i++) { W.setState(W.s + 0.16, 8, 85, 220); W.snap(); W.update(0.05, { sync: true }); on = i === 2 ? mode : ''; W.render(); on = ''; } }
  const g = W.rider.bike.veils; if (!Array.isArray(g)) out.push(['new', g.geometry.userData]);
  return out;
};
