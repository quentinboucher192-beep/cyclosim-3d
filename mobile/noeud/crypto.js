import { Buffer } from 'buffer';
import { sha1 } from '@noble/hashes/legacy';
import { sha256 } from '@noble/hashes/sha2';
const KINDS = { sha1, sha256 };
export const createHash = (kind) => {
  const h = KINDS[kind].create(), o = {
    update: (d) => (h.update(typeof d === 'string' ? Buffer.from(d) : d), o),
    digest: (enc) => {
      const b = Buffer.from(h.digest());
      return enc ? b.toString(enc) : b;
    },
  };
  return o;
};
export const randomBytes = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
export const timingSafeEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export default { createHash, randomBytes, timingSafeEqual };
