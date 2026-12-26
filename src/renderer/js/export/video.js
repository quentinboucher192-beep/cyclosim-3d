// The MP4 file: the pictures of a film one after the other, through the video
// encoder of the computer (WebCodecs: H.264, VP9 where there is none), written
// to the disk as it goes. Nothing of the film stays in the memory.
import { Muxer, StreamTarget } from 'mp4-muxer';
import { api } from '../api.js';

export const RESOLUTIONS = {
  720: [1280, 720],
  1080: [1920, 1080],
  1440: [2560, 1440],
  2160: [3840, 2160],
  vertical: [1080, 1920],
};

// Megabits a second for 1920 x 1080 at 30 pictures a second, for a short film.
// A larger picture needs less for each of its pixels; twice as many pictures a
// second, less for each of them; a film that goes faster shows more that is new
// in each of them (up to half as much again, from five times the speed).
const RATES = { best: 16, quick: 10, express: 10 };
// A file stays a file that can be kept and sent: 1 GB at most, up to one hour of
// film (as much again for each hour beyond). seconds: how long the film is.
const MOST = 1e9, HOUR = 3600;
export const bitrateOf = (look, w, h, fps, speed = 1, seconds = 0) => {
  const free = (RATES[look] || RATES.best) * 1e6 * ((w * h) / 2073600) ** 0.8 * (fps / 30) ** 0.6 * Math.min(Math.max(speed, 1) ** 0.25, 1.5);
  return Math.round(Math.min(free, (MOST * 0.94 * 8 * Math.max(1, seconds / HOUR)) / Math.max(seconds, 1)));
};

// The levels of H.264: how many squares of 16 pixels in a picture, in a second,
// how many megabits a second (High profile).
const LEVELS = [['1f', 3600, 108000, 17.5], ['20', 5120, 216000, 25], ['28', 8192, 245760, 25], ['29', 8192, 245760, 62.5], ['2a', 8704, 522240, 62.5], ['32', 22080, 589824, 168], ['33', 36864, 983040, 300], ['34', 36864, 2073600, 300]];
export function levelOf(w, h, fps, bitrate) {
  const n = Math.ceil(w / 16) * Math.ceil(h / 16), l = LEVELS.find((l) => n <= l[1] && n * fps <= l[2] && bitrate <= l[3] * 1e6);
  return (l || LEVELS[LEVELS.length - 1])[0];
}

// Colours of high definition films (what the pictures are in: see world/film.js).
const COLOURS = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };
// picture: the bytes of an NV12 one, or a canvas
function frameOf(picture, w, h, i, fps) {
  const when = { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) };
  return picture instanceof Uint8Array ? new VideoFrame(picture, { ...when, format: 'NV12', codedWidth: w, codedHeight: h, colorSpace: COLOURS }) : new VideoFrame(picture, when);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// (an encoder may say that it can, and fail: three pictures, to be sure)
async function works(cfg) {
  const { width: w, height: h, framerate } = cfg;
  let out = 0, bad = false;
  const e = new VideoEncoder({ output: () => out++, error: () => (bad = true) });
  try {
    e.configure(cfg);
    const grey = new Uint8Array(w * h * 1.5).fill(128);
    for (let i = 0; i < 3 && !bad; i++) {
      const f = frameOf(grey, w, h, i, framerate);
      e.encode(f, { keyFrame: !i });
      f.close();
    }
    await Promise.race([e.flush(), sleep(30000).then(() => (bad = true))]);
  } catch {
    bad = true;
  }
  if (e.state !== 'closed') e.close();
  return !bad && out > 0;
}

