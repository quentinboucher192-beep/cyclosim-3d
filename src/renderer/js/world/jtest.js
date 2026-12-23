// (test only) the picture bench of look/ with the bike joined: a shot may have
// how: 'now' | 'three' (the picture) or join: { rounds, n } (the page time)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const wrap = (name, make) => {
  let f = null;
  Object.defineProperty(window, name, { configurable: true, get: () => f, set(g) { f = make(g); } });
};
const PARTS = 10;
// one geometry of several parts, each vertex with the number of its part
const merged = (parts, dark) => {
  const list = parts.map(([p, k]) => {
    const g = p.mesh.geometry, n = g.attributes.position.count, out = new THREE.BufferGeometry(), l = g.userData.levels, at = l[dark ? Math.min(l.length - 1, 2) : 0];
    out.setAttribute('position', g.attributes.position);
    if (!dark) {
      out.setAttribute('normal', g.attributes.normal);
      out.setAttribute('uv', g.attributes.uv);
      const a = new Float32Array(n * 4), b = g.attributes.aInfo.array;
      for (let i = 0; i < n; i++) {
        a.set(b.subarray(i * 3, i * 3 + 3), i * 4);
        a[i * 4 + 3] = k;
      }
      out.setAttribute('aInfo', new THREE.BufferAttribute(a, 4));
    } else out.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(k), 1));
    // (a fast wheel without what its veil draws)
    out.setIndex(new THREE.BufferAttribute(g.index.array.slice(at.start, at.start + (k ? at.steady : at.all)), 1));
    return out;
  });
  const g = mergeGeometries(list);
  g.computeBoundingSphere();
  g.boundingSphere.radius = 1.2;
  return g;
};
const PART = `uniform highp mat4 uPart[${PARTS}];\n`;
let J = null;
const make = () => {
  const { rider } = window.W, b = rider.bike, parts = [[b.frame, 0], [b.wheels[0], 8], [b.wheels[1], 9]];
  const turns = new Float32Array(16 * PARTS), body = b.frame.mesh.material, rolling = b.wheels[0].mesh.material;
  const m = rolling.clone(), old = rolling.onBeforeCompile;
  m.envMap = body.envMap;
  m.envMapIntensity = body.envMapIntensity;
  m.onBeforeCompile = (sh) => {
    old(sh);
    sh.uniforms.uPart = { value: turns };
    sh.vertexShader = sh.vertexShader
      .replace('attribute vec3 aInfo;', 'attribute vec4 aInfo;\nflat varying int vPart;\n' + PART)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nint part = int(aInfo.w + 0.5);\nvPart = part;\nobjectNormal = mat3(uPart[part]) * objectNormal;')
      .replace('vNObj = objectNormal;', 'vNObj = normal;')
      .replace('if (bikeSink > 0.0) {', 'if (part > 7 && bikeSink > 0.0) {')
      .replace('#include <project_vertex>', 'transformed = (uPart[part] * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>');
    const [head, main] = sh.fragmentShader.split('void main()');
    sh.fragmentShader = head.replace('uniform mat3 normalMatrix;', 'uniform mat3 normalMatrix;\nflat varying int vPart;\n' + PART) + 'void main()' + main
      .replace('float mat = floor(vMat + 0.5);', 'float mat = floor(vMat + 0.5), arc0 = vPart > 7 ? uArc : 0.0;\n mat3 turned = normalMatrix * mat3(uPart[vPart]);')
      .replaceAll('uArc', 'arc0').replace('vPart > 7 ? arc0', 'vPart > 7 ? uArc').replaceAll(/normalMatrix(?! \* mat3)/g, 'turned');
  };
  m.customProgramCacheKey = () => 'bike3d-joined';
  const mesh = new THREE.Mesh(merged(parts, false), m);
  mesh.receiveShadow = true;
  mesh.onBeforeRender = b.frame.mesh.onBeforeRender;
  const dark = b.frame.children.find((o) => o !== b.frame.mesh).material.clone();
  dark.onBeforeCompile = (sh) => {
    sh.uniforms.uPart = { value: turns };
    sh.vertexShader = ('attribute float aPart;\n' + PART + sh.vertexShader).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (uPart[int(aPart + 0.5)] * vec4(transformed, 1.0)).xyz;');
  };
  dark.customProgramCacheKey = () => 'bike3d-joined-shade';
  const caster = new THREE.Mesh(merged(parts, true), dark);
  caster.layers.mask = b.frame.children.find((o) => o !== b.frame.mesh).layers.mask;
  caster.castShadow = true;
  // (the matrices of all ten, as the real one would write them)
  const pivots = [b.frame, b.steer, b.crank, ...b.pedals, b.cassette, ...b.jockeys, ...b.wheels];
  const move = () => {
    pivots.forEach((p, i) => {
      const o = i * 16, a = p.rotation.x, c = Math.cos(a), s = Math.sin(a), q = p.position;
      turns[o] = turns[o + 15] = 1;
      turns[o + 5] = turns[o + 10] = c;
      turns[o + 6] = s;
      turns[o + 9] = -s;
      turns[o + 12] = q.x;
      turns[o + 13] = q.y;
      turns[o + 14] = q.z;
      if (i === 9) for (const k of [0, 1, 2]) turns[o + 12 + k] += b.steer.position.getComponent(k);
    });
  };
  const update = b.update;
  b.update = function (...a) {
    update.apply(this, a);
    if (J.how !== 'now') move();
  };
  const meshes = pivots.map((p) => [p, p.children.filter((o) => o.isMesh && (o === p.mesh || o.layers.mask === caster.layers.mask))]);
  const flesh = rider.body.meshes.slice(1), dim = rider.body.casters.slice(1);
  J = { how: 'now', mesh, caster, move, meshes, pivots, bike: b, body: rider.body, flesh, dim, steerKids: b.steer.children.slice(), all: b.children.slice() };
};
// which of them are in the scene
const set = (how) => {
  if (!J) make();
  if (J.how === how) return;
  const { mesh, caster, meshes, bike: b, body, flesh, dim, pivots } = J;
  // (back to today's)
  mesh.removeFromParent();
  caster.removeFromParent();
  for (const o of J.all) if (o.parent !== b) b.add(o);
  for (const o of J.steerKids) if (o.parent !== b.steer) b.steer.add(o);
  for (const [p, l] of meshes) for (const o of l) if (o.parent !== p) p.add(o);
  for (const o of flesh) if (o.parent !== body) body.add(o);
  for (const o of dim) if (o.parent !== body.shade) body.shade.add(o);
  J.how = how;
  if (how === 'now') return;
  b.add(mesh, caster);
  if (how === 'three') for (const i of [0, 8, 9]) for (const o of meshes[i][1]) o.removeFromParent();
  else {
    // (the limit: nothing else of the bike but the chain and one veil)
    for (const p of pivots) p.removeFromParent();
    b.veils[1].removeFromParent();
    if (b.veils[0].parent !== b) b.add(b.veils[0]);
    if (how === 'all') for (const o of [...flesh, ...dim]) o.removeFromParent();
  }
  J.move();
};
const mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
const measure = async ({ rounds = 40, n = 6, away = 45 }) => {
  const W = window.W, { two, rider, renderer, camera } = W, gl = renderer.getContext(), info = renderer.info, log = {}, hows = ['now', 'three', 'bike', 'all'];
  W.setCameraMode('chase');
  W.update(0.02, { sync: true });
  W.render();
  const p0 = camera.position.clone(), auto = renderer.shadowMap.autoUpdate;
  // (small on the screen: the software card must not hold up the page)
  camera.position.sub(rider.position).normalize().multiplyScalar(away).add(rider.position);
  camera.lookAt(rider.position);
  camera.updateMatrixWorld();
  renderer.shadowMap.autoUpdate = false;
  // (gl.finish does not wait in this browser: reading a point does)
  const px = new Uint8Array(4), rest = () => { renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  const go = (once) => {
    info.reset();
    const o = { pose: 0, shade: 0, draw: 0, calls: [0, 0] };
    // (once: the places of all its parts worked out once in a picture, not three times)
    rider.matrixWorldAutoUpdate = two.stage.matrixWorldAutoUpdate = !once;
    let t = performance.now();
    for (let i = 0; i < n; i++) rider.update(0.0166, 8, 85, { power: 220, grade: 2, heart: 140 });
    let u = performance.now();
    o.pose = (u - t) / n;
    for (let i = 0; i < n; i++) two._shadow(rider);
    t = performance.now();
    o.shade = (t - u) / n;
    o.calls[0] = info.render.calls;
    for (let i = 0; i < n; i++) two._rider(rider);
    u = performance.now();
    o.draw = (u - t) / n;
    o.calls[1] = info.render.calls;
    rider.matrixWorldAutoUpdate = two.stage.matrixWorldAutoUpdate = true;
    return o;
  };
  const say = {};
  for (const how of hows) {
    set(how);
    for (let i = 0; i < 6; i++) { go(false); rest(); go(true); rest(); await new Promise((ok) => setTimeout(ok)); }
    for (const k of ['', ' once']) say[how + k] = { pose: [], shade: [], draw: [], sum: [], calls: null };
  }
  for (let r = 0; r < rounds; r++) for (let j = 0; j < hows.length; j++) {
    const how = hows[(j + r) % hows.length];
    set(how);
    go(false);
    rest();
    for (const once of r & 1 ? [false, true] : [true, false]) {
      const o = go(once), s = say[how + (once ? ' once' : '')];
      rest();
      for (const k of ['pose', 'shade', 'draw']) s[k].push(o[k]);
      s.sum.push(o.shade + o.draw);
      s.calls = [o.calls[0] / n, (o.calls[1] - o.calls[0]) / n].join('+');
    }
    await new Promise((ok) => setTimeout(ok));
  }
  for (const [k, s] of Object.entries(say)) log[k] = `calls ${s.calls} | pose ${mid(s.pose).toFixed(3)} shade ${mid(s.shade).toFixed(3)} draw ${mid(s.draw).toFixed(3)} both ${mid(s.sum).toFixed(3)} (least ${Math.min(...s.sum).toFixed(3)})`;
  // the calls to the card in one picture of the rider
  log.gl = {};
  const proto = Object.getPrototypeOf(gl), names = Object.getOwnPropertyNames(proto).filter((k) => typeof Object.getOwnPropertyDescriptor(proto, k).value === 'function');
  for (const how of hows) {
    set(how);
    go(false);
    const n2 = {};
    let all = 0, sent = 0;
    for (const k of names) gl[k] = function (...a) {
      n2[k] = (n2[k] || 0) + 1;
      all++;
      if (/^uniform|SubData|texSub/.test(k)) for (const x of a) sent += x && x.byteLength ? x.byteLength : 0;
      return proto[k].apply(this, a);
    };
    two._shadow(rider);
    two._rider(rider);
    for (const k of names) delete gl[k];
    log.gl[how] = `${all} calls, ${sent} bytes: ` + Object.entries(n2).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, x]) => k + ' ' + x).join(', ');
  }
  log.objects = {};
  for (const how of hows) { set(how); let k = 0; rider.traverse(() => k++); log.objects[how] = k; }
  set('now');
  camera.position.copy(p0);
  renderer.shadowMap.autoUpdate = auto;
  log.programs = info.programs.map((p) => p.name || p.type).filter((x) => /bike|body/.test(x)).join(' ');
  log.err = gl.getError();
  return { img: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', ms: 0, err: 0, stats: log };
};
wrap('shot', (old) => async (v) => {
  if (v.join) return measure(v.join);
  set(v.how || 'now');
  return old(v);
});
window.joinSet = set;
