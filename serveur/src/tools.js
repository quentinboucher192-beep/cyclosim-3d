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
// What others will read: no address, no link, no insult, nobody else's place
const TAKEN = /\b(admin\w*|mod[eé]rat\w*|cyclosim\w*|support|officiel\w*)\b/i;
const RUDE = /\b(connards?|connasses?|salopes?|salauds?|encul\w*|putes?|n[eè]gres?|bougnoul\w*|youpins?|p[eé]d[eé]s?|tarlouzes?|nazis?|hitler|fuck\w*|nigg\w*|faggots?|bitch\w*|cunts?)\b/i;
export function seen(v, least, most, what, title = false) {
  const s = text(v, least, most, what);
  if (/https?:|www\.|@\S+\.|\b[\w-]+\.(com|fr|net|org|io|gg|ru|xyz|info|shop|link)\b/i.test(s)) no(400, `${what} : pas d’adresse ni de lien.`);
  if (RUDE.test(s) || (title && TAKEN.test(s))) no(400, `${what} : choisissez autre chose.`);
  return s;
}
export const number = (v, lo, hi, what) => (typeof v === 'number' && v >= lo && v <= hi ? v : no(400, `${what} : valeur refusée.`));
// A line the server writes to somebody, shown in « Clans » until it is read
export const noteTo = (member, said, now) => ['INSERT INTO notes (id, member, words, created) SELECT ?, id, ?, ? FROM members WHERE id = ?', random(8), said.slice(0, 600), now, member];
export const shirtOf = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);