async function pickEncoder(width, height, fps, bitrate) {
  const level = levelOf(width, height, fps, bitrate), same = { width, height, framerate: fps, bitrate, bitrateMode: 'variable', latencyMode: 'quality' };
  const list = [];
  for (const hardwareAcceleration of ['no-preference', 'prefer-software']) {
    // (High, Main, Baseline)
    for (const p of ['6400', '4d00', '42e0']) list.push({ ...same, codec: 'avc1.' + p + level, hardwareAcceleration, avc: { format: 'avc' } });
  }
  for (const codec of ['vp09.00.51.08', 'vp09.00.41.08', 'vp09.00.31.08']) list.push({ ...same, codec });
  for (const cfg of list) {
    const r = await VideoEncoder.isConfigSupported(cfg).catch(() => null);
    if (r && r.supported && (await works(cfg))) return cfg;
  }
  throw new Error('Aucun encodeur vidéo disponible sur cet ordinateur.');
}

// The H.264 encoder of the processor shares its bits between eight pictures at a
// time. A key picture takes most of them, the very first one more than all of
// them: those that follow were left with nothing, and smeared. So these eight
// have more than the others, which have a little less: the film weighs the same.
const SHARED = 8, KEY = 1.5;
// (what this picture weighs as the first one of a film)
async function weightOf(cfg, f) {
  let bytes = 0;
  const e = new VideoEncoder({ output: (chunk) => (bytes = chunk.byteLength), error: () => {} });
  try {
    e.configure(cfg);
    e.encode(f, { keyFrame: true });
    await e.flush();
  } catch {}
  if (e.state !== 'closed') e.close();
  return bytes;
}

// The tables an H.264 encoder begins with (avcC), as they stand in a picture:
// those of a second encoder cannot be written at the head of the file.
function tables(d) {
  const out = [];
  let p = 5;
  for (const mask of [31, 255]) {
    for (let n = d[p++] & mask; n > 0; n--) {
      const l = d[p] * 256 + d[p + 1];
      out.push(0, 0, d[p], d[p + 1], ...d.subarray(p + 2, p + 2 + l));
      p += 2 + l;
    }
  }
  return out;
}

