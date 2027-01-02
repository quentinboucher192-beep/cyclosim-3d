// Turntable preview of the rider (Profile screen). Drag to rotate.
//
// It is made once, piece by piece when it comes near the visible part of the
// page, and kept from one visit to the next (out of the page, nothing moves).
// dispose() gives everything back: when a ride or a replay starts.
import * as THREE from 'three';
import { AFTERNOON, leaveScreen, lightScreen, setDay } from './day.js';
import { api } from '../api.js';
import { RiderModel, preloadRider } from './rider.js';
import { askEnvironment } from './envmap.js';
import { LAYER_SHADE } from './fuse.js';
import { firstCorner } from './programs.js';
import { worldsGone } from './world.js';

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

const PACE = 29; // ms between two pictures, at least: 30 per second
const breath = () => new Promise((go) => setTimeout(go));

export class RiderPreview {
  // failed(e): no 3D on this computer
  constructor(failed) {
    this.failed = failed;
    this.steps = [() => preloadRider('medium', this.look.model), () => worldsGone(), () => this._open(), () => this._light(), () => this._ready(), () => this._sky(), () => this._build(), () => this.renderer.compileAsync(this.scene, this.camera), () => (this._parts = this._parts || this._first().finally(() => (this._parts = null))), () => this.frame(0)];
    this.angle = -2.2; // three-quarter view, drive side
    this.spin = 0.25;
    this.idle = 3;
    this.shown = true;
    this.off = api.perf.onShown((on) => {
      this.shown = on;
      this._go();
    });
    this._back = () => this._go();
    document.addEventListener('visibilitychange', this._back);
  }

  // Goes into the page. waiting: what stands there until the first picture.
  attach(container, look, waiting) {
    this.detach();
    const mine = this.visit;
    this.container = container;
    this.waiting = waiting;
    if (this.done >= this.steps.length && !this._lost()) this._put();
    this.setLook(look);
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(container);
    this._io = new IntersectionObserver((l) => {
      this.seen = l[l.length - 1].isIntersecting;
      this._go();
    });
    this._io.observe(container);
    this._near = new IntersectionObserver((l) => {
      if (!l.some((e) => e.isIntersecting)) return;
      this._near.disconnect();
      this._make(mine).catch((e) => {
        if (mine === this.visit) this.failed(e);
      });
    }, { root: document.getElementById('main'), rootMargin: '300px 0px' });
    this._near.observe(container);
  }

  // Out of the page: it waits for the next visit.
  detach() {
    this.visit = (this.visit || 0) + 1;
    for (const o of [this._ro, this._io, this._near]) if (o) o.disconnect();
    cancelAnimationFrame(this._raf);
    clearTimeout(this._wait);
    this._raf = this._wait = 0;
    this.seen = false;
    this.container = null;
    if (this.renderer) this.renderer.domElement.remove();
  }

  // What is left to make, one thing at a time: the page answers in between.
  async _make(mine) {
    if (this._lost()) this._free();
    while (this.done < this.steps.length) {
      await breath();
      if (mine !== this.visit) return;
      const n = this.done;
      await this.steps[n]();
      if (this.done === n) this.done++;
    }
    if (mine !== this.visit) return;
    this._put();
    this.frame(0);
    this._go();
  }
  done = 0;
  _lost = () => !!this.renderer && this.renderer.getContext().isContextLost();
  _put() {
    if (this.waiting) this.waiting.remove();
    this.waiting = null;
    if (this.renderer.domElement.parentNode !== this.container) this.container.appendChild(this.renderer.domElement);
  }

  // Turns only when somebody can see it.
  _go() {
    if (this._raf || this._wait || this.done < this.steps.length || !this.container || !this.seen || !this.shown || document.hidden) return;
    this._raf = requestAnimationFrame((t) => {
      const dt = t - (this._last || 0);
      this._raf = 0;
      if (dt < PACE) return this._go(); // (a fast screen)
      this._last = t;
      this.frame(Math.min(0.05, dt / 1000));
      this._wait = setTimeout(() => {
        this._wait = 0;
        this._go();
      }, PACE - 9);
    });
  }

  _open() {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    firstCorner(r.getContext());
    setDay(AFTERNOON); // (not the night of the last ride)
    lightScreen(r);
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.domElement.className = 'preview-canvas';
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this._drags(r.domElement);
    this.resize();
  }

