import { Buffer } from 'buffer';
import { deflateSync, gzipSync, gunzipSync, inflateSync } from 'fflate';
const told = (f) => (b, o, done = o) => {
  let r;
  try {
    r = Buffer.from(f(typeof b === 'string' ? Buffer.from(b, 'utf8') : b)); // (as node: a text is packed in UTF-8)
  } catch (e) {
    return void setTimeout(done, 0, Object.assign(e, { code: 'Z_DATA_ERROR' }));
  }
  setTimeout(done, 0, null, r);
};
export const deflateRaw = told((b) => deflateSync(b)), inflateRaw = told((b) => inflateSync(b)), gzip = told((b) => gzipSync(b)), gunzip = told((b) => gunzipSync(b));
export const gunzipSync_ = gunzipSync;
// (the build has opened these files already: a phone does not know this packing)
export const brotliDecompressSync = (b) => b, brotliDecompress = (b, done) => done(null, b);
export const constants = {};
const T = new Int32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
export const crc32 = (b, c = 0) => {
  c = ~c;
  for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
export default { deflateRaw, inflateRaw, gzip, gunzip, gunzipSync: (b) => Buffer.from(gunzipSync(b)), brotliDecompressSync, brotliDecompress, crc32, constants };
