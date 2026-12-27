// The spectator page for whatever has a browser on the home network. Same care as for the
// phone (phone.js): a secret in the address, home addresses only, by number only; and this
// one can only be read: no way in it does anything, whatever is sent.
// The secret is eight digits, that one can type with the remote of a television; who tries
// others is soon not heard any more.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { near, addresses, same, HEAD } = require('./phone');

const PORT = 8766, MOST = 8, TRIES = 8, REST = 10 * 60000;
const PAGE = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'" };
const ipv4 = (a) => String(a || '').replace(/^::ffff:/, '');
const digits = () => String(crypto.randomInt(1e7, 1e8)); // (never a zero first: it is typed as it is read)

/** now(): { plan, live } or { plan, end }; changed(): somebody came or left */
function server({ now, changed }) {
  let srv = null, key = '', html = null, view = null, photo = null;
  const watching = new Map(), streams = new Set(); // res -> since when it does not take what it is sent
  const hosts = new Map(); // res -> address
  const wrong = new Map(); // address -> { n, at }
  let all = { n: 0, at: 0 };

  // Eight wrong keys from a device: not listened to for ten minutes (a hundred from
  // everybody: the same, but for those who are there already)
  const hushed = (a) => {
    const w = wrong.get(a), t = Date.now();
    if (w && t - w.at > REST) wrong.delete(a);
    if (t - all.at > REST) all = { n: 0, at: t };
    return (w && t - w.at <= REST && w.n >= TRIES) || all.n >= 100;
  };
  const miss = (a) => {
    const w = wrong.get(a) || { n: 0 };
    if (wrong.size < 300) wrong.set(a, { n: w.n + 1, at: Date.now() });
    all.n++;
  };
  function serve(req, res) {
    const end = (code, text = '', head = {}) => {
      res.writeHead(code, { ...HEAD, 'content-type': 'text/plain; charset=utf-8', ...head });
      res.end(req.method === 'HEAD' ? undefined : text);
    };
    const from = ipv4(req.socket.remoteAddress);
    if (!near(from) || !/^[\d.]+(:\d+)?$/.test(req.headers.host || '')) return end(403);
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, '', { allow: 'GET, HEAD', connection: 'close' });
    if (hushed(from)) return end(429, 'Trop d’essais : attendez dix minutes, ou changez d’adresse sur le PC.');
    const [, mine, what = '', arg = '', more] = String(req.url).split('?')[0].split('/');
    if (!mine || mine === 'favicon.ico') return end(404);
    if (!same(String(mine), key)) {
      miss(from);
      return end(404, 'Cette adresse ne sert plus : regardez celle qui est affichée sur le PC.');
    }
    if (more !== undefined) return end(404);
    if (!what) return end(200, (html ||= fs.readFileSync(path.join(__dirname, 'ecran-page.html'))), PAGE);
    if (what === 'now' && !arg) return end(200, JSON.stringify(now()), { 'content-type': 'application/json' });
    if (what === 'vue' && /^\d{1,7}\.jpg$/.test(arg)) return view ? end(200, view, { 'content-type': 'image/jpeg' }) : end(404);
    // (for the devices that only show pictures, see ecran-photo.js)
    if (what === 'image' && /^\d{1,9}\.jpg$/.test(arg)) return photo ? end(200, photo, { 'content-type': 'image/jpeg', 'content-length': photo.length, 'transferMode.dlna.org': 'Interactive', 'contentFeatures.dlna.org': 'DLNA.ORG_PN=JPEG_LRG;DLNA.ORG_OP=01;DLNA.ORG_CI=1' }) : end(404);
    if (what === 'images' && !arg) {
      if (req.method === 'HEAD' || streams.size >= MOST) return end(req.method === 'HEAD' ? 200 : 503);
      res.writeHead(200, { ...HEAD, 'content-type': 'multipart/x-mixed-replace; boundary=image' });
      streams.add(res);
      res.on('close', () => streams.delete(res));
      // (a picture is shown when the next one begins: the first one twice)
      if (photo) (one(res), one(res));
      return undefined;
    }
    if (what === 'live' && !arg) {
      if (req.method === 'HEAD' || watching.size >= MOST) return end(req.method === 'HEAD' ? 200 : 503);
      res.writeHead(200, { ...HEAD, 'content-type': 'text/event-stream' });
      watching.set(res, 0);
      hosts.set(res, from);
      res.on('close', () => (hosts.delete(res), watching.delete(res) && changed()));
      res.write(`retry: 2000\ndata: ${JSON.stringify(now())}\n\n`);
      return changed();
    }
    return end(404);
  }
  const one = (res) => {
    res.write(`--image\r\nContent-Type: image/jpeg\r\nContent-Length: ${photo.length}\r\n\r\n`);
    res.write(photo);
    res.write('\r\n');
  };
  // Whoever is slow misses some of the figures, and never keeps the others waiting
  function say(o) {
    if (!watching.size) return;
    const line = `data: ${JSON.stringify(o)}\n\n`, t = Date.now(), must = !o.live;
    for (const [w, since] of watching) {
      if (!w.writableLength || must) {
        w.write(line);
        if (since && !must) watching.set(w, 0);
      } else if (!since) watching.set(w, t);
      else if (t - since > 20000) w.destroy();
    }
  }
  return {
    async start({ kept = '', fresh = false } = {}) {
      if (fresh) {
        for (const w of [...watching.keys(), ...streams]) w.destroy();
        wrong.clear();
        all = { n: 0, at: 0 };
      }
      if (fresh || !key) key = !fresh && /^[1-9]\d{7}$/.test(kept) ? kept : digits();
      if (!srv) {
        const s = http.createServer({ maxHeaderSize: 8192 }, serve);
        s.headersTimeout = 8000;
        s.requestTimeout = 8000;
        s.maxConnections = 40;
        const listen = (port) => new Promise((ok, no) => {
          s.once('error', no);
          s.listen(port, '0.0.0.0', () => (s.removeListener('error', no), ok()));
        });
        await listen(PORT).catch(() => listen(0));
        s.on('error', (e) => console.warn('screens', e.message));
        srv = s;
      }
      return key;
    },
    stop() {
      if (!srv) return;
      srv.close();
      srv.closeAllConnections();
      srv = null;
      view = photo = null;
      watching.clear();
      streams.clear();
    },
    say,
    get on() {
      return !!srv;
    },
    pages: () => watching.size,
    reads: (host) => [...hosts.values()].includes(host),
    port: () => (srv ? srv.address().port : 0),
    // the address of the page, for each way this computer is joined to the home. host: seen from that device
    // ways: other addresses, for the tests
    urls: (ways) => (srv ? (ways ? ways.map((address) => ({ name: 'Essai', address })) : addresses()).map((a) => ({ name: a.name, url: `http://${a.address}:${srv.address().port}/${key}` })) : []),
    from: (local) => `http://${local}:${srv.address().port}/${key}`,
    view: (b) => (view = b),
    photo(b) {
      photo = b;
      for (const s of streams) if (!s.writableLength) one(s);
    },
  };
}

module.exports = { server };