  _light() {
    const r = this.renderer, scene = (this.scene = new THREE.Scene());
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
    this.ask = null;
    try {
      this.ask = askEnvironment(r, sunDir);
    } catch {} // (no reflections)
  }

  // The programs are made beside the page: the first one asked too early would stop it.
  async _ready() {
    const r = this.renderer;
    for (const end = performance.now() + 8000; this.renderer === r && performance.now() < end && !r.info.programs.every((p) => p.isReady()); ) await new Promise((go) => setTimeout(go, 20));
  }

  _sky() {
    if (!this.ask) return;
    try {
      this.envRT = this.ask.draw();
    } catch {
      this.envRT = null;
    }
    this.ask = null;
  }

  // The first picture of all, one piece more at a time, then its shadow.
  async _first() {
    const r = this.renderer, list = [];
    this.scene.traverse((o) => o.isMesh && o.visible && list.push(o));
    const casts = list.filter((o) => o.castShadow);
    for (const o of list) o.visible = o.castShadow = false;
    try {
      for (const [l, what] of [[list, 'visible'], [casts, 'castShadow']]) {
        for (const o of l) {
          o[what] = true;
          r.render(this.scene, this.camera);
          await breath();
          if (this.renderer !== r) return;
        }
      }
    } finally {
      for (const o of list) o.visible = true;
      for (const o of casts) o.castShadow = true;
    }
  }

  // drag to rotate
  _drags(el) {
    let drag = null;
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
  }

  // (other colours: nothing is built again; another position: the hands go there;
  // another bike: once it has been read, in one picture)
  setLook(look) {
    this.look = look;
    if (!this.rider) return;
    this.rider.setLook(look);
    if (look.model !== this.model) this._change();
  }

  // The bike that is asked for, however often that changes while one is read.
  async _change() {
    if (this._changing) return;
    this._changing = true;
    try {
      for (let r = this.renderer; this.rider && this.renderer === r && this.look.model !== this.model; ) {
        const { model } = this.look;
        await preloadRider('medium', model);
        await breath();
        if (!this.rider || this.renderer !== r || this.look.model !== model) continue;
        const old = this.rider.setBike(this.look, this.envRT && this.envRT.texture);
        this.model = model;
        this.frame(0);
        old.dispose(); // (last: the new one has taken over its programs)
      }
    } catch (e) {
      console.warn('bike', e); // (the one before stays)
    } finally {
      this._changing = false;
    }
  }

  async _build() {
    // (another one may have been chosen since the first step)
    for (let m; m !== this.look.model; ) await preloadRider('medium', (m = this.look.model));
    this.rider = new RiderModel(this.look);
    this.model = this.look.model;
    if (this.envRT) this.rider.setEnvironment(this.envRT.texture);
    this.scene.add(this.rider);
    this._pose(0);
  }

  resize() {
    const w = this.container ? this.container.clientWidth : 0, h = this.container ? this.container.clientHeight : 0;
    if (!w || !h || !this.renderer || (w === this.w && h === this.h)) return;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.done >= this.steps.length) this.frame(0);
  }

  frame(dt) {
    if (!this.rider) return;
    this._pose(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _pose(dt) {
    if (this._drag && !this._drag()) {
      this.idle += dt;
      if (this.idle > 2) this.angle += this.spin * dt;
    }
    this.rider.rotation.y = this.angle;
    this.rider.update(dt, 8.5, 88, { grade: 0, power: 220 });
    const d = 4.3;
    this.camera.position.set(0, 1.35, d);
    this.camera.lookAt(0, 0.72, 0);
  }

  dispose() {
    this.detach();
    this.off();
    document.removeEventListener('visibilitychange', this._back);
    this._free();
  }

  // (it may be half made)
  _free() {
    this.rider?.dispose();
    this.floor?.geometry.dispose();
    this.floor?.material.dispose();
    this.catcher?.geometry.dispose();
    this.catcher?.material.dispose();
    this.floorTex?.dispose();
    this.ask?.dispose();
    this.envRT?.dispose();
    this.renderer?.dispose();
    if (this.renderer) leaveScreen(this.renderer);
    this.renderer?.forceContextLoss();
    this.renderer?.domElement.remove();
    this.rider = this.floor = this.catcher = this.floorTex = this.ask = this.envRT = this.renderer = null;
    this.done = this.w = this.h = 0;
  }
}
