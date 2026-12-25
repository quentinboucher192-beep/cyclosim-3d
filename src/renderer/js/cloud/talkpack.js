// The packets of the voice, and when each is played. Pure computations.
//   to the room:   [flags, number (2 bytes), Opus...]      flags: 1 = the end of what was said
//   from the room: [who, flags, number (2 bytes), Opus...]
export const LONG = 0.06; // s in a packet

export function packVoice(n, opus, end = false) {
  const b = new Uint8Array(3 + (opus ? opus.length : 0));
  b[0] = end ? 1 : 0;
  b[1] = (n >> 8) & 255;
  b[2] = n & 255;
  if (opus) b.set(opus, 3);
  return b;
}
export function readVoice(b) {
  return b.length < 4 ? null : { k: b[0], end: !!(b[1] & 1), n: (b[2] << 8) | b[3], opus: b.subarray(4) };
}

// When the packets of one person are played: a little later than they come, so that one
// that is slow is still in time. The wait grows when it was not enough, and shrinks again.
const LEAST = 0.1, MOST = 0.5, FULL = 1; // s
export class Pace {
  constructor() {
    this.wait = LEAST;
    this.at = 0; // when the next one is played (s, clock of the sound)
    this.last = null;
    this.good = 0;
  }
  // -> when to play packet n, or null: not at all
  next(n, now, long = LONG) {
    const lost = this.last === null ? 0 : (n - this.last - 1) & 0xffff, fresh = this.last === null;
    this.last = n;
    if (lost > 0x8000) return null; // (already played)
    if (!fresh && lost && lost < 5) this.at += lost * LONG;
    if (this.at < now + 0.005) {
      // too late, unless it is the first word: more in advance from now on
      if (!fresh) {
        this.wait = Math.min(MOST, this.wait + 0.06);
        this.good = 0;
      }
      this.at = now + this.wait;
    } else if (this.at - now > FULL) return null; // (a heap that came at once: the voice does not fall behind)
    else if (++this.good > 300) {
      this.good = 0;
      this.wait = Math.max(LEAST, this.wait - 0.03);
    }
    const at = this.at;
    this.at += long;
    return at;
  }
  // what was said is over: the next words start afresh
  end() {
    this.last = null;
  }
}
