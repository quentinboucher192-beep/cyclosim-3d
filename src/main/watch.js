// A Garmin watch or bike computer plugged in with its cable: its folder for new
// files is on it. Some are disks. The others (« Ce PC › Forerunner › Internal
// Storage ») are only known to the Explorer: it is the one that copies the file.
const fs = require('fs'), path = require('path'), os = require('os'), { execFile } = require('child_process');

const roots = () => {
  if (process.env.CYCLOSIM_WATCH_ROOTS) return process.env.CYCLOSIM_WATCH_ROOTS.split('|');
  return process.platform === 'win32' ? [...'DEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => l + ':\\') : [];
};

// ---- the watches of the Explorer. What to look for comes in the environment:
// nothing is written into the command.
const SHELL = `$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$s=New-Object -ComObject Shell.Application
$top=$(if ($env:CW_SPACE) { $s.NameSpace($env:CW_SPACE) } else { $s.NameSpace(17) })
function inside($f,$name) { foreach ($x in $f.Items()) { if ($x.IsFolder -and $x.Name -eq $name) { return $x.GetFolder } } }
foreach ($d in $top.Items()) {
if (-not $d.IsFolder -or ($d.IsFileSystem -and -not $env:CW_SPACE)) { continue }
if ($env:CW_NAME -and $d.Name -ne $env:CW_NAME) { continue }
try { $stores=@($d.GetFolder.Items()) } catch { continue }
foreach ($m in $stores) {
if (-not $m.IsFolder) { continue }
$g=inside $m.GetFolder 'GARMIN'
if (-not $g) { continue }
$n=inside $g 'NewFiles'
if (-not $n) { continue }
if (-not $env:CW_FILE) { 'montre|'+$d.Name; break }
$leaf=[IO.Path]::GetFileName($env:CW_FILE); $bare=[IO.Path]::GetFileNameWithoutExtension($env:CW_FILE)
$n.CopyHere($env:CW_FILE,1556)
for ($i=0; $i -lt 80; $i++) { Start-Sleep -Milliseconds 500
foreach ($x in (inside $g 'NewFiles').Items()) { if ($x.Name -eq $leaf -or $x.Name -eq $bare) { Start-Sleep -Milliseconds 1500; 'copie|ok'; exit } } }
'copie|non'; exit } }`;
const explorer = (env) => new Promise((res, rej) => {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command', SHELL], { windowsHide: true, timeout: 70000, env: { ...process.env, CW_NAME: '', CW_FILE: '', ...env } }, (e, out, err) => (e ? rej(new Error(String(err || e.message).trim().split(/\r?\n/)[0].slice(0, 200))) : res(String(out).split(/\r?\n/).map((l) => l.trim()).filter(Boolean))));
});
const FAR = 'explorateur:', byExplorer = process.platform === 'win32' && !process.env.CYCLOSIM_WATCH_ROOTS;
let asking = null; // (one question at a time)
const devices = () => (asking ||= explorer({}).then((l) => [...new Set(l.filter((x) => x.startsWith('montre|')).map((x) => x.slice(7)))].map((name) => ({ root: FAR + name, name })), (e) => (console.warn('montre', e.message), [])).finally(() => (asking = null)));

async function find() {
  const disks = await onDisks();
  return disks.length || !byExplorer ? disks : devices();
}

async function onDisks() {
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
  const file = path.basename(String(name)).replace(/[^\w.-]+/g, '-').slice(0, 60);
  if (!/^[\w-][\w.-]*\.fit$/i.test(file)) throw new Error('Nom de fichier refusé.');
  if (!bytes || bytes.length > 5e6) throw new Error('Fichier trop volumineux pour la montre.');
  if (root.startsWith(FAR)) return putFar(root.slice(FAR.length), file, bytes);
  if (!(await onDisks()).some((w) => w.root === root)) throw new Error('La montre n’est plus branchée.');
  const to = path.join(root, 'GARMIN', 'NewFiles', file);
  try {
    await fs.promises.writeFile(to, Buffer.from(bytes), { flush: true });
  } catch (e) {
    await fs.promises.rm(to, { force: true }).catch(() => {});
    throw new Error(e.code === 'ENOSPC' ? 'La montre est pleine.' : 'La copie sur la montre a échoué. Débranchez-la, rebranchez-la, puis réessayez.');
  }
  return true;
}

async function putFar(name, file, bytes) {
  if (!byExplorer) throw new Error('La montre n’est plus branchée.');
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cyclosim-montre-'));
  // (a name of its own each time: nothing to replace on the watch, no question asked)
  const from = path.join(dir, file.replace(/\.fit$/i, `-${Date.now().toString(36).slice(-5)}.fit`));
  try {
    await fs.promises.writeFile(from, Buffer.from(bytes));
    const said = await explorer({ CW_NAME: name, CW_FILE: from });
    if (said.includes('copie|ok')) return true;
    throw new Error(said.includes('copie|non') ? 'La montre n’a pas pris le fichier. Débranchez-la, rebranchez-la, puis réessayez.' : 'La montre n’est plus branchée.');
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { find, put };
