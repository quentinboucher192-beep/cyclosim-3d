// What the pictures take on the card, packed or not, on a real route:
// node compress-run.cjs <proj> compress-wb.js compress-mem.cjs <gpx> <km> <quality>
exports.init = `(() => {
  const P = WebGL2RenderingContext.prototype, T = new Map(), B = new Map(), R = new Map(); window.__mem = { T, B, R, peak: 0, sent: 0 };
  let unit = 0; const units = {}; let rb = null; const bufs = {};
  const bpp = (f) => ({ 0x83F0: 0.5, 0x83F1: 0.5, 0x8C4C: 0.5, 0x8C4D: 0.5, 0x83F3: 1, 0x8C4F: 1, 0x8E8C: 1, 0x8E8D: 1, 0x8DBB: 0.5, 0x8DBD: 1, 0x8D70: 16, 0x823C: 8, [P.RGBA8]: 4, [P.SRGB8_ALPHA8]: 4, [P.RGB8]: 4, [P.RG8]: 2, [P.R8]: 1, [P.RGBA16F]: 8, [P.RGBA32F]: 16, [P.R11F_G11F_B10F]: 4, [P.R16F]: 2, [P.RG16F]: 4, [P.R32F]: 4, [P.RG32F]: 8, [P.DEPTH_COMPONENT24]: 4, [P.DEPTH_COMPONENT32F]: 4, [P.DEPTH24_STENCIL8]: 4, [P.DEPTH_COMPONENT16]: 2, [P.RGB10_A2]: 4 }[f] || 4);
  const w = (n, f) => { const o = P[n]; P[n] = function (...a) { f.call(this, a); return o.apply(this, a); }; };
  const now = () => { let s = 0; for (const t of T.values()) s += t.b; window.__mem.peak = Math.max(window.__mem.peak, s); };
  w('activeTexture', (a) => { unit = a[0]; });
  w('bindTexture', (a) => { units[unit + ':' + a[0]] = a[1]; });
  const cur = (t) => units[unit + ':' + (t >= P.TEXTURE_CUBE_MAP_POSITIVE_X && t <= P.TEXTURE_CUBE_MAP_NEGATIVE_Z ? P.TEXTURE_CUBE_MAP : t)];
  const size = (w, h, d, l, f, c) => { let s = 0; for (let i = 0; i < l; i++) s += Math.max(1, w >> i) * Math.max(1, h >> i) * d * bpp(f) * c; return s; };
  w('texStorage2D', (a) => { T.set(cur(a[0]), { b: size(a[3], a[4], 1, a[1], a[2], a[0] === P.TEXTURE_CUBE_MAP ? 6 : 1), w: a[3], h: a[4], l: a[1], f: a[2] }); now(); });
  w('texStorage3D', (a) => { T.set(cur(a[0]), { b: size(a[3], a[4], a[5], a[1], a[2], 1), w: a[3], h: a[4], d: a[5], l: a[1], f: a[2] }); now(); });
  w('texImage2D', (a) => { if (a.length === 9) { T.set(cur(a[0]), { b: size(a[3], a[4], 1, 1, a[2], 1), w: a[3], h: a[4], l: 1, f: a[2] }); now(); } });
  w('deleteTexture', (a) => { T.delete(a[0]); });
  w('bindBuffer', (a) => { bufs[a[0]] = a[1]; });
  w('bufferData', (a) => { B.set(bufs[a[0]], typeof a[1] === 'number' ? a[1] : a[1] ? a[1].byteLength : 0); });
  w('deleteBuffer', (a) => { B.delete(a[0]); });
  w('bindRenderbuffer', (a) => { rb = a[1]; });
  w('renderbufferStorage', (a) => { R.set(rb, a[2] * a[3] * bpp(a[1])); });
  w('renderbufferStorageMultisample', (a) => { R.set(rb, a[1] * a[3] * a[4] * bpp(a[2])); });
  w('deleteRenderbuffer', (a) => { R.delete(a[0]); });
})();`;
exports.run = async ({ page, args }) => {
  await page.waitForFunction(() => window.ready2);
  const [gpx, km, quality] = args;
  for (const packed of [false, 'force']) {
    const log = await page.evaluate((s) => window.look2(s), { gpx: '/abs' + gpx, km: +km, quality, w: 960, h: 504, opts: { packed } });
    const r = await page.evaluate(() => {
      const { T, B, R, peak } = window.__mem, MB = (b) => +(b / 1048576).toFixed(1), sum = (m, f = (x) => x) => { let s = 0; for (const v of m.values()) s += f(v); return s; };
      const out = { textures: [T.size, MB(sum(T, (t) => t.b))], peak: MB(peak), buffers: [B.size, MB(sum(B))], renderbuffers: [R.size, MB(sum(R))] };
      const by = {}; for (const t of T.values()) { const k = `${t.w}x${t.h}${t.d ? 'x' + t.d : ''} l${t.l} f0x${t.f.toString(16)}`; (by[k] ??= [0, 0])[0]++; by[k][1] += t.b; }
      out.sizes = Object.entries(by).sort((a, b) => b[1][1] - a[1][1]).slice(0, 30).map(([k, v]) => `${MB(v[1])} Mo  ${v[0]} x ${k}`);
      const seen = window.table(), names = {}; for (const t of seen) { const k = `${t.names.slice(0, 44)} ${t.w}x${t.h}x${t.d} [${t.want}] ${t.how}`; (names[k] ??= [0, 0, 0]); names[k][0]++; names[k][1] += t.raw; names[k][2] += t.now; }
      out.names = Object.entries(names).sort((a, b) => b[1][1] - a[1][1]).slice(0, 45).map(([k, v]) => `${v[1].toFixed(1)} -> ${v[2].toFixed(1)} Mo  ${v[0]} x ${k}`);
      window.__mem.peak = 0;
      return out;
    });
    console.log(packed ? '=== PACKED' : '=== AS BEFORE', JSON.stringify(log), '\n', JSON.stringify(r, null, 1));
  }
};
