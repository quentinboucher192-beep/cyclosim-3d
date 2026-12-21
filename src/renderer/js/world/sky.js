// Gradient sky dome with sun glow + drifting cloud sprites.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

export const HORIZON = new THREE.Color('#c9dced');

export class Sky {
  constructor(scene, sunDir) {
    this.scene = scene;
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color('#2f6fc0') },
        mid: { value: new THREE.Color('#7fb0e0') },
        horizon: { value: HORIZON.clone() },
        sunDir: { value: sunDir.clone().normalize() },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
        void main(){
          float h = clamp(vDir.y, -1.0, 1.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, h));
          c = mix(c, top, smoothstep(0.18, 0.8, h));
          if (h < 0.0) c = horizon;
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          c += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.25);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat);
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    // clouds
    this.cloudTex = cloudTexture();
    this.clouds = new THREE.Group();
    const rnd = mulberry32(42);
    for (let i = 0; i < 46; i++) {
      const m = new THREE.SpriteMaterial({ map: this.cloudTex, transparent: true, opacity: 0.55 + rnd() * 0.35, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(m);
      const sc = 900 + rnd() * 1600;
      sp.scale.set(sc, sc * (0.35 + rnd() * 0.15), 1);
      sp.userData.base = new THREE.Vector3((rnd() - 0.5) * 24000, 1600 + rnd() * 1500, (rnd() - 0.5) * 24000);
      this.clouds.add(sp);
    }
    this.clouds.renderOrder = -900;
    scene.add(this.clouds);
  }

  update(camera, time) {
    this.dome.position.copy(camera.position);
    const W = 24000;
    for (const sp of this.clouds.children) {
      const b = sp.userData.base;
      // wrap clouds around the camera so the sky is never empty
      const x = ((((b.x + time * 4 - camera.position.x) % W) + W * 1.5) % W) - W / 2;
      const z = ((((b.z - camera.position.z) % W) + W * 1.5) % W) - W / 2;
      sp.position.set(camera.position.x + x, camera.position.y * 0.3 + b.y, camera.position.z + z);
    }
  }

  dispose() {
    this.scene.remove(this.dome, this.clouds);
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    for (const sp of this.clouds.children) sp.material.dispose();
    this.cloudTex.dispose();
  }
}

function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  const rnd = mulberry32(3);
  for (let i = 0; i < 26; i++) {
    const x = 40 + rnd() * 176, y = 55 + (rnd() - 0.5) * 40, r = 18 + rnd() * 32;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
