// Voice commands: the French model (downloaded once, when the rider asks for it) and
// the process that listens (voice-engine.js).
const { app, net, shell, utilityProcess } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MODEL = {
  url: process.env.CYCLOSIM_VOICE_URL || 'https://raw.githubusercontent.com/quentinboucher192-beep/cyclosim-3d/main/modeles/vosk-model-small-fr-0.22.zip',
  bytes: 42233323,
  sha256: 'cabf6180e177eb9b3a9a9d43a437bd5e549f3a7d09525e5d69a3fed787be12ad',
};
const home = () => path.join(app.getPath('userData'), 'voix');
const lib = () => process.env.CYCLOSIM_VOICE_LIB || (app.isPackaged ? path.join(process.resourcesPath, 'voix', 'win-x64') : path.join(__dirname, '..', '..', 'voix', 'win-x64'));
const has = () => fs.existsSync(path.join(home(), 'modele', 'graph', 'Gr.fst'));

function status() {
  const works = process.platform === 'win32' ? process.arch === 'x64' && fs.existsSync(path.join(lib(), 'libvosk.dll')) : !!process.env.CYCLOSIM_VOICE_LIB;
  return { works, ready: works && has(), bytes: MODEL.bytes, listening: !!child };
}

// The files of a zip -> [[name, bytes]] (stored or deflated, what the model uses)
function unzip(b) {
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('archive illisible');
  const out = [];
  for (let n = b.readUInt16LE(e + 10), p = b.readUInt32LE(e + 16); n > 0; n--) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('archive illisible');
    const how = b.readUInt16LE(p + 10), packed = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), at = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl), d = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28), raw = b.subarray(d, d + packed);
    if (!name.endsWith('/')) out.push([name, how === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw)]);
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

let getting = null;
function download(tell) {
  return (getting = getting || (async () => {
    let r;
    // (a server too busy for a moment: asked again after 2, 6 and 15 s)
    for (const wait of [2, 6, 15, 0]) {
      r = await net.fetch(MODEL.url, { headers: { 'User-Agent': 'CycloSim3D/' + app.getVersion() } });
      if (!wait || (r.status < 500 && r.status !== 429)) break;
      await new Promise((ok) => setTimeout(ok, wait * 1000));
    }
    if (!r.ok) throw new Error('Téléchargement impossible (HTTP ' + r.status + ')');
    const parts = [];
    let got = 0;
    for await (const c of r.body) {
      parts.push(Buffer.from(c));
      got += c.length;
      if (got > MODEL.bytes * 1.1) throw new Error('Fichier inattendu');
      tell(got / MODEL.bytes);
    }
    const b = Buffer.concat(parts);
    if (crypto.createHash('sha256').update(b).digest('hex') !== MODEL.sha256) throw new Error('Le fichier reçu est abîmé : réessayez.');
    // (whole under its own name, or not at all)
    const tmp = path.join(home(), 'arrive');
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const [name, data] of unzip(b)) {
      const f = path.join(tmp, ...name.split('/').slice(1));
      if (!f.startsWith(tmp + path.sep)) throw new Error('archive illisible');
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, data);
    }
    fs.rmSync(path.join(home(), 'modele'), { recursive: true, force: true });
    fs.renameSync(tmp, path.join(home(), 'modele'));
    return status();
  })().finally(() => (getting = null)));
}

let child = null;
// phrases: the commands without « cyclo »; others: words that look like it
function start(phrases, others, tell) {
  stop();
  const st = status();
  if (!st.works) throw new Error('Les commandes vocales ne marchent que sur Windows 64 bits.');
  if (!st.ready) throw new Error('La reconnaissance vocale n’est pas encore téléchargée.');
  const list = (a) => (Array.isArray(a) ? a : []).filter((p) => typeof p === 'string' && p.length < 60).slice(0, 200);
  return new Promise((ok, ko) => {
    const me = (child = utilityProcess.fork(path.join(__dirname, 'voice-engine.js'), [], { serviceName: 'CycloSim voix' }));
    let ready = false;
    const late = setTimeout(() => fail('la reconnaissance vocale ne répond pas'), 30000);
    const fail = (why) => {
      clearTimeout(late);
      if (child === me) child = null;
      me.kill();
      if (ready) tell({ stopped: why });
      else ko(new Error(why));
    };
    me.on('message', (m) => {
      if (child !== me) return;
      if (m.ready) {
        clearTimeout(late);
        ready = true;
        ok(status());
      } else if (m.error) fail(m.error);
      else tell(m);
    });
    me.on('exit', () => child === me && fail('la reconnaissance vocale s’est arrêtée'));
    me.postMessage({ open: { lib: lib(), dir: home(), phrases: list(phrases), others: list(others) } });
  });
}
function sound(b) {
  if (child && b && b.byteLength && b.byteLength <= 64000) child.postMessage({ sound: Buffer.from(b) });
}
function stop() {
  const c = child;
  child = null;
  if (c) c.kill();
}

// The pages of Windows where a headset is paired, or the microphone allowed
const PAGES = { bluetooth: 'ms-settings:bluetooth', micro: 'ms-settings:privacy-microphone', son: 'ms-settings:sound', voix: 'ms-settings:speech' };
const windowsPage = (id) => (process.platform === 'win32' && PAGES[id] ? shell.openExternal(PAGES[id]) : null);

module.exports = { status, download, start, sound, stop, windowsPage, unzip };
