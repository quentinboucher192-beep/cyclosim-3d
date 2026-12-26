// What the houses keep on the card, tile by tile, and what putting them together would take.
import './bench.js';
import * as THREE from 'three';
// (the arrays may be gone once they are on the card)
const size = (a, index) => (a.array ? a.array.byteLength : index ? a.count * (index > 65535 ? 4 : 2) : a.count * a.itemSize * (a.normalized ? 2 : 4));
window.houses = async (secs) => {
  const W = window.W, KIND = /walls|roof|front|shop|solid|cut|house/i, M = new Map(), R = W.renderer;
  const isHouse = (m) => { let k = ''; try { k = m.name || String(m.customProgramCacheKey()); } catch { /**/ } return /wall|roof|front|shop|facade/.test(k) ? k.replace(/\s+/g, ' ').slice(0, 24) : ''; };
  const scan = () => { const out = {}; let tiles = new Set(); W.terrain.group.traverse((o) => { if (!o.isMesh) return; const k = isHouse(o.material); if (!k || !o.geometry.index) return; const g = o.geometry, n = g.attributes.position.count; const q = (out[k] ??= { meshes: 0, verts: 0, vbytes: 0, ibytes: 0, stride: 0, u32: 0, max: 0, fmt: '' }); q.meshes++; q.verts += n; let b = 0; for (const a of Object.values(g.attributes)) b += size(a); q.vbytes += b; q.ibytes += size(g.index, n); if (n > 65535) q.u32++; q.max = Math.max(q.max, b + size(g.index, n)); q.fmt = Object.entries(g.attributes).map(([a, v]) => a + v.itemSize + (v.normalized ? 'n' : '')).join(' '); tiles.add(o.parent); }); return [tiles.size, out]; };
  const seen = scan(), kept = new Map(), per = []; let draws = 0, pics = 0; const f = R.renderBufferDirect; const groups = {};
  R.renderBufferDirect = function (cam, sc, g, m, o, grp) { const k = o.isMesh && sc && isHouse(m); if (k) { draws++; (per[pics] ??= {})[k] = ((per[pics] || {})[k] || 0) + 1; } return f.call(this, cam, sc, g, m, o, grp); };
  for (let i = 0; i < 60; i++) { W.setState(W.s + 0.16, 8, 85, 220); W.update(0.016); W.render(); pics++; await new Promise((r) => setTimeout(r, 5)); }
  R.renderBufferDirect = f; const mean = {}; for (const p of per) if (p) for (const [k, v] of Object.entries(p)) mean[k] = (mean[k] || 0) + v / pics;
  return { tiles: seen[0], kinds: seen[1], callsPerPicture: mean, multi: !!R.getContext().getExtension('WEBGL_multi_draw') };
};
