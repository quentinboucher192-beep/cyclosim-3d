(async () => { const W = window.W, out = {}, all = []; W.scene.traverse((o) => { if (o.isMesh) all.push(o); });
 const names = {}; for (const o of all) { const k = o.name || o.material.name || o.material.type; (names[k] ??= []).push(o); }
 const cam = [-60, 60, 45, 60, 0, 0]; window.__pics = {};
 const riv = all.filter((o) => /river/.test(o.name + o.material.name));
 const far = all.filter((o) => { let p = o; while (p) { if (p === (W.far && W.far.group) || p === (W.terrain && W.terrain.far && W.terrain.far.group)) return true; p = p.parent; } return false; });
 const shot = (k) => { window.__pics[k] = window.shot({ cam, rider: false }).img; };
 for (const o of riv) o.visible = false; shot('sansriv'); for (const o of riv) o.visible = true;
 return JSON.stringify({ riv: riv.length, far: far.length, noms: Object.entries(names).map(([k, v]) => k + ':' + v.length).join(' ').slice(0, 900), W: Object.keys(W).join().slice(0, 900) }); })()
