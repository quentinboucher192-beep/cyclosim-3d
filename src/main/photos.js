// The pictures taken during the rides: <Images>/CycloSim 3D/<ride>/photo-01.jpg.
// They belong to the rider: the application never deletes one.
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const second = require('./second');

const root = () => path.join(app.getPath('pictures'), `CycloSim 3D${second.name}`);
function folder(name) {
  const n = String(name || '');
  if (!n || n.length > 120 || /[\\/:*?"<>|\x00-\x1f]|^\.|[. ]$/.test(n)) throw new Error('Dossier de photos invalide');
  return path.join(root(), n);
}
// -> the name of the folder
function save(title, list) {
  const clean = String(title || 'Sortie').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').slice(0, 80).replace(/^[. ]+|[. ]+$/g, '') || 'Sortie';
  let name = clean;
  for (let i = 2; fs.existsSync(folder(name)); i++) name = `${clean} (${i})`;
  fs.mkdirSync(folder(name), { recursive: true });
  list.slice(0, 50).forEach((b, i) => {
    const jpg = Buffer.from(b);
    if (jpg.length > 200 && jpg.readUInt16BE(0) === 0xffd8) fs.writeFileSync(path.join(folder(name), `photo-${String(i + 1).padStart(2, '0')}.jpg`), jpg);
  });
  return name;
}
// One more, taken afterwards in the replay. dir: the folder of the ride, if it has one
function add(dir, title, b) {
  const jpg = Buffer.from(b);
  if (!(jpg.length > 200 && jpg.readUInt16BE(0) === 0xffd8)) throw new Error('Photo illisible');
  if (!dir || !fs.existsSync(folder(dir))) return save(title, [jpg]);
  const had = names(dir);
  if (had.length >= 50) throw new Error('Cette sortie a déjà 50 photos : supprimez-en dans le dossier pour en ajouter.');
  let n = had.length + 1, file;
  do file = path.join(folder(dir), `photo-${String(n++).padStart(2, '0')}.jpg`);
  while (fs.existsSync(file));
  fs.writeFileSync(file, jpg);
  return dir;
}
const names = (dir) => {
  try {
    return fs.readdirSync(folder(dir)).filter((n) => /\.jpe?g$/i.test(n)).sort().slice(0, 50);
  } catch {
    return []; // (moved or deleted by the rider)
  }
};
const read = (dir) => names(dir).map((n) => new Uint8Array(fs.readFileSync(path.join(folder(dir), n))));
const open = (dir) => shell.openPath(folder(dir));
// A story: <Images>/CycloSim 3D/Stories/<ride>.jpg -> its path; a view of a route: « Photos HD »
const view = (title, b) => story(title, b, 'Photos HD');
function story(title, b, dir = 'Stories') {
  const jpg = Buffer.from(b);
  if (!(jpg.length > 200 && jpg.readUInt16BE(0) === 0xffd8)) throw new Error('Photo illisible');
  const clean = String(title || 'Sortie').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').slice(0, 80).replace(/^[. ]+|[. ]+$/g, '') || 'Sortie';
  fs.mkdirSync(folder(dir), { recursive: true });
  let file = path.join(folder(dir), `${clean}.jpg`);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(folder(dir), `${clean} (${i}).jpg`);
  fs.writeFileSync(file, jpg);
  return file;
}
module.exports = { story, view, save, add, read, open };
