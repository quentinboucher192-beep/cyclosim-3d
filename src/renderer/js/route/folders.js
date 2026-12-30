// Folders of the route library. The tree is a flat list { id, name, parent }
// and the folder of a route is kept in its summary (meta.folder). No screen and
// no disk here, and a change never alters a tree: it returns another one.

export const MAX_DEPTH = 10;
export const NAME_MAX = 60;
export const TOP_NAME = 'Parcours'; // the level above every folder (id: null)

// "Étape 2" before "Étape 10"
const order = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
const byName = (a, b) => order.compare(a.name, b.name) || a.name.localeCompare(b.name, 'fr');
// the same name for a reader: case, accents and the kind of apostrophe ignored
const letters = new Intl.Collator('fr', { sensitivity: 'base' });
const plain = (t) => String(t).replace(/[’‘ʼ`´]/g, "'");
export const sameName = (a, b) => letters.compare(plain(a), plain(b)) === 0;
// (for a search: what one types is found whatever the accents and apostrophes)
export const fold = (t) => plain(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const compareNames = (a, b) => order.compare(a, b);

// One line, no invisible or direction characters (they would garble the screen).
export function cleanName(name) {
  const t = String(name ?? '')
    .replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .trim();
  return [...t].slice(0, NAME_MAX).join('').trim();
}

// A list read from the disk, made usable whatever it holds: entries without an
// id dropped, a parent that is gone or a loop cut (that folder goes to the top).
function repair(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.folders) ? raw.folders : [];
  const byId = new Map();
  for (const f of list) {
    if (!f || typeof f !== 'object' || typeof f.id !== 'string' || !f.id || byId.has(f.id)) continue;
    byId.set(f.id, { ...f, name: cleanName(f.name) || 'Sans nom', parent: typeof f.parent === 'string' && f.parent ? f.parent : null });
  }
  for (const f of byId.values()) if (f.parent !== null && !byId.has(f.parent)) f.parent = null;
  for (const f of byId.values()) {
    const seen = new Set([f.id]);
    for (let g = f; g.parent !== null; g = byId.get(g.parent)) {
      if (seen.has(g.parent)) {
        g.parent = null;
        break;
      }
      seen.add(g.parent);
    }
  }
  return [...byId.values()];
}

// "Cols", then "Cols (2)", "Cols (3)"…: the first one that suits
function numbered(name, suits) {
  for (let n = 1; ; n++) {
    const end = n > 1 ? ` (${n})` : '';
    const t = end ? [...name].slice(0, NAME_MAX - end.length).join('').trim() + end : name;
    if (suits(t)) return t;
  }
}
const freeName = (name, taken) => numbered(name, (t) => !taken.some((x) => sameName(x, t)));

export class FolderTree {
  constructor(raw = null) {
    this.folders = repair(raw);
    this.byId = new Map(this.folders.map((f) => [f.id, f]));
    this.kids = new Map();
    for (const f of this.folders.slice().sort(byName)) {
      if (!this.kids.has(f.parent)) this.kids.set(f.parent, []);
      this.kids.get(f.parent).push(f);
    }
  }

  // what is written to the disk
  get data() {
    return { v: 1, folders: this.folders };
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  has(id) {
    return this.byId.has(id);
  }

  label(id) {
    return this.has(id) ? this.get(id).name : TOP_NAME;
  }

  // subfolders of a folder (null: the top level), by name
  children(id = null) {
    return this.kids.get(id) || [];
  }

  // from the top folder down to this one
  path(id) {
    const out = [];
    for (let f = this.get(id); f; f = this.get(f.parent)) out.unshift(f);
    return out;
  }

  // "Alpes › Chamonix"
  pathText(id) {
    return this.path(id).map((f) => f.name).join(' › ') || TOP_NAME;
  }

  // 0 above the folders, 1 for a top folder…
  depth(id) {
    return this.path(id).length;
  }

  // levels taken by a folder and what is below it
  height(id) {
    return 1 + Math.max(0, ...this.children(id).map((k) => this.height(k.id)));
  }

  // ids of a folder and of everything below it
  inside(id) {
    const out = new Set([id]);
    for (const x of out) for (const k of this.children(x)) out.add(k.id);
    return out;
  }

  // folders below this one whose name contains a text
  find(id, text) {
    const q = fold(text);
    if (!q) return [];
    return [...this.inside(id)].filter((x) => x !== id && fold(this.get(x).name).includes(q)).map((x) => this.get(x)).sort(byName);
  }

  // ---- why a change is refused ('' or null: it is not) ----
  nameProblem(name, parent, self = null) {
    const n = cleanName(name);
    if (!n) return 'Donnez un nom au dossier.';
    const twin = this.children(parent).find((f) => f.id !== self && sameName(f.name, n));
    return twin ? `Un dossier « ${twin.name} » existe déjà dans « ${this.label(parent)} ».` : '';
  }

  addProblem(parent) {
    return this.depth(parent) >= MAX_DEPTH ? `${MAX_DEPTH} niveaux de dossiers au maximum.` : '';
  }

  // kind: gone, self (into itself or below), same (already there), deep, name
  moveProblem(id, to) {
    const f = this.get(id);
    if (!f || (to !== null && !this.has(to))) return { kind: 'gone', text: 'Ce dossier n’existe plus.' };
    if (id === to) return { kind: 'self', text: 'Un dossier ne se range pas dans lui-même.' };
    if (this.inside(id).has(to)) return { kind: 'self', text: 'Un dossier ne se range pas dans un de ses sous-dossiers.' };
    if (f.parent === to) return { kind: 'same', text: `« ${f.name} » est déjà dans « ${this.label(to)} ».` };
    if (this.depth(to) + this.height(id) > MAX_DEPTH) return { kind: 'deep', text: `Trop profond : ${MAX_DEPTH} niveaux de dossiers au maximum.` };
    const twin = this.children(to).find((k) => sameName(k.name, f.name));
    if (twin) return { kind: 'name', text: `Un dossier « ${twin.name} » existe déjà dans « ${this.label(to)} » : renommez l’un des deux.` };
    return null;
  }

  // ---- changes: each one returns the new tree ----
  add({ id, name, parent = null }) {
    const why = this.addProblem(parent) || this.nameProblem(name, parent);
    if (why) throw new Error(why);
    return new FolderTree([...this.folders, { id, name: cleanName(name), parent, createdAt: new Date().toISOString() }]);
  }

  rename(id, name) {
    const why = this.nameProblem(name, this.get(id).parent, id);
    if (why) throw new Error(why);
    return this.edit(id, { name: cleanName(name) });
  }

  move(id, to) {
    const why = this.moveProblem(id, to);
    if (why) throw new Error(why.text);
    return this.edit(id, { parent: to });
  }

  edit(id, patch) {
    return new FolderTree(this.folders.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  // The folder goes and its subfolders move up one level; one whose name is
  // already taken up there gets a number (renamed: [{ from, to }]).
  remove(id) {
    const up = this.get(id).parent;
    const above = this.children(up).filter((k) => k.id !== id).map((k) => k.name);
    const clash = this.children(id).filter((k) => above.some((t) => sameName(t, k.name)));
    // (the names that stay as they are come first, the numbers go around them)
    const taken = [...above, ...this.children(id).filter((k) => !clash.includes(k)).map((k) => k.name)];
    const names = new Map(), renamed = [];
    for (const k of clash) {
      const name = freeName(k.name, taken);
      taken.push(name);
      names.set(k.id, name);
      renamed.push({ from: k.name, to: name });
    }
    const left = this.folders.filter((f) => f.id !== id).map((f) => (f.parent === id ? { ...f, parent: up, name: names.get(f.id) || f.name } : f));
    return { tree: new FolderTree(left), renamed };
  }

  // The folder at the end of a list of directory names, the missing ones made.
  // Below the last level allowed, everything stays in that level.
  // stands: folder -> directory it stands for, kept during one import: two
  // directories whose names are the same here (cut to 60 characters, accents
  // ignored) keep a folder each.
  ensure(parent, names, newId, stands = new Map()) {
    let tree = this, at = parent, made = 0, dir = '';
    for (const raw of names) {
      dir += `/${raw}`;
      const kids = tree.children(at);
      const called = (t) => kids.find((k) => sameName(k.name, t));
      const name = numbered(cleanName(raw) || 'Sans nom', (t) => !called(t) || (stands.get(called(t).id) ?? dir) === dir);
      if (called(name)) at = called(name).id;
      else if (tree.addProblem(at)) break;
      else {
        const id = newId();
        tree = tree.add({ id, name, parent: at });
        at = id;
        made++;
      }
      stands.set(at, dir);
    }
    return { tree, id: at, made };
  }
}

// ---- routes ---------------------------------------------------------------

// The folder a route shows in: the top when it has none or when it is gone, so
// that no route is ever out of reach.
export const folderOf = (tree, meta) => (tree.has(meta.folder) ? meta.folder : null);

// Routes of a level, or of a level and everything below it.
export function routesIn(tree, metas, id, deep = false) {
  if (!deep) return metas.filter((m) => folderOf(tree, m) === id);
  const all = tree.inside(id);
  return metas.filter((m) => all.has(folderOf(tree, m)));
}

// For each folder and for the top: routes right in it (own), then routes and
// metres with everything below it.
export function contents(tree, metas) {
  const out = new Map([null, ...tree.byId.keys()].map((id) => [id, { own: 0, total: 0, distance: 0 }]));
  for (const m of metas) {
    let id = folderOf(tree, m);
    out.get(id).own++;
    for (;;) {
      const c = out.get(id);
      c.total++;
      c.distance += m.distance || 0;
      if (id === null) break;
      id = tree.get(id).parent;
    }
  }
  return out;
}

// For each folder, the n routes that climb the most, with everything below it.
export function highest(tree, metas, n = 3) {
  const out = new Map([...tree.byId.keys()].map((id) => [id, []]));
  for (const m of metas.slice().sort((a, b) => (b.ascent || 0) - (a.ascent || 0))) {
    for (const f of tree.path(folderOf(tree, m))) if (out.get(f.id).length < n) out.get(f.id).push(m);
  }
  return out;
}
