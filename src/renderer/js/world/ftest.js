// (test only) do the three corners of every triangle carry the same flat values?
const wrap = (name, make) => {
  let f = null;
  Object.defineProperty(window, name, { configurable: true, get: () => f, set(g) { f = make(g); } });
};
const check = () => {
  const W = window.W, log = {}, seen = new Set();
  W.scene.traverse((o) => {
    if (!o.isMesh || seen.has(o.geometry)) return;
    const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
    // what the vertex program of this material gives as flat values: from which attributes
    for (const m of mats) {
      const P = W.renderer.properties.get(m), prog = P && P.currentProgram;
      if (!prog || !prog.program) continue;
      const gl = W.renderer.getContext(), [vs] = gl.getAttachedShaders(prog.program) || [], text = vs ? gl.getShaderSource(vs) || '' : '';
      const flat = [...text.matchAll(/\bflat (?:varying|out) \w+ ([^;]+);/g)].flatMap((x) => x[1].split(',').map((s) => s.trim()));
      if (!flat.length) continue;
      seen.add(g);
      const names = Object.keys(g.attributes).filter((k) => /^a[A-Z]/.test(k)), n = g.index ? g.index.count : g.attributes.position.count;
      for (const k of names) {
        const a = g.attributes[k], key = `${prog.name || m.name || m.type}: ${flat.join(' ')} <- ${k}`, r = (log[key] ||= { meshes: 0, triangles: 0, perInstance: 0, differ: 0 });
        r.meshes++;
        if (a.isInstancedBufferAttribute || (a.data && a.data.isInstancedInterleavedBuffer)) { r.perInstance++; continue; }
        const at = (i) => (g.index ? g.index.getX(i) : i), get = (i, c) => a.array[(a.data ? a.offset + i * a.data.stride : i * a.itemSize) + c];
        for (let i = 0; i + 2 < n; i += 3) {
          const p = at(i), q = at(i + 1), s = at(i + 2);
          r.triangles++;
          // (of the bike: only its third number is flat)
          for (let c = k === 'aInfo' ? 2 : 0; c < (k === 'aInfo' ? 3 : a.itemSize); c++) if (get(p, c) !== get(q, c) || get(p, c) !== get(s, c)) { r.differ++; break; }
        }
      }
    }
  });
  return log;
};
wrap('shot', (old) => async (v) => {
  if (v.join || v.how) return old(v);
  const r = await old(v);
  if (v.flat) {
    // (the rider is drawn apart: back in the scene for the look)
    const W = window.W, on = W.two && W.two.on;
    if (on) W.scene.add(W.rider);
    r.stats = { ...r.stats, flat: check() };
    if (on) W.two.stage.add(W.rider);
  }
  return r;
});
