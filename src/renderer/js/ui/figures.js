// The figures of a screen, written many times a second: each one is looked for
// once, and touched only when what it shows is no longer the same (writing the
// same text again makes the browser lay out and paint its line again).
//   const $ = figures(root);
//   $('#hSpeed').textContent = '31,2';  $('#hProg').style.width = '12.4%';
// What is written through it must not be written by anything else.
class Style {
  constructor(el) {
    this._s = el.style;
    this._w = this._c = null;
  }
  set width(v) {
    if (v !== this._w) this._s.width = this._w = v;
  }
  set color(v) {
    if (v !== this._c) this._s.color = this._c = v;
  }
}

class Figure {
  constructor(el) {
    this.el = el;
    this.style = new Style(el);
    this._v = null;
  }
  get dataset() {
    return this.el.dataset;
  }
  set title(v) {
    this.el.title = v;
  }
  set hidden(v) {
    if (this.el.hidden !== v) this.el.hidden = v;
  }
  set textContent(v) {
    const t = String(v ?? '');
    if (t === this._v) return;
    this.el.textContent = this._v = t;
  }
  set innerHTML(v) {
    if (v === this._v) return;
    this.el.innerHTML = this._v = v;
  }
}

export function figures(root) {
  const all = new Map();
  return (id) => {
    let f = all.get(id);
    if (!f) all.set(id, (f = new Figure(root.querySelector(id))));
    return f;
  };
}
