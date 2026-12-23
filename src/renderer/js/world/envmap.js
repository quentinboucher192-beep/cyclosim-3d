// Small prefiltered sky/ground environment so glossy materials (paint,
// carbon, lenses) pick up believable reflections. Built once per renderer.
import * as THREE from 'three';

export function makeEnvironment(renderer, sunDir = new THREE.Vector3(-0.45, 0.75, -0.35)) {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 24);
  const zenith = new THREE.Color('#5d8fd6'), horizon = new THREE.Color('#d8e6f2'), ground = new THREE.Color('#5b6148');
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
  const sun = new THREE.Mesh(sunGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2d8').multiplyScalar(14) }));
  sun.position.copy(sunDir).normalize().multiplyScalar(8.5);
  scene.add(sun);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.03);
  pmrem.dispose();
  geo.dispose();
  sunGeo.dispose();
  sky.material.dispose();
  sun.material.dispose();
  return rt; // caller owns rt (rt.texture is the env map; rt.dispose() to free)
}
