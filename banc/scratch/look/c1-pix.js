// The points of the picture of a ride, whole draws, in a time that only goes on by itself.
import './bench.js';
window.pix = async (w, h, o = {}) => {
  const W = window.W, R = W.renderer, gl = R.getContext(), out = [], errors = [];
  W.pace = null; W.pipe.setSize(w, h, 1); await W.terrain.whenDraped(90000);
  if (o.sky) {
    W.setDay({ hour: 15, sky: o.sky }); const down = W.pipe.weather;
    for (let i = 0; i < 400; i++) { W.update(0.02, { sync: true, ride: 0 }); if (o.sky === 'few' || (down && down.on)) { if (i > 8) break; } W.render(); await new Promise((r) => setTimeout(r, 40)); }
    if (W.ready) await W.ready;
  }
  if (o.film) W.beginExport(W.canvas.width, W.canvas.height);
  const own = performance.now; let T = own.call(performance);
  const frozen = () => { performance.now = () => (T += 0.02); }, free = () => { performance.now = own; };
  for (const mode of ['side', 'drone', 'front', 'fpv', 'chase']) {
    W.cameraMode = mode; W.autoTimer = 0; W.time = 100;
    frozen(); W.setState(W.s, 8, 85, 220); W.snap(); W.update(0.05, { sync: true }); W.render(); free();
    await W.terrain.whenDraped(90000);
    if (W.terrain.near) W.terrain.near.time = 0;
    for (let i = 0; i < 6; i++) {
      frozen(); T = 1e6 + out.length * 16; W.setState(W.s + 0.16, 8, 85, 220); W.update(0.016); W.render(); free();
      const a = new Uint8Array(w * h * 4), W0 = gl.drawingBufferWidth, H0 = gl.drawingBufferHeight; gl.readPixels(0, 0, Math.min(w, W0), Math.min(h, H0), gl.RGBA, gl.UNSIGNED_BYTE, a);
      let e; while ((e = gl.getError())) errors.push(mode + i + ':' + e);
      let s = ''; for (let k = 0; k < a.length; k += 32768) s += String.fromCharCode.apply(null, a.subarray(k, k + 32768)); out.push([mode + i, btoa(s)]);
    }
  }
  if (o.film) W.endExport();
  return { out, errors, size: [gl.drawingBufferWidth, gl.drawingBufferHeight] };
};
