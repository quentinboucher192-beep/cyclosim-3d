// A QR code from a short text (bytes, level M), versions 1 to 10. ISO/IEC 18004.
// qr(text) -> { size, at(x, y) }: true where it is dark; qrSvg(text) -> an <svg>.

const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// level M: [correction bytes per block, [blocks, data bytes of each], …]
const M = [null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
const CROSS = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];

function correction(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    g.forEach((c, k) => {
      next[k] ^= c;
      next[k + 1] ^= mul(c, EXP[i]);
    });
    g = next;
  }
  const rest = new Uint8Array(data.length + n);
  rest.set(data);
  for (let i = 0; i < data.length; i++) {
    const c = rest[i];
    if (c) for (let k = 0; k < g.length; k++) rest[i + k] ^= mul(g[k], c);
  }
  return rest.slice(data.length);
}

function codewords(bytes, v) {
  const [ec, ...groups] = M[v], total = groups.reduce((a, [n, d]) => a + n * d, 0), bits = [];
  const put = (value, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < total; i++) data.push(i % 2 ? 0x11 : 0xec);
  const blocks = [];
  let at = 0;
  for (const [n, d] of groups) for (let i = 0; i < n; i++) (blocks.push(data.slice(at, at + d)), (at += d));
  const ends = blocks.map((b) => correction(Uint8Array.from(b), ec)), out = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const e of ends) out.push(e[i]);
  return out;
}

const bch = (value, poly, n) => {
  let r = value << n;
  for (let i = 31 - Math.clz32(r); i >= n; i = 31 - Math.clz32(r)) r ^= poly << (i - n);
  return (value << n) | r;
};

export function qr(text) {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v <= 10 && M[v].slice(1).reduce((a, [n, d]) => a + n * d, 0) < bytes.length + (v < 10 ? 2 : 3)) v++;
  if (v > 10) throw new Error('Adresse trop longue pour un QR code');
  const N = 17 + 4 * v, grid = new Uint8Array(N * N), fixed = new Uint8Array(N * N);
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    grid[y * N + x] = dark ? 1 : 0;
    fixed[y * N + x] = 1;
  };
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const d = Math.max(Math.abs(x), Math.abs(y));
    set(cx + x, cy + y, d !== 2 && d !== 4);
  }
  const C = CROSS[v];
  for (const cy of C) for (const cx of C) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === N - 7) || (cx === N - 7 && cy === 6)) continue;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }
  for (let i = 8; i < N - 8; i++) (set(i, 6, i % 2 === 0), set(6, i, i % 2 === 0));
  const format = (mask) => {
    const f = bch(mask, 0x537, 10) ^ 0x5412, bit = (i) => (f >> i) & 1; // (level M: 00)
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(N - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, N - 15 + i, bit(i));
    set(8, N - 8, 1);
  };
  format(0);
  if (v >= 7) {
    const f = bch(v, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const a = N - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, (f >> i) & 1);
      set(b, a, (f >> i) & 1);
    }
  }
  const words = codewords(bytes, v);
  let k = 0;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < N; i++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? N - 1 - i : i;
      if (fixed[y * N + x]) continue;
      grid[y * N + x] = k < words.length * 8 ? (words[k >> 3] >> (7 - (k & 7))) & 1 : 0;
      k++;
    }
  }
  const flip = (m) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!fixed[y * N + x] && MASKS[m](x, y) === 0) grid[y * N + x] ^= 1;
  };
  let best = 0, least = Infinity;
  for (let m = 0; m < 8; m++) {
    flip(m);
    format(m);
    const p = penalty(grid, N);
    if (p < least) (least = p), (best = m);
    flip(m);
  }
  flip(best);
  format(best);
  return { size: N, at: (x, y) => grid[y * N + x] === 1 };
}

function penalty(g, N) {
  let p = 0, dark = 0;
  const line = (get) => {
    let run = 0, last = -1, s = '';
    for (let i = 0; i < N; i++) {
      const c = get(i);
      s += c;
      if (c === last) run++;
      else (last = c), (run = 1);
      if (run === 5) p += 3;
      else if (run > 5) p++;
    }
    for (const w of ['10111010000', '00001011101']) for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) p += 40;
  };
  for (let y = 0; y < N; y++) line((x) => g[y * N + x]);
  for (let x = 0; x < N; x++) line((y) => g[y * N + x]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = g[y * N + x];
    dark += c;
    if (x < N - 1 && y < N - 1 && c === g[y * N + x + 1] && c === g[y * N + N + x] && c === g[y * N + N + x + 1]) p += 3;
  }
  return p + Math.floor(Math.abs((dark * 20) / (N * N) - 10)) * 10;
}

export function qrSvg(text) {
  const q = qr(text), n = q.size + 8;
  let d = '';
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.at(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
