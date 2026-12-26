import './bench.js';
import { BIKES, Bike3D, preloadBike } from 'proj/world/bike3d.js';
window.kits = async () => {
  const out = [], bytes = (b) => { const seen = new Set(); let n = 0; b.traverse((o) => { if (!o.isMesh) return; for (const a of [...Object.values(o.geometry.attributes), o.geometry.index]) if (a && !seen.has(a)) { seen.add(a); n += a.array.byteLength; } }); return n; };
  const longest = []; let last = performance.now(), run = true; const tick = () => { const t = performance.now(); longest.push(t - last); last = t; if (run) ch.port2.postMessage(0); }; const ch = new MessageChannel(); ch.port1.onmessage = tick; ch.port2.postMessage(0);
  let load = 0, most = [0, ''], total = 0, wide = 0; const made = [];
  for (const m of BIKES) { let t = performance.now(); longest.length = 0; last = t; await preloadBike(m); load += performance.now() - t; const step = Math.max(...longest); t = performance.now(); const b = new Bike3D({ model: m, shadeLayer: 3 }); made.push(performance.now() - t); const n = bytes(b); total += n; if (n > most[0]) most = [n, m]; let u = 0; b.traverse((o) => { if (o.isMesh && o.geometry.index && o.geometry.index.array.BYTES_PER_ELEMENT > 2) u = 1; }); wide += u; out.push(step); b.dispose(); await new Promise((r) => setTimeout(r)); }
  run = false; const med = (v) => +v.slice().sort((a, b) => a - b)[v.length >> 1].toFixed(2);
  return { bikes: BIKES.length, load: +(load / BIKES.length).toFixed(1), longestStepWhileReading: [med(out), +Math.max(...out).toFixed(1)], build: [med(made), +Math.max(...made).toFixed(1)], meanMB: +(total / BIKES.length / 1e6).toFixed(3), most, wideIndex: wide };
};
