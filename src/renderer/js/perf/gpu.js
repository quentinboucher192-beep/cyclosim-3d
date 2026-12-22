// Time of the graphics card and what is sent to it.
import { perf } from './perf.js';

const N = 8; // pictures measured at the same time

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
    if (this.ext) for (let i = 0; i < N; i++) this.q[i] = gl.createQuery();
  }

  begin(seq) {
    if (!this.ext || this.busy || this.n === N) return;
    // (one measure at a time on a card: somebody else's comes first)
    if (this.gl.getQuery(this.ext.TIME_ELAPSED_EXT, this.gl.CURRENT_QUERY)) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.q[this.head]);
    this.seq[this.head] = seq;
    this.busy = true;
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
    while (this.n) {
      const i = (this.head - this.n + N) % N, q = this.q[i];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return;
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      this.n--;
      // (disjoint: the clock of the card jumped, the figure means nothing)
      if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT) && ms > 0 && ms < 6e4) sink.card(this.seq[i], ms);
    }
  }

  dispose() {
    this.end();
    if (this.ext) for (const q of this.q) this.gl.deleteQuery(q);
    this.ext = null;
    this.n = 0;
  }
}

// The calls that can hold a picture up: preparing a material (shader), sending
// a photo or a mesh, reading back from the card. The drawing calls themselves,
// by hundreds in each picture, are left alone.
const CALLS = {
  shaders: ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation'],
  textures: ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'generateMipmap'],
  geometrie: ['bufferData', 'bufferSubData'],
  relecture: ['readPixels', 'getBufferSubData'],
};

// (width, height) are not at the same place in all the forms of these calls
function pixels(name, a) {
  if (name === 'texImage2D') return a.length >= 9 ? a[3] * a[4] : area(a[5]);
  if (name === 'texSubImage2D') return a.length >= 9 ? a[4] * a[5] : area(a[6]);
  return 0;
}
const area = (src) => (src && (src.width || src.videoWidth || 0) * (src.height || src.videoHeight || 0)) || 0;
const bytes = (a, i) => (typeof a[i] === 'number' ? a[i] : (a[i] && a[i].byteLength) || 0);

export function spyGL(gl) {
  const back = [];
  for (const [part, names] of Object.entries(CALLS)) {
    for (const name of names) {
      const f = gl[name];
      if (typeof f !== 'function') continue;
      gl[name] = function () {
        if (!perf.on) return f.apply(gl, arguments);
        if (part === 'textures') {
          const px = pixels(name, arguments);
          if (px) perf.count('pixelsEnvoyes', px);
        } else if (part === 'geometrie') perf.count('octetsGeometrie', bytes(arguments, name === 'bufferData' ? 1 : 2));
        else if (name === 'linkProgram') perf.count('shadersPrepares', 1);
        perf.begin(part);
        try {
          return f.apply(gl, arguments);
        } finally {
          perf.end(part);
        }
      };
      back.push(() => delete gl[name]);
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
