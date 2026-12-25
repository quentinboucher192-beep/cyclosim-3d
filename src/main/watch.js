// A Garmin watch or bike computer plugged in with its cable, when Windows shows
// it as a disk: its folder for new files is on it. (Many recent watches are not
// disks: Windows only shows them in the Explorer, and the file is dropped there.)
const fs = require('fs'), path = require('path');

const roots = () => {
  if (process.env.CYCLOSIM_WATCH_ROOTS) return process.env.CYCLOSIM_WATCH_ROOTS.split('|');
  return process.platform === 'win32' ? [...'DEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => l + ':\\') : [];
};

async function find() {
  const seen = await Promise.all(roots().map(async (root) => {
    try {
      const garmin = path.join(root, 'GARMIN'), drop = path.join(garmin, 'NewFiles');
      if (!(await fs.promises.stat(drop)).isDirectory()) return null;
      const xml = await fs.promises.readFile(path.join(garmin, 'GarminDevice.xml'), 'utf8').catch(() => '');
      const name = (xml.match(/<Description>([^<]{1,60})<\/Description>/) || [])[1];
      return { root, name: name ? name.trim() : 'Appareil Garmin' };
    } catch {
      return null; // no such disk, or not a watch
    }
  }));
  return seen.filter(Boolean);
}

// The file on the watch: whole, or not there.
async function put(root, name, bytes) {
  if (!(await find()).some((w) => w.root === root)) throw new Error('La montre n’est plus branchée.');
  const file = path.basename(String(name)).replace(/[^\w.-]+/g, '-').slice(0, 60);
  if (!/^[\w-][\w.-]*\.fit$/i.test(file)) throw new Error('Nom de fichier refusé.');
  if (!bytes || bytes.length > 5e6) throw new Error('Fichier trop volumineux pour la montre.');
  const to = path.join(root, 'GARMIN', 'NewFiles', file);
  try {
    await fs.promises.writeFile(to, Buffer.from(bytes), { flush: true });
  } catch (e) {
    await fs.promises.rm(to, { force: true }).catch(() => {});
    throw new Error(e.code === 'ENOSPC' ? 'La montre est pleine.' : 'La copie sur la montre a échoué. Débranchez-la, rebranchez-la, puis réessayez.');
  }
  return true;
}

module.exports = { find, put };
