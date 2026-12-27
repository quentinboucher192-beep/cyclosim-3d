// Small prefiltered sky/ground environment so glossy materials (paint,
// carbon, lenses) pick up believable reflections. Built once per renderer.
import * as THREE from 'three';
import { SUN_DIR } from './light.js';
import { DAY } from './day.js';

export function makeEnvironment(renderer, sunDir = new THREE.Vector3(-0.45, 0.75, -0.35)) {
  const o = askEnvironment(renderer, sunDir, false);
  return o.draw(); // caller owns it (texture is the env map; dispose() to free)
}

// The same in two times: its programs are asked for with all the others (what
// is returned has the texture, still empty), it is drawn once they are ready:
// draw() returns the one to show from then on.
export function askEnvironment(renderer, sunDir, ask = true) {
  const { scene, dispose } = skyRoom(sunDir), pmrem = new THREE.PMREMGenerator(renderer);
  let blank = null;
  if (ask) {
    // (the programs of a drawing are those of its compilation: same target)
    const render = renderer.render, seen = new Set();
    renderer.render = (o, camera) => {
      const what = o.material || o;
      if (!seen.has(what)) renderer.compile(o, camera);
      seen.add(what);
    };
    try {
      blank = pmrem.fromScene(scene, 0.03);
    } finally {
      renderer.render = render;
    }
  }
  return {
    texture: blank && blank.texture,
    draw() {
      const rt = pmrem.fromScene(scene, 0.03);
      this.dispose();
      return rt;
    },
    dispose() {
      if (blank) blank.dispose();
      pmrem.dispose();
      dispose();
    },
  };
}

// The sky all around, the ground, a sun.
function skyRoom(sunDir) {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 24);
  const zenith = new THREE.Color('#5d8fd6'), horizon = new THREE.Color('#d8e6f2'), ground = new THREE.Color('#5b6148');
  // (in the landscape: the sky of the hour)
  const now = sunDir === SUN_DIR && DAY.id !== '15.000 few', shine = now ? Math.min(1.1, Math.max(0.02, DAY.E / 4.7)) : 1;
  if (now) {
    const k = 1 / Math.max(DAY.low.g, 0.02) * Math.min(1, DAY.low.g / 0.64);
    zenith.copy(DAY.top).lerp(DAY.mid, 0.5).multiplyScalar(k);
    horizon.copy(DAY.low).multiplyScalar(k);
    ground.multiplyScalar(Math.max(0.03, Math.min(1.1, DAY.all)));
  }
  const col = [];
  const p = geo.attributes.position;
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 10;
    if (y >= 0) c.copy(horizon).lerp(zenith, Math.pow(y, 0.55));
    else c.copy(horizon).lerp(ground, Math.min(1, -y * 4));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  scene.add(sky);
  const sunGeo = new THREE.SphereGeometry(0.9, 12, 8);
  const sun = new THREE.Mesh(sunGeo, new THREE.MeshBasicMaterial({ color: (now ? DAY.color.clone() : new THREE.Color('#fff2d8')).multiplyScalar(14 * shine) }));
  sun.position.copy(sunDir).normalize().multiplyScalar(8.5);
  scene.add(sun);
  const dispose = () => [geo, sunGeo, sky.material, sun.material].forEach((o) => o.dispose());
  return { scene, dispose };
}
