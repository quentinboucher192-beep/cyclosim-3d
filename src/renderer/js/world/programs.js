// The programs of the graphics card, written before they are needed.
// Each new version of the application has programs this computer has never seen.
// On Windows they are translated, then the driver works on them: up to a minute
// on a laptop, that the rider spends in front of the loading screen. The list
// comes with the application (assets/programs): they are written behind the
// first screens instead, in a 3D picture nobody sees yet. The next landscape
// takes that picture for its own (spareScreen), and finds its programs there,
// the work of the driver included. The disk keeps their translation (see
// ANGLEPerContextBlobCache in src/main/main.js): they come back at once the
// next time. A ride that starts in the meantime stops this, takes what is there,
// and asks for the others itself.
import { api } from '../api.js';
import { state } from '../state.js';
import { cardString } from '../perf/gpu.js';

const CALM = 4000; // (ms) after the start, or after a ride
const TOGETHER = 4; // written at the same time (each one keeps a processor busy)
const LOT = 8; // read at a time
// What three.js turns on, in its order: a program is known by it too.
const EXTENSIONS = ['EXT_color_buffer_float', 'WEBGL_clip_cull_distance', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'WEBGL_multisampled_render_to_texture', 'WEBGL_render_shared_exponent', 'EXT_clip_control', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile'];

let job = null, away = false, held = false, timer = 0;
let spare = null; // { canvas, gl, par, made: name -> program, told: what the reports say of it }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// To call whenever the first screens are shown: does nothing once it is done.
export function planPrograms() {
  const G = state.settings.graphics;
  clearTimeout(timer);
  if (job || away || held || G.softwareGL) return;
  if (spare && spare.gl.isContextLost()) spare = null;
  if (!spare || spare.told.qualite !== G.quality) timer = setTimeout(write, CALM);
}

// A ride or a replay takes the whole computer.
export function programsAway(on) {
  away = on;
  if (on) {
    clearTimeout(timer);
    if (job) job.stop = true;
  } else planPrograms();
}

// The 3D of the last ride is still there, with its programs: another picture would take the
// place of a second one in the memory (see again.js).
export function holdPrograms(on) {
  held = on;
  if (!on) planPrograms();
  else {
    clearTimeout(timer);
    if (job) job.stop = true;
  }
}

// For the next landscape: a picture whose programs are ready (or being written),
// as WebGLRenderer wants it; nothing if there is none.
export function spareScreen() {
  const s = spare;
  spare = null;
  if (job) job.stop = true;
  if (!s || s.gl.isContextLost()) return null;
  giveReady(s);
  return { canvas: s.canvas, context: s.gl };
}

// What the reports say of it (null: this landscape started without).
const told = new WeakMap();
export const preparedFor = (gl) => told.get(gl) || null;

// A name for a text: two numbers of 32 bits (Math.imul mixes them well).
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  return `${s.length}.${a >>> 0}.${b >>> 0}`;
}
const nameOf = (vertex, fragment, bind) => `${hash(vertex)}|${hash(fragment)}|${bind.join()}`;

// The flat values of a triangle are read at its last corner; Direct3D only knows
// the first one, and pays for the other with a stage more at each draw. Ours are
// the same at the three corners: the first one will do. (Before any program.)
export function firstCorner(gl) {
  const e = gl.getExtension('WEBGL_provoking_vertex');
  if (e) e.provokingVertexWEBGL(e.FIRST_VERTEX_CONVENTION_WEBGL);
}

function open() {
  const canvas = document.createElement('canvas');
  // (exactly as three.js would open it)
  const gl = canvas.getContext('webgl2', { alpha: true, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false });
  if (!gl) return null;
  firstCorner(gl);
  let par = null;
  for (const e of EXTENSIONS) par = gl.getExtension(e);
  if (!par) return null; // (each one would hold up the page)
  return { canvas, gl, par, made: new Map(), told: { qualite: '', carte: cardString(gl), programmes: 0, ms: 0, pires: [], donnes: 0 } };
}

function link(gl, p, parts, bind) {
  for (const [kind, text] of parts) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s); // (goes with the program)
  }
  for (const [i, name] of bind) gl.bindAttribLocation(p, i, name);
  gl.linkProgram(p);
}

