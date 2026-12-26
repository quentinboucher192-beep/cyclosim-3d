// GPX / TCX files dropped on the window, alone or inside directories.
import { compareNames } from '../route/folders.js';

const TRACK = /^[^.].*\.(gpx|tcx)$/i; // (macOS leaves "._name.gpx" files that are not tracks)
export const MAX_FILES = 5000; // a whole disk dropped by mistake
const MAX_LEVELS = 40;

export const hasFiles = (dt) => !!dt && Array.from(dt.types || []).includes('Files');

// Everything a directory holds: it is given 100 entries at a time.
async function listDir(dir) {
  const reader = dir.createReader(), out = [];
  for (;;) {
    const part = await new Promise((done, fail) => reader.readEntries(done, fail));
    if (!part.length) return out;
    out.push(...part);
  }
}

/**
 * To be called during the drop event itself: what is dropped is out of reach
 * afterwards. The files are read later, one at a time.
 * @returns {Promise<Array<{name:string, dirs:string[], read:() => Promise<string>}>>}
 *   dirs: the directories that lead to the file
 */
export function readDrop(dt) {
  const entries = [], files = [];
  for (const it of Array.from(dt.items || [])) {
    if (it.kind !== 'file') continue;
    const en = it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
    if (en) entries.push(en);
    else {
      const f = it.getAsFile();
      if (f) files.push(f);
    }
  }
  if (!entries.length && !files.length) files.push(...dt.files);
  return collect(entries, files);
}

async function collect(entries, files) {
  const out = [];
  for (const f of files) if (TRACK.test(f.name)) out.push({ name: f.name, dirs: [], read: () => f.text() });
  const visit = async (en, dirs) => {
    if (out.length >= MAX_FILES) return;
    if (en.isFile) {
      if (TRACK.test(en.name)) out.push({ name: en.name, dirs, read: () => new Promise((done, fail) => en.file((f) => f.text().then(done, fail), fail)) });
    } else if (en.isDirectory && dirs.length < MAX_LEVELS) {
      let inside = [];
      try {
        inside = await listDir(en);
      } catch (e) {
        console.warn('directory not read', en.fullPath, e);
      }
      for (const x of inside) await visit(x, [...dirs, en.name]);
    }
  };
  for (const en of entries) await visit(en, []);
  return out;
}

// The library shows the last one added first: imported from the last name to
// the first, the files then show in the order of their names.
export function importOrder(files) {
  const key = (f) => [...(f.dirs || []), f.name].join('/');
  return files.slice().sort((a, b) => compareNames(key(b), key(a)));
}
