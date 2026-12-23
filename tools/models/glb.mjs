// Reading and writing a GLB, and its accessors
import fs from 'node:fs';
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
export function readGlb(f) {
  const b = fs.readFileSync(f), n = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + n).toString()), bin = b.subarray(20 + n + 8, 20 + n + 8 + b.readUInt32LE(20 + n));
  return { json, bin: Buffer.from(bin) };
}
// values as floats (normalized ones between -1 and 1), or raw
export function accessor({ json, bin }, i, raw = false) {
  const a = json.accessors[i], v = json.bufferViews[a.bufferView], k = N[a.type], A = T[a.componentType], size = A.BYTES_PER_ELEMENT, stride = v.byteStride || k * size, at = (v.byteOffset || 0) + (a.byteOffset || 0);
  const out = raw ? new A(a.count * k) : new Float32Array(a.count * k), view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType], q = !raw && a.normalized ? 1 / NORM[a.componentType] : 1;
  for (let j = 0; j < a.count; j++) for (let c = 0; c < k; c++) out[j * k + c] = view[get](at + j * stride + c * size, true) * q;
  return { data: out, n: a.count, k };
}
// adds a list of indices; gives the number of its accessor
export function addIndex(g, list, max) {
  const A = max > 65535 ? Uint32Array : Uint16Array, d = Buffer.from(new A(list).buffer);
  const pad = (4 - (g.bin.length % 4)) % 4;
  const at = g.bin.length + pad;
  g.bin = Buffer.concat([g.bin, Buffer.alloc(pad), d]);
  g.json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: d.length, target: 34963 });
  g.json.accessors.push({ bufferView: g.json.bufferViews.length - 1, componentType: A === Uint32Array ? 5125 : 5123, count: list.length, type: 'SCALAR' });
  return g.json.accessors.length - 1;
}
export function writeGlb(f, { json, bin }) {
  bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  json.buffers[0].byteLength = bin.length;
  let j = Buffer.from(JSON.stringify(json));
  j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  const h = Buffer.alloc(12), c0 = Buffer.alloc(8), c1 = Buffer.alloc(8);
  h.write('glTF', 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
  c0.writeUInt32LE(j.length, 0); c0.write('JSON', 4);
  c1.writeUInt32LE(bin.length, 0); c1.write('BIN\0', 4);
  fs.writeFileSync(f, Buffer.concat([h, c0, j, c1, bin]));
}
