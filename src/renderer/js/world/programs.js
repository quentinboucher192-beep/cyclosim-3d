// The programs of the graphics card, written before they are needed.
// Each new version of the application has programs this computer has never seen.
// On Windows they are translated, then the driver works on them: up to a minute
// on a laptop, that the rider spends in front of the loading screen. Once
// written they are kept on the disk (see ANGLEPerContextBlobCache in
// src/main/main.js). So, the first time a version is opened, they are written
// behind the first screen: the list comes with the application (assets/programs).
// A ride that starts in the meantime stops this, and asks for the others itself.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { cardString } from '../perf/gpu.js';

const KEY = 'cyclo:programmes'; // { version, carte, faits: { medium: 1 } }
const CALM = 4000; // (ms) after the start, or after a ride
const TOGETHER = 3; // written at the same time (each one keeps a processor busy)
const LONG = 8000; // (ms) a loading that waited longer than this did not find them
// What three.js turns on, in its order: a program is known by it too.
const EXTENSIONS = ['EXT_color_buffer_float', 'WEBGL_clip_cull_distance', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'WEBGL_multisampled_render_to_texture', 'WEBGL_render_shared_exponent', 'EXT_clip_control', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile'];

let job = null, away = false, timer = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};
const keep = (o) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    /* it will be done again */
  }
};

// To call whenever the first screens are shown: does nothing once it is done.
export function planPrograms() {
  const G = state.settings.graphics, k = read();
  clearTimeout(timer);
  if (job || away || G.softwareGL || (k.version === app.version && k.faits && k.faits[G.quality])) return;
  timer = setTimeout(write, CALM);
}

// A ride or a replay takes the whole computer.
export function programsAway(on) {
  away = on;
  if (on) {
    clearTimeout(timer);
    if (job) job.stop = true;
  } else planPrograms();
}

// After a loading: were they really there? (the disk was cleaned, the driver changed…)
export function programsUsed(gl, took) {
  const k = read();
  if (k.version !== app.version || !k.faits) return;
  if (k.carte !== cardString(gl) || took.programmes > LONG) keep({});
}

function ask(gl, [vertex, fragment, bind]) {
  const p = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s); // (goes with the program)
  }
  for (const [i, name] of bind) gl.bindAttribLocation(p, i, name);
  gl.linkProgram(p);
  return p;
}

async function write() {
  const quality = state.settings.graphics.quality, version = app.version, me = (job = { stop: false });
  const line = document.getElementById('sidePrep'), going = new Set();
  let gl = null, done = 0;
  try {
    const list = await api.programs.list(quality);
    if (!list.length || me.stop) return;
    gl = document.createElement('canvas').getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
    if (!gl) return;
    let par = null;
    for (const e of EXTENSIONS) par = gl.getExtension(e);
    if (!par) return; // (each one would hold up the page)
    const ended = () => {
      for (const p of going) {
        if (!gl.getProgramParameter(p, par.COMPLETION_STATUS_KHR)) continue;
        gl.deleteProgram(p);
        going.delete(p);
        done++;
      }
    };
    const t0 = performance.now();
    let i = 0;
    while ((i < list.length || going.size) && !me.stop && !gl.isContextLost()) {
      while (i < list.length && going.size < TOGETHER) going.add(ask(gl, list[i++]));
      await wait(50);
      ended();
      // (nothing is said of what is quick)
      if (line && performance.now() - t0 > 1500) {
        line.hidden = false;
        line.firstElementChild.textContent = `Préparation de la 3D ${done} / ${list.length}`;
        line.lastElementChild.firstElementChild.style.width = `${Math.round((100 * done) / list.length)}%`;
      }
    }
    if (line) line.hidden = true;
    if (!me.stop && !gl.isContextLost()) {
      const k = read(), card = cardString(gl), same = k.version === version && k.carte === card;
      keep({ version, carte: card, faits: { ...(same ? k.faits : {}), [quality]: Math.round(performance.now() - t0) } });
    }
    // (taken away in the middle of its work, a program would hold up everything)
    while (going.size && !gl.isContextLost()) {
      await wait(200);
      ended();
    }
  } catch (e) {
    console.warn('programs in advance', e);
  } finally {
    if (line) line.hidden = true;
    const lose = gl && gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    job = null;
    if (!me.stop && state.settings.graphics.quality !== quality) planPrograms(); // (changed in the meantime)
  }
}
