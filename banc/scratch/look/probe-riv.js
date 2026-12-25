(() => { const W = window.W, F = W.field, P = W.path.sample(W.s, {}), out = [];
 const q = (a, k) => { const b = [...a].filter(Number.isFinite).sort((x, y) => x - y); return b.length ? +b[Math.floor((b.length - 1) * k)].toFixed(4) : null; };
 out.push('ici ' + [P.x, P.y, P.z].map((v) => v.toFixed(1)));
 for (const w of F.geo.water) { const p = w.pts; let d = 1e9; for (let i = 0; i < p.length; i += 2) d = Math.min(d, Math.hypot(p[i] - P.x, p[i + 1] - P.z)); if (d > 1500) continue; const b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < p.length; i += 2) { b[0] = Math.min(b[0], p[i]); b[2] = Math.max(b[2], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[3] = Math.max(b[3], p[i + 1]); }
  if ((b[2]-b[0])*(b[3]-b[1]) < 4000) continue;
  out.push(JSON.stringify({ kind: w.kind, keys: Object.keys(w).join(), n: p.length / 2, d: Math.round(d), larg: w.width && +w.width.toFixed(1), box: b.map(Math.round), ys: w.ys && [0, .1, .5, .9, 1].map((k) => q(w.ys, k)), pente: w.slope && [.1, .5, .8, .9, .97, 1].map((k) => q(w.slope, k)) })); }
 // across the river, near the bridge: ground, water
 const tx = -P.tz, tz = P.tx; for (const u of [-600, -300, -100, -30, 30, 100, 300, 600]) { const r = []; for (let v = -200; v <= 200; v += 40) { const x = P.x + tx * u + P.tx * v, z = P.z + tz * u + P.tz * v; r.push([F.height(x, z).toFixed(1), F.height(x, z, null, true).toFixed(1)].join('/')); } out.push(u + ' : ' + r.join(' ')); }
 out.push('ponts ' + JSON.stringify((F.bridges || []).filter((b) => b.box[2] > P.x - 600 && b.box[0] < P.x + 600 && b.box[3] > P.z - 600 && b.box[1] < P.z + 600).map((b) => ({ main: b.main, half: b.half, L: Math.round(b.b - b.a), level: b.level, up: b.up, gap: [0, .1, .3, .5, .7, .9, 1].map((t) => { const v = b.at(b.a + (b.b - b.a) * t), r = F.roadQuery(v[0], v[1], 30); return r ? +r.d.toFixed(1) : null; }) }))));
 return out.join('\n'); })()