// prepare(path)          before the first picture, once the file is chosen
// picture(i, rideTime)   the picture i: its bytes (NV12), or a canvas; null: given
//                        up. Always the next one, but for an encoder that breaks:
//                        the first of those it had not given back is asked again
// ahead                  how many pictures may be on their way: picture() then
//                        answers { bytes: a promise }, as soon as it is asked for
// soften(k)              (if there is one) the pictures from now on with less of
//                        their finest details: 0 none less, to 3
// finish()               after the last one, or when it is given up
// Returns null when no file was chosen or when it was given up.
export async function exportVideo({ fileName, width, height, fps, speed, tStart, tEnd, look = 'best', ahead = 1, prepare, picture, soften, finish, onProgress, signal }) {
  if (typeof VideoEncoder === 'undefined') throw new Error('Encodage vidéo indisponible (WebCodecs).');
  const path = await api.video.choose(fileName);
  if (!path) return null;
  const frames = Math.max(1, Math.floor(((tEnd - tStart) / speed) * fps)), bitrate = bitrateOf(look, width, height, fps, speed, frames / fps);
  // budget: what the file may weigh; gap: pictures from one key picture to the
  // next (they weigh ten times the others: further apart when bits are short)
  const budget = (bitrate * frames) / fps / 8, gap = Math.round(fps * Math.min(10, 2 * Math.max(1, bitrateOf(look, width, height, fps, speed) / bitrate)));
  const need = Math.ceil(budget / 1e6), room = await api.video.room(path);
  if (room.disk !== null && room.disk < need + 200) throw new Error(`il faut environ ${need} Mo pour cette vidéo et il ne reste que ${room.disk} Mo sur ce disque.`);
  let cfg = await pickEncoder(width, height, fps, bitrate);
  const avc = cfg.codec.startsWith('avc');
  // card: the graphics card has an encoder of its own (nothing is changed for it)
  const card = !avc || (await VideoEncoder.isConfigSupported({ ...cfg, hardwareAcceleration: 'prefer-hardware' }).then((r) => r.supported, () => false));
  let sharing = avc;
  const shares = () => sharing && (!card || cfg.hardwareAcceleration === 'prefer-software');
  if (!card) cfg = { ...cfg, codec: cfg.codec.slice(0, -2) + levelOf(width, height, fps, bitrate * 3) };
  // times: what the eight pictures of the last key one have; pace: the bitrate of
  // the moment; due: what the pictures should weigh since they were last weighed
  let begun = false, times = 1, pace = 0, due = 0;
  const share = async (i, f) => {
    const n = (i - from) % gap;
    if (shares() && (n === 0 || n === SHARED)) {
      const left = frames - i + n, keys = Math.ceil(left / gap);
      // (the two after the very first one weigh nearly as much as it does, together)
      if (!n) times = begun ? KEY : Math.max(1, Math.min(3, (0.6 * left) / SHARED, ((1.8 * 8 * fps * (await weightOf(cfg, f))) / cfg.bitrate + SHARED - 2) / SHARED));
      const others = Math.max(0.5, (left - SHARED * (times + (keys - 1) * KEY)) / Math.max(1, left - SHARED * keys));
      pace = Math.round(cfg.bitrate * (n ? 0.98 * others : times));
      if (encoder.state === 'configured') encoder.configure({ ...cfg, bitrate: pace });
      begun = true;
    }
    due += (shares() ? pace : cfg.bitrate) / fps / 8;
  };
  const fileId = await api.video.open(path);
  let writing = 0, chain = Promise.resolve(), bad = null, bytes = 0, done = false, saved = null, known = false;
  const target = new StreamTarget({
    chunked: true,
    chunkSize: 8 * 1024 * 1024,
    onData: (data, position) => {
      const copy = data.slice();
      writing++;
      chain = chain.then(() => api.video.write(fileId, position, copy)).catch((e) => (bad = bad || e)).then(() => writing--);
    },
  });
  // (the table of the pictures at the head of the file: it opens at once anywhere)
  const muxer = new Muxer({ target, video: { codec: avc ? 'avc' : 'vp9', width, height, frameRate: fps }, fastStart: { expectedVideoChunks: frames }, firstTimestampBehavior: 'offset' });
  // encoder: the one at work; from: its first picture; out: how many pictures
  // the file has; broken: what stopped it
  let encoder = null, from = 0, out = 0, broken = null, head = null;
  // An encoder may not keep to what it is asked for (some of those of graphics
  // cards write several times as much): what it really writes is weighed after
  // two seconds of film, then every ten (two when it was too much), and what is left of the budget is
  // shared again between the pictures that are left.
  const weighed = { at: 0, bytes: 0, next: fps * 2, over: 0, soft: 0 };
  const weigh = async (i) => {
    await encoder.flush().catch((e) => (broken = broken || e));
    if (broken || out !== i) return;
    const rate = ((bytes - weighed.bytes) * 8 * fps) / (i - weighed.at), k = (bytes - weighed.bytes) / due;
    const left = Math.min(bitrate * 1.5, (Math.max(budget - bytes, budget * 0.02) * 8 * fps) / (frames - i));
    const want = Math.round(Math.max(150e3, left / Math.min(Math.max(k, 1), 6)));
    Object.assign(weighed, { at: i, bytes, next: i + fps * (k > 1.3 ? 2 : 10), over: k > 1.6 ? weighed.over + 1 : 0 });
    // (none of them goes below some bitrate for a given picture, whatever it is
    // asked for: fewer fine details then, rather than a file without end)
    const soft = rate > left * 1.15 && weighed.over > 2 ? Math.min(3, weighed.soft + 1) : rate < left * 0.4 ? Math.max(0, weighed.soft - 1) : weighed.soft;
    if (soft !== weighed.soft && soften) soften((weighed.soft = soft));
    due = 0;
    let to = { ...cfg, bitrate: want };
    // (the same one goes on: another would begin with a heavy picture again)
    if (shares()) return void (cfg = to);
    if (Math.abs(want / cfg.bitrate - 1) < 0.1) return;
    if (weighed.over > 1 && cfg.hardwareAcceleration !== 'prefer-software') {
      // (it does not listen: the one of the processor does)
      const other = { ...cfg, bitrate: Math.round(left), hardwareAcceleration: 'prefer-software' };
      if (await works(other)) to = other;
    }
    encoder.close();
    cfg = to;
    start();
  };
  const start = () => {
    broken = null;
    begun = false;
    from = out;
    const mine = (encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (encoder !== mine || broken) return;
        bytes += chunk.byteLength;
        const table = meta && meta.decoderConfig && meta.decoderConfig.description;
        if (table && from && avc) head = tables(ArrayBuffer.isView(table) ? new Uint8Array(table.buffer, table.byteOffset, table.byteLength) : new Uint8Array(table));
        // (some encoders do not say which colours these are)
        if (meta && meta.decoderConfig && known) meta = { ...meta, decoderConfig: { ...meta.decoderConfig, colorSpace: COLOURS } };
        if (head && chunk.type === 'key') {
          const d = new Uint8Array(head.length + chunk.byteLength);
          d.set(head);
          chunk.copyTo(d.subarray(head.length));
          muxer.addVideoChunkRaw(d, 'key', chunk.timestamp, chunk.duration || Math.round(1e6 / fps));
        } else muxer.addVideoChunk(chunk, from ? undefined : meta);
        out++;
      },
      error: (e) => encoder === mine && (broken = broken || e),
    }));
    encoder.configure(cfg);
  };
  try {
    await prepare(path);
    start();
    // coming: the pictures from i on that have been asked for
    let t0 = performance.now(), i = 0, failed = 0, given = false, coming = [];
    while (!done && !given) {
      if (broken) {
        // (a graphics card that starts again takes its encoder away: a second
        // one, on the processor, goes on from the last picture of the file)
        console.warn('encoder', broken);
        if (++failed > 2) throw broken;
        if (shares()) sharing = false;
        if (encoder.state !== 'closed') encoder.close();
        cfg = { ...cfg, hardwareAcceleration: 'prefer-software' };
        start();
        i = out;
        coming = [];
      }
      if (i === weighed.next && i < frames) {
        await weigh(i);
        if (broken) continue;
      }
      if (i === frames) {
        await encoder.flush().catch((e) => (broken = broken || e));
        if (bad) throw bad;
        done = !broken;
        continue;
      }
      const off = () => signal && signal.aborted;
      while (!off() && coming.length < ahead && i + coming.length < frames && !coming.includes(null)) {
        const n = i + coming.length;
        coming.push(await picture(n, tStart + (n / fps) * speed));
      }
      let src = off() ? null : coming.shift();
      if (src && src.bytes) {
        src = await src.bytes;
        if (!src && !off()) {
          // (the graphics card lost it: this one again)
          coming = [];
          continue;
        }
      }
      if (bad) throw bad;
      if ((given = !src) || broken) continue;
      known = src instanceof Uint8Array;
      const f = frameOf(src, width, height, i, fps);
      try {
        await share(i, f);
        encoder.encode(f, { keyFrame: (i - from) % gap === 0 });
      } catch (e) {
        broken = broken || e;
      }
      f.close();
      while ((encoder.encodeQueueSize > 3 || writing > 3) && !bad && !broken) await sleep(2);
      // (the first pictures say nothing of the time of the others)
      if (i === 1) t0 = performance.now();
      if (onProgress) onProgress({ frame: i + 1, frames, each: i > 1 ? (performance.now() - t0) / (i - 1) : null, megabytes: weighed.at ? (bytes + ((frames - out) * cfg.bitrate) / fps / 8) / 1e6 : null });
      i++;
    }
    if (done) muxer.finalize();
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close();
    await finish();
    await chain;
    saved = await api.video.close(fileId, !done || !!bad);
  }
  if (bad) throw bad;
  return done ? { path: saved || path, codec: cfg.codec, frames, megabytes: bytes / 1e6 } : null;
}