// From now on three.js draws in this picture. It writes its programs as usual:
// one that is already there is taken in its place, once (three.js remembers the
// values it gave to each of its own).
function giveReady({ gl, made, told: say }) {
  const P = WebGL2RenderingContext.prototype, text = new WeakMap(), parts = new WeakMap(), bound = new WeakMap(), real = new WeakMap();
  const add = (map, k, v) => (map.has(k) ? map.get(k).push(v) : map.set(k, [v]));
  told.set(gl, say);
  // nothing is written before the program is asked for
  const written = new WeakSet(), compile = (s) => {
    if (written.has(s) || !text.has(s)) return;
    written.add(s);
    P.shaderSource.call(gl, s, text.get(s));
    P.compileShader.call(gl, s);
  };
  gl.shaderSource = (s, t) => void text.set(s, t);
  gl.compileShader = () => {};
  gl.getShaderParameter = (s, n) => {
    compile(s);
    return P.getShaderParameter.call(gl, s, n);
  };
  gl.attachShader = (p, s) => add(parts, p, s);
  gl.bindAttribLocation = (p, i, name) => add(bound, p, [i, name]);
  gl.linkProgram = (p) => {
    const list = parts.get(p) || [], bind = bound.get(p) || [], name = list.length === 2 ? nameOf(text.get(list[0]), text.get(list[1]), bind) : '', ready = made.get(name);
    if (ready) {
      made.delete(name);
      real.set(p, ready);
      say.donnes++;
      return;
    }
    for (const s of list) {
      compile(s);
      P.attachShader.call(gl, p, s);
    }
    for (const [i, n] of bind) P.bindAttribLocation.call(gl, p, i, n);
    P.linkProgram.call(gl, p);
  };
  for (const f of ['getProgramParameter', 'getProgramInfoLog', 'getActiveAttrib', 'getAttribLocation', 'getActiveUniform', 'getUniformLocation', 'getUniformBlockIndex', 'uniformBlockBinding', 'useProgram', 'validateProgram']) {
    gl[f] = (p, a, b) => {
      const q = (p && real.get(p)) || p;
      return f === 'useProgram' || f === 'validateProgram' || f === 'getProgramInfoLog' ? P[f].call(gl, q) : f === 'uniformBlockBinding' ? P[f].call(gl, q, a, b) : P[f].call(gl, q, a);
    };
  }
  gl.deleteProgram = (p) => {
    const q = p && real.get(p);
    if (q) P.deleteProgram.call(gl, q);
    P.deleteProgram.call(gl, p);
  };
}

async function write() {
  const quality = state.settings.graphics.quality, me = (job = { stop: false }), line = document.getElementById('sidePrep');
  try {
    if (!spare || spare.gl.isContextLost()) spare = open();
    if (!spare) return;
    const mine = spare, { gl, par, made, told: say } = mine, going = new Map(), t0 = performance.now();
    Object.assign(say, { qualite: '', programmes: 0, ms: 0, pires: [] });
    let total = 1, read = 0, done = 0, lot = [];
    const mineStill = () => !me.stop && spare === mine && !gl.isContextLost();
    while ((read < total || lot.length || going.size) && mineStill()) {
      if (!lot.length && read < total) {
        const r = await api.programs.list(quality, read, LOT);
        if (!r.total) return;
        if (!mineStill()) break;
        total = r.total;
        lot = r.programs;
        read += lot.length;
      }
      while (lot.length && going.size < TOGETHER) {
        const [vertex, fragment, bind] = lot.shift(), name = nameOf(vertex, fragment, bind);
        if (made.has(name)) {
          done++;
          continue;
        }
        const p = gl.createProgram();
        link(gl, p, [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]], bind);
        made.set(name, p);
        going.set(p, [performance.now(), name, (/#define SHADER_NAME (\S+)/.exec(fragment) || [])[1] || '']);
      }
      // (from the disk they come at once)
      await wait(performance.now() - t0 < 1500 ? 10 : 50);
      if (!mineStill()) break;
      for (const [p, [t, name, called]] of going) {
        if (!gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR)) continue;
        going.delete(p);
        done++;
        say.pires.push([called, Math.round(performance.now() - t)]);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) made.delete(name); // (three.js will say what is wrong with it)
      }
      say.programmes = done;
      say.ms = Math.round(performance.now() - t0);
      // (nothing is said of what is quick)
      if (line && say.ms > 1500) {
        line.hidden = false;
        line.firstElementChild.textContent = `Préparation de la 3D ${done} / ${total}`;
        line.lastElementChild.firstElementChild.style.width = `${Math.round((100 * done) / total)}%`;
      }
    }
    say.pires = say.pires.sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (mineStill()) say.qualite = quality;
  } catch (e) {
    console.warn('programs in advance', e);
  } finally {
    if (line) line.hidden = true;
    job = null;
    if (!me.stop && spare && state.settings.graphics.quality !== quality) planPrograms(); // (changed in the meantime)
  }
}
