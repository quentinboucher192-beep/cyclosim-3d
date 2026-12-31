// A list of numbers that grows, for the shapes that are made point by point. (A
// plain list is copied each time it is too small, again at the end, and all of
// that is left to be cleared away in the middle of a picture.)
export class Numbers {
  constructor(Type, n = 1536) {
    this.a = new Type(n);
    this.n = 0;
  }

  // Room for k more: where they go in `a` (to be read again after this).
  room(k) {
    const at = this.n;
    this.n += k;
    if (this.n > this.a.length) {
      const b = new this.a.constructor(Math.max(this.a.length * 2, this.n));
      b.set(this.a);
      this.a = b;
    }
    return at;
  }

  // Those that are there; with those of another list after them.
  all(more = null) {
    if (!more || !more.n) return this.a.slice(0, this.n);
    const out = new this.a.constructor(this.n + more.n);
    out.set(this.a.subarray(0, this.n));
    out.set(more.a.subarray(0, more.n), this.n);
    return out;
  }
}
