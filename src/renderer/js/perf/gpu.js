// Time of the graphics card and what is sent to it.
import { perf } from './perf.js';

const N = 8; // pictures measured at the same time
const CUTS = 40; // steps of one picture, at most

// The card works a few pictures behind: its times are read when they are
// ready, and given back with the number of their picture. Never waited for.
export class CardTimer {
  constructor(gl) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.q = new Array(N).fill(null);
    this.seq = new Float64Array(N);
    this.head = 0; // next one to use
    this.n = 0; // waiting
    this.busy = false;
    this.cuts = new Array(N).fill(null); // a picture measured step by step: [[its query, the step], …]
    this.spare = []; // (their queries, to use again)
    this.told = null; // told(seq, [[step, ms], …])
    if (this.ext) for (let i = 0; i < N; i++) this.q[i] = gl.createQuery();
  }

  begin(seq) {
    if (!this.ext) return;
    if (this.busy) {
      // (an error stopped the drawing before end(): this time is not a picture's)
      this.seq[this.head] = NaN;
      this.end();
    }
    if (this.n === N) return;
    // (one measure at a time on a card: somebody else's comes first)
    if (this.gl.getQuery(this.ext.TIME_ELAPSED_EXT, this.gl.CURRENT_QUERY)) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.q[this.head]);
    this.seq[this.head] = seq;
    this.busy = true;
  }

  // Another step of the picture in progress begins (heavy.js, for a few pictures of a
  // ride). The time of the picture is then the sum. False: this one is not measured.
  step(name) {
    if (!this.busy) return false;
    const gl = this.gl, T = this.ext.TIME_ELAPSED_EXT, l = this.cuts[this.head];
    if (!l) this.cuts[this.head] = [[this.q[this.head], name]]; // (with what came before)
    else if (l.length < CUTS) {
      const q = this.spare.pop() || gl.createQuery();
      if (!q) return true; // (the card is lost)
      gl.endQuery(T);
      gl.beginQuery(T, q);
      l.push([q, name]);
    }
    return true;
  }

  end() {
    if (!this.busy) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.busy = false;
    this.head = (this.head + 1) % N;
    this.n++;
  }

  // sink.card(seq, ms) for every time that is ready
  read(sink) {
    const gl = this.gl;
    let first = true;
    while (this.n) {
      const i = (this.head - this.n + N) % N, q = this.q[i], cuts = this.cuts[i];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
      if (cuts && !cuts.every((c) => gl.getQueryParameter(c[0], gl.QUERY_RESULT_AVAILABLE))) return;
      // disjoint: the clock of the card jumped, all the times that wait mean
      // nothing (asked once: the answer is forgotten when it is read)
      if (first && gl.getParameter(this.ext.GPU_DISJOINT_EXT)) this.seq.fill(NaN);
      first = false;
      const ms = cuts ? this._sum(i, cuts) : gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      this.n--;
      if (ms > 0 && ms < 6e4) sink.card(this.seq[i], ms);
    }
  }

  _sum(i, cuts) {
    const gl = this.gl, steps = cuts.map(([q, name]) => [name, gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6]);
    this.cuts[i] = null;
    for (const [q] of cuts.slice(1)) this.spare.push(q);
    const ms = steps.reduce((s, x) => s + x[1], 0);
    if (this.told && this.seq[i] >= 0 && ms > 0 && ms < 6e4) this.told(this.seq[i], steps);
    return ms;
  }

  dispose() {
    this.end();
    this.told = null;
    if (this.ext) for (const q of [...this.q, ...this.spare, ...this.cuts.flatMap((l) => (l ? l.slice(1).map((c) => c[0]) : []))]) this.gl.deleteQuery(q);
    this.cuts.fill(null);
    this.spare = [];
    this.ext = null;
    this.n = 0;
  }
}

// The calls that can hold a picture up: preparing a material (shader), sending
// a photo or a mesh, reading back from the card. The drawing calls themselves,
// by hundreds in each picture, are left alone.
const CALLS = {
  shaders: ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation'],
  textures: ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'compressedTexImage3D', 'compressedTexSubImage3D', 'generateMipmap'],
  geometrie: ['bufferData', 'bufferSubData'],
  relecture: ['readPixels', 'getBufferSubData'],
};

// (width, height) are not at the same place in all the forms of these calls;
// without data, room is made but nothing is sent
function pixels(name, a) {
  switch (name) {
    case 'texImage2D': return a.length >= 9 ? (a[8] ? sent(a[3], a[4]) : 0) : image(a[5]);
    case 'texSubImage2D': return a.length >= 9 ? (a[8] ? sent(a[4], a[5]) : 0) : image(a[6]);
    case 'compressedTexImage2D': return sent(a[3], a[4]);
    case 'compressedTexSubImage2D': return sent(a[4], a[5]);
    // (piles of images of the same size)
    case 'texImage3D': return a[9] ? sent(a[3], a[4], a[5]) : 0;
    case 'texSubImage3D': return a[10] ? sent(a[5], a[6], a[7]) : 0;
    case 'compressedTexImage3D': return sent(a[3], a[4], a[5]);
    case 'compressedTexSubImage3D': return sent(a[5], a[6], a[7]);
    default: return 0;
  }
}
const image = (src) => (src ? sent(src.width || src.videoWidth || 0, src.height || src.videoHeight || 0) : 0);
// (the size of the largest one tells which image it is)
function sent(w, h, pile = 1) {
  if (w * h > perf.sentW * perf.sentH) {
    perf.sentW = w;
    perf.sentH = h;
  }
  return w * h * pile || 0;
}
const bytes = (a, i) => (typeof a[i] === 'number' ? a[i] : (a[i] && a[i].byteLength) || 0);

export function spyGL(gl) {
  const back = [];
  for (const [part, names] of Object.entries(CALLS)) {
    for (const name of names) {
      const f = gl[name], own = Object.prototype.hasOwnProperty.call(gl, name);
      if (typeof f !== 'function') continue;
      gl[name] = function () {
        if (!perf.on) return f.apply(gl, arguments);
        if (part === 'textures') {
          const px = pixels(name, arguments);
          if (px) {
            perf.count('pixelsEnvoyes', px);
            perf.count('imagesEnvoyees', 1);
          }
        } else if (part === 'geometrie') perf.count('octetsGeometrie', bytes(arguments, name === 'bufferData' ? 1 : 2));
        else if (name === 'linkProgram') perf.count('shadersPrepares', 1);
        perf.begin(part);
        try {
          return f.apply(gl, arguments);
        } finally {
          perf.end(part);
        }
      };
      back.push(() => (own ? (gl[name] = f) : delete gl[name])); // (see world/programs.js)
    }
  }
  return () => back.forEach((f) => f());
}

// "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0 …)" as
// the graphics driver says it.
export function cardString(gl) {
  try {
    const d = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  } catch {
    return '';
  }
}
