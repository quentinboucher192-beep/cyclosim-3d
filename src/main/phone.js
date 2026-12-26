// The phone as a dashboard: a small page given on the local network only, to who has
// the address shown as a QR code (it holds a long random key). The page shows the ride
// in progress, sends a few commands, and gives the stories to save on the phone.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const page = require('./phone-page');

const PORT = 8765, MOST = 6, KINDS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4' };
let srv = null, key = '', told = null, ask = null, tell = () => {}, next = 1;
const watching = new Set(), files = [], answers = new Map();

const ipv4 = (a) => String(a || '').replace(/^::ffff:/, '');
// (home networks, and this computer)
const near = (a) => /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ipv4(a));
const UNREAL = /vmware|virtual|hyper-v|vethernet|wsl|docker|vbox|tailscale|zerotier|vpn|tap|tun|loopback|bluetooth/i;

// The addresses a phone can reach, the most likely first
function addresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal && near(a.address)) out.push({ name, address: a.address, rank: (UNREAL.test(name) ? 10 : 0) + (a.address.startsWith('169.254.') ? 20 : 0) + (/wi-?fi|wlan|sans fil/i.test(name) ? 0 : 1) + (a.address.startsWith('192.168.') ? 0 : 1) });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
const status = () => ({ on: !!srv, phones: watching.size, urls: srv ? addresses().map((a) => ({ name: a.name, url: `http://${a.address}:${srv.address().port}/k/${key}` })) : [] });

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const HEAD = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' };

function serve(req, res) {
  const end = (code, text = '', head = {}) => {
    res.writeHead(code, { ...HEAD, 'content-type': 'text/plain; charset=utf-8', ...head });
    res.end(text);
  };
  // (only by its number: a web page cannot reach it under a name of its own)
  if (!near(req.socket.remoteAddress) || !/^[\d.]+(:\d+)?$/.test(req.headers.host || '')) return end(403);
  const [, k, mine, what = '', arg = ''] = new URL(req.url, 'http://x').pathname.split('/');
  if (k !== 'k' || !same(String(mine), key)) return end(404, 'Ce code ne sert plus : affichez-en un nouveau sur le PC.');
  if (req.method === 'POST') {
    const from = req.headers.origin;
    if ((from && from !== `http://${req.headers.host}`) || what !== 'do' || !/^[a-z]{2,8}(:[a-z]{2,8})?$/.test(arg)) return end(400);
    if (!ask || answers.size > 8) return end(200, '');
    const n = next++, timer = setTimeout(() => {
      answers.delete(n);
      end(200, '');
    }, 1500);
    answers.set(n, (text) => {
      clearTimeout(timer);
      answers.delete(n);
      end(200, String(text || '').slice(0, 120));
    });
    return void ask({ n, id: arg });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
  if (!what) return end(200, page, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; media-src 'self'" });
  if (what === 'live') {
    if (watching.size >= MOST) return end(503);
    res.writeHead(200, { ...HEAD, 'content-type': 'text/event-stream' });
    watching.add(res);
    res.on('close', () => {
      watching.delete(res);
      tell(status());
    });
    res.write(`data: ${JSON.stringify(news())}\n\n`);
    return tell(status());
  }
  const f = what === 'file' && files.find((q) => q.id === arg);
  if (f) return give(f, req, res, end);
  return end(404);
}
function give(f, req, res, end) {
  let size;
  try {
    size = fs.statSync(f.path).size;
  } catch {
    return end(404, 'Ce fichier n’est plus là.');
  }
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''), from = r ? (r[1] ? +r[1] : Math.max(0, size - +r[2])) : 0, to = r && r[1] && r[2] ? Math.min(size - 1, +r[2]) : size - 1;
  if (from > to) return end(416, '', { 'content-range': `bytes */${size}` });
  const save = /[?&]save/.test(req.url) ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` } : {};
  res.writeHead(r ? 206 : 200, { ...HEAD, 'content-type': f.type, 'content-length': to - from + 1, 'accept-ranges': 'bytes', ...(r ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}), ...save });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f.path, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
}

const news = () => ({ ride: told, files: files.map(({ id, name, type }) => ({ id, name, film: type === 'video/mp4' })) });
function send() {
  const line = `data: ${JSON.stringify(news())}\n\n`;
  for (const w of watching) if (w.writableLength < 65536) w.write(line);
}
// What the page shows, twice a second during a ride; null: no ride
function say(ride) {
  if (!ride && !told) return;
  told = ride;
  if (srv) send();
}
// A story to take on the phone
function share(file) {
  const type = KINDS[path.extname(String(file)).toLowerCase()];
  if (!type || !fs.existsSync(file)) throw new Error('Ce fichier ne peut pas aller sur le téléphone.');
  const was = files.findIndex((f) => f.path === file);
  if (was >= 0) files.splice(was, 1);
  files.unshift({ id: crypto.randomBytes(6).toString('hex'), name: path.basename(file), path: file, type });
  files.length = Math.min(files.length, 5);
  if (srv) send();
}

// kept: the key of last time, so that the page stays good on the phone
async function start({ kept = '', fresh = false, onAsk, onChange }) {
  ask = onAsk;
  tell = onChange;
  if (fresh || !key) key = !fresh && /^[\w-]{22,}$/.test(kept) ? kept : crypto.randomBytes(18).toString('base64url');
  if (fresh) for (const w of watching) w.destroy();
  if (!srv) {
    const s = http.createServer(serve);
    s.headersTimeout = 8000;
    const listen = (port) => new Promise((ok, no) => {
      s.once('error', no);
      s.listen(port, '0.0.0.0', () => {
        s.removeListener('error', no);
        ok();
      });
    });
    await listen(PORT).catch(() => listen(0));
    s.on('error', (e) => console.warn('phone', e.message));
    srv = s;
  }
  return { ...status(), key };
}
function stop() {
  if (!srv) return;
  for (const w of watching) w.destroy();
  srv.close();
  srv.closeAllConnections();
  srv = null;
}
const answer = (n, text) => answers.get(n) && answers.get(n)(text);

module.exports = { start, stop, status, say, share, answer, near, addresses, same, HEAD };
