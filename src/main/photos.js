// The pictures taken during the rides: <Images>/CycloSim 3D/<ride>/photo-01.jpg.
// They belong to the rider: the application never deletes one.
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const root = () => path.join(app.getPath('pictures'), 'CycloSim 3D');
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
const names = (dir) => {
  try {
    return fs.readdirSync(folder(dir)).filter((n) => /\.jpe?g$/i.test(n)).sort().slice(0, 50);
  } catch {
    return []; // (moved or deleted by the rider)
  }
};
const read = (dir) => names(dir).map((n) => new Uint8Array(fs.readFileSync(path.join(folder(dir), n))));
const open = (dir) => shell.openPath(folder(dir));
module.exports = { save, read, open };
