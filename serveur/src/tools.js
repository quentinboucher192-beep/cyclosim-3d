// What every part of the server uses: refusals said in French, codes, checks.
export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const no = (status, message) => {
  throw new Refusal(status, message);
};

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const print = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
export const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)).buffer);
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // (32 of them, none that looks like another)
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b, i) => (i && i % 4 === 0 ? '-' : '') + LETTERS[b % 32]).join('');
export const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function text(v, least, most, what) {
  const s = String(v == null ? '' : v).normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < least || s.length > most) no(400, `${what} : de ${least} à ${most} caractères.`);
  return s;
}
export const number = (v, lo, hi, what) => (typeof v === 'number' && v >= lo && v <= hi ? v : no(400, `${what} : valeur refusée.`));
export const shirtOf = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);
