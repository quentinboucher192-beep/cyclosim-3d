// MP4 export: renders the replay frame by frame (3D + overlay), encodes with
// WebCodecs (H.264, VP9 fallback) and muxes into an MP4 file streamed to disk.
import { Muxer, StreamTarget } from 'mp4-muxer';
import { api } from '../api.js';

export const RESOLUTIONS = {
  720: [1280, 720],
  1080: [1920, 1080],
  1440: [2560, 1440],
  2160: [3840, 2160],
  vertical: [1080, 1920],
};

const BITRATES = { normal: 0.08, high: 0.14, max: 0.22 }; // bits per pixel per frame

async function pickCodec(width, height, fps, bitrate) {
  const avc = width * height > 1920 * 1088 ? ['avc1.640033', 'avc1.4d0033', 'avc1.640032'] : ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42001f'];
  for (const codec of avc) {
    const cfg = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' }, latencyMode: 'quality' };
    try {
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r.supported) return { cfg, mux: 'avc' };
    } catch { /* next */ }
  }
  for (const codec of ['vp09.00.41.08', 'vp09.00.40.08', 'vp09.00.31.08']) {
    const cfg = { codec, width, height, bitrate, framerate: fps, latencyMode: 'quality' };
    try {
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r.supported) return { cfg, mux: 'vp9' };
    } catch { /* next */ }
  }
  throw new Error('Aucun encodeur vidéo disponible sur cet ordinateur.');
}

// renderFrame(ctx, w, h, rideTime, frameDt) must draw the full frame.
export async function exportVideo({ fileName, width, height, fps, speed, tStart, tEnd, quality = 'high', renderFrame, prepare, finish, onProgress, signal }) {
  if (typeof VideoEncoder === 'undefined') throw new Error('Encodage vidéo indisponible (WebCodecs).');
  const path = await api.video.choose(fileName);
  if (!path) return null;
  const bitrate = Math.round(width * height * fps * (BITRATES[quality] || BITRATES.high));
  const { cfg, mux } = await pickCodec(width, height, fps, bitrate);

  const fileId = await api.video.open(path);
  let writeChain = Promise.resolve();
  let writeError = null;
  const target = new StreamTarget({
    chunked: true,
    chunkSize: 8 * 1024 * 1024,
    onData: (data, position) => {
      const copy = data.slice();
      writeChain = writeChain.then(() => api.video.write(fileId, position, copy)).catch((e) => (writeError = e));
    },
  });
  const muxer = new Muxer({ target, video: { codec: mux, width, height, frameRate: fps }, fastStart: false, firstTimestampBehavior: 'offset' });
  let encError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (encError = e),
  });
  encoder.configure(cfg);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const frames = Math.max(1, Math.floor(((tEnd - tStart) / speed) * fps));
  const frameDt = 1 / fps;
  const t0 = performance.now();
  prepare && prepare(width, height);
  let aborted = false;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal && signal.aborted) {
        aborted = true;
        break;
      }
      if (encError) throw encError;
      if (writeError) throw writeError;
      const rideT = tStart + (i / fps) * speed;
      await renderFrame(ctx, width, height, rideT, frameDt, i === 0);
      const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(vf, { keyFrame: i % (fps * 2) === 0 });
      vf.close();
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
      if (i % 5 === 0) {
        const el = (performance.now() - t0) / 1000;
        onProgress && onProgress({ frame: i + 1, frames, elapsed: el, eta: (el / (i + 1)) * (frames - i - 1), preview: canvas });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    if (!aborted) {
      await encoder.flush();
      muxer.finalize();
    }
  } catch (e) {
    aborted = true;
    throw e;
  } finally {
    try { encoder.close(); } catch { /* closed */ }
    finish && finish();
    await writeChain;
    await api.video.close(fileId, aborted);
  }
  if (writeError) throw writeError;
  return aborted ? null : { path, codec: cfg.codec, frames };
}
