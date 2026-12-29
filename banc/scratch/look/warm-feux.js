import './bench-feux.js';
// After prepare(): the programs written later on the road (there should be none).
// who draws with this program
const who = (p) => {
  const W = window.W, R = W.renderer, found = [], seen = new Set();
  const look = (m, o) => {
    if (!m || seen.has(m)) return;
    seen.add(m);
    const q = R.properties && R.properties.get ? R.properties.get(m) : null;
    if (q && q.programs) { for (const x of q.programs.values()) if (x === p) found.push([m.type, m.name, 'side ' + m.side, m.map ? 'map' : '', m.alphaTest || '', '<', o.type, o.name, o.layers.mask, o.parent && (o.parent.type + ' ' + o.parent.name + ' ' + Object.keys(o.parent.userData || {}).join('/'))].join(' ')); }
  };
  const all = [W.scene, W.two && W.two.stage].filter(Boolean);
  for (const root of all) root.traverse((o) => { for (const m of [].concat(o.material || [], o.customDepthMaterial || [])) look(m, o); });
  return (p.cacheKey.split(',')[0] + ' | ' + (found.slice(0, 4).join(' ;; ') || 'not in the scene') + ' | ' + p.cacheKey.slice(0, 400)).replace(/\s+/g, ' ');
};
window.known = () => {
  const s = (window.seen = window.seen || new Set()), out = [];
  for (const p of window.W.renderer.info.programs) if (!s.has(p.cacheKey)) { s.add(p.cacheKey); out.push(p.name + ' · ' + p.cacheKey.split(',').slice(-1)[0].slice(-70) + (window.late ? ' · ' + who(p) : '')); }
  return out;
};
// also the shadow programs, the post passes…
window.go = async (d, cams = ['chase', 'side']) => {
  window.late = true;
  const W = window.W, n0 = W.renderer.info.programs.length, tex0 = W.renderer.info.memory.textures;
  W.setState(d, 8, 85, 220);
  W.snap();
  W.update(0.05, { sync: true });
  await W.terrain.whenDraped(60000);
  for (const c of cams) { W.setCameraMode(c); W.update(0.3, { sync: true }); W.render(); }
  return { fresh: window.known(), n: [n0, W.renderer.info.programs.length], tex: [tex0, W.renderer.info.memory.textures] };
};
