// The first drawing of each material. A graphics driver may refuse one of them
// and let go of everything at once (seen on a real computer: each time at the
// first drawings, all the programs being ready). While the 3D is prepared, one
// pixel is read back around the first drawing of each: the one that made the
// card fall is known by its name. It goes into the report, and the next 3D does
// without it (losses.js).
import * as THREE from 'three';
import { PACKED, blame, refused } from './losses.js';

const MARK = 201;
// What one rides on: in one colour rather than not at all.
const PLAIN = [[/^(road|pavement|street)/, 0x55575a], [/^(ground|land)/, 0x6b7350]];

// The name of a material: that of its programs.
const names = new WeakMap();
export function drawName(m, o) {
  let n = names.get(m);
  if (!n) {
    const own = Object.hasOwn(m, 'customProgramCacheKey') ? String(m.customProgramCacheKey()) : '';
    n = (own && own.length < 90 ? own : '') || m.name || m.type + (m.uniforms ? ':' + Object.keys(m.uniforms).slice(0, 5).join('+') : '');
    names.set(m, n);
  }
  return o && o.isInstancedMesh ? n + ' *' : n;
}

export class FirstDraws {
  constructor(renderer) {
    this.renderer = renderer;
    this.gl = renderer.getContext();
    this.direct = renderer.renderBufferDirect;
    this.seen = new Set();
    this.out = refused();
    this.out.delete(PACKED); // (not a material)
    this.plain = new Map();
    this.pixel = new Uint8Array(4);
    this.spot = null;
    this.on = this.fallen = false;
    if (this.out.size) this._put();
  }
  _put() {
    this.renderer.renderBufferDirect = (...a) => this._draw(...a);
  }
  // scene: its own materials can be left out; not those that make the picture
  // of it (they fill the screen).
  start(scene) {
    this.scene = scene;
    this.on = true;
    this._put();
  }
  stop() {
    this.on = false;
    if (!this.out.size) this.renderer.renderBufferDirect = this.direct;
    if (this.spot && !this.gl.isContextLost()) {
      this.gl.deleteFramebuffer(this.spot[0]);
      this.gl.deleteRenderbuffer(this.spot[1]);
    }
    this.spot = null;
  }
  // Is the card still there? (It has to answer now: a lost one is only told
  // later to the page, but it gives no pixel.)
  alive() {
    const { gl, pixel } = this;
    if (gl.isContextLost()) return false;
    const was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), pack = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
    if (pack) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    if (!this.spot) {
      const f = gl.createFramebuffer(), r = gl.createRenderbuffer(), old = gl.getParameter(gl.RENDERBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f);
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, 1, 1);
      gl.framebufferRenderbuffer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r);
      gl.bindRenderbuffer(gl.RENDERBUFFER, old);
      this.spot = [f, r];
    } else gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.spot[0]);
    pixel.fill(MARK);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
    if (pack) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pack);
    return pixel[0] !== MARK;
  }
  // Between two steps of the preparation: what was it doing if it has fallen?
  step(what) {
    if (this.on && !this.fallen && !this.alive()) this._fell(what, false);
  }
  _fell(name, leave) {
    this.fallen = true;
    blame(name, leave);
  }
  _draw(camera, scene, geometry, material, object, group) {
    const name = drawName(material, object);
    if (this.out.has(name)) {
      material = this._plain(name, material, object);
      if (!material) return;
    }
    if (!this.on || this.fallen || this.seen.has(name)) return this.direct.call(this.renderer, camera, scene, geometry, material, object, group);
    this.seen.add(name);
    if (!this.alive()) return this._fell('avant ' + name, false);
    this.direct.call(this.renderer, camera, scene, geometry, material, object, group);
    if (!this.alive()) this._fell(name, scene === null || scene === this.scene);
  }
  _plain(name, m, o) {
    if (!this.plain.has(name)) {
      const how = !o.isInstancedMesh && PLAIN.find(([what]) => what.test(name));
      this.plain.set(name, how ? new THREE.MeshLambertMaterial({ color: how[1], side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits }) : null);
    }
    return this.plain.get(name);
  }
}
