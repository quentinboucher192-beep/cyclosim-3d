// Turntable preview of the rider (Profile screen). Drag to rotate.
import * as THREE from 'three';
import { RiderModel } from './rider.js';
import { makeEnvironment } from './envmap.js';
import { LAYER_SHADE } from './fuse.js';

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(120,135,160,0.55)');
  gr.addColorStop(0.7, 'rgba(70,82,105,0.25)');
  gr.addColorStop(1, 'rgba(40,50,70,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class RiderPreview {
  constructor(container, look) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.domElement.className = 'preview-canvas';
    container.appendChild(r.domElement);

    const scene = (this.scene = new THREE.Scene());
    const sunDir = new THREE.Vector3(-0.5, 0.8, 0.45).normalize();
    scene.add(new THREE.HemisphereLight('#e4eeff', '#3b4255', 1.3));
    const sun = new THREE.DirectionalLight('#fff4e4', 2.6);
    sun.position.copy(sunDir).multiplyScalar(6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 15 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.01;
    sun.shadow.camera.layers.enable(LAYER_SHADE);
    scene.add(sun);
    const rim = new THREE.DirectionalLight('#9fc2ff', 0.8);
    rim.position.set(1.5, 1.2, -2.5);
    scene.add(rim);
    this.floorTex = floorTexture();
    const floor = (this.floor = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.MeshBasicMaterial({ map: this.floorTex, transparent: true, depthWrite: false })));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    const catcher = (this.catcher = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.ShadowMaterial({ opacity: 0.35 })));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = 0.002;
    catcher.receiveShadow = true;
    scene.add(catcher);
    try {
      this.envRT = makeEnvironment(r, sunDir);
    } catch {
      this.envRT = null;
    }

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.angle = -2.2; // three-quarter view, drive side
    this.spin = 0.25;
    this._build(look);

    // drag to rotate
    let drag = null;
    const el = r.domElement;
    el.onpointerdown = (e) => {
      drag = { x: e.clientX, a: this.angle };
      el.setPointerCapture(e.pointerId);
      this.idle = 0;
    };
    el.onpointermove = (e) => {
      if (!drag) return;
      this.angle = drag.a + (e.clientX - drag.x) * 0.012;
    };
    el.onpointerup = el.onpointercancel = () => (drag = null);
    this._drag = () => drag;
    this.idle = 3;

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this.resize();
    this._last = performance.now();
    const loop = (t) => {
      this._raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - this._last) / 1000);
      this._last = t;
      this.frame(dt);
    };
    this._raf = requestAnimationFrame(loop);
  }

  // Rebuilds are coalesced so dragging a colour picker stays fluid.
  setLook(look) {
    this._pending = look;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this._build(this._pending);
    }, 90);
  }

  _build(look) {
    if (this.rider) {
      this.scene.remove(this.rider);
      this.rider.dispose();
    }
    this.rider = new RiderModel(look);
    if (this.envRT) this.rider.setEnvironment(this.envRT.texture);
    this.scene.add(this.rider);
    this.frame(0);
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.frame(0);
  }

  frame(dt) {
    if (!this.rider) return;
    if (this._drag && !this._drag()) {
      this.idle += dt;
      if (this.idle > 2) this.angle += this.spin * dt;
    }
    this.rider.rotation.y = this.angle;
    this.rider.update(dt, 8.5, 88, { grade: 0, power: 220 });
    const d = 4.3;
    this.camera.position.set(0, 1.35, d);
    this.camera.lookAt(0, 0.72, 0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    clearTimeout(this._timer);
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    this.scene.remove(this.rider);
    this.rider.dispose();
    this.floor.geometry.dispose();
    this.floor.material.dispose();
    this.catcher.geometry.dispose();
    this.catcher.material.dispose();
    this.floorTex.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
