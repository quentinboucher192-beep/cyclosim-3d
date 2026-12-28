// The same server on a computer with Node 22 or later:
//   OWNER_CODE=<12 letters or more> node serveur/node.js [port] [database file]
// Put it behind a web server that adds HTTPS: the application refuses anything
// else than https, except on the computer itself.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// The interface of D1 on the SQLite of Node
function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  const dir = path.join(__dirname, 'migrations');
  // (each file once, as D1 does)
  db.exec('CREATE TABLE IF NOT EXISTS applied (name TEXT PRIMARY KEY)');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (db.prepare('SELECT name FROM applied WHERE name = ?').get(f)) continue;
    db.exec(`BEGIN;${fs.readFileSync(path.join(dir, f), 'utf8')}`);
    db.prepare('INSERT INTO applied (name) VALUES (?)').run(f);
    db.exec('COMMIT');
  }
  const known = new Map(), of = (sql) => known.get(sql) || (known.set(sql, db.prepare(sql)), known.get(sql));
  const plain = (row) => (row ? { ...row } : null);
  const bound = (sql, v) => ({
    first: async () => plain(of(sql).get(...v)),
    all: async () => ({ results: of(sql).all(...v).map(plain) }),
    run: async () => bound(sql, v).now(),
    now: () => ({ meta: { changes: Number(of(sql).run(...v).changes) } }),
  });
  return {
    prepare: (sql) => ({ bind: (...v) => bound(sql, v) }),
    batch: async (list) => {
      db.exec('BEGIN');
      try {
        const out = list.map((x) => x.now());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

// The connections of the rooms (WebSocket, RFC 6455): short messages only, texts or bytes
function wire(socket, onText, onEnd) {
  let left = Buffer.alloc(0), over = false, shut = false;
  const frame = (op, body) => {
    const n = body.length, head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : null;
    if (head && socket.writable) socket.write(Buffer.concat([head, body]));
  };
  const end = () => {
    if (over) return;
    over = true;
    clearInterval(beat);
    onEnd();
    socket.destroy();
  };
  const close = (code, why = '') => {
    if (shut) return; // (their answer to our own close)
    shut = true;
    frame(8, Buffer.concat([Buffer.from([code >> 8, code & 255]), Buffer.from(why)]));
    setTimeout(end, 200);
  };
  const beat = setInterval(() => frame(9, Buffer.alloc(0)), 25000);
  socket.setNoDelay(true);
  socket.on('error', end);
  socket.on('close', end);
  socket.on('data', (d) => {
    left = Buffer.concat([left, d]);
    while (!over && left.length >= 6) {
      const op = left[0] & 15, long = (left[1] & 127) === 126, n = long ? left.readUInt16BE(2) : left[1] & 127, at = long ? 4 : 2;
      if (!(left[0] & 128) || !(left[1] & 128) || n === 127 || n > 1000) return close(1002);
      if (left.length < at + 4 + n) return;
      const mask = left.subarray(at, at + 4), body = Buffer.from(left.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
      left = left.subarray(at + 4 + n);
      if (op === 8) return close(1000);
      if (op === 9) frame(10, body);
      if (op === 1) onText(body.toString('utf8'));
      if (op === 2) onText(body);
    }
  });
  return { send: (t) => shut || frame(typeof t === 'string' ? 1 : 2, Buffer.from(t)), close };
}

async function start(port, file, ownerCode) {
  const { handle } = await import('./src/app.js'), { admit } = await import('./src/meets.js'), { watchDoor } = await import('./src/lives.js'), road = await import('./src/room.js'), stand = await import('./src/stand.js'), DB = open(file), rooms = new Map();
  const server = http.createServer(async (req, res) => {
    const body = req.method === 'GET' || req.method === 'DELETE' ? undefined : new ReadableStream({
      start(c) {
        req.on('data', (d) => c.enqueue(new Uint8Array(d)));
        req.on('end', () => c.close());
        req.on('error', (e) => c.error(e));
      },
    });
    const headers = { ...req.headers };
    delete headers['cf-connecting-ip'];
    const out = await handle(new Request(`http://localhost${req.url}`, { method: req.method, headers, body, duplex: 'half' }), { DB, OWNER_CODE: ownerCode, IP: req.socket.remoteAddress, PLACE: server.place });
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(await out.text());
  });
  server.on('upgrade', async (req, socket, first) => {
    try {
      const ask = new Request(`http://localhost${req.url}`), { room: id, who } = (await watchDoor(ask, { DB })) || (await admit(ask, { DB })), room = who.stand ? stand : road;
      const key = require('node:crypto').createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
      const r = rooms.get(id) || rooms.set(id, { all: [], memory: {} }).get(id), x = { data: null };
      Object.assign(x, wire(socket, (t) => room.hear(r.all, x, t, Date.now(), r.memory), () => {
        room.gone(r.all, x);
        r.all = r.all.filter((o) => o !== x);
        if (!r.all.length) rooms.delete(id);
      }));
      room.enter(r.all, x, who, Date.now());
      r.all.push(x);
      if (first.length) socket.emit('data', first);
    } catch (e) {
      socket.end(`HTTP/1.1 ${e.status || 500} Refused\r\nConnection: close\r\n\r\n`);
    }
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return server;
}
module.exports = { start };

if (require.main === module) start(+process.argv[2] || 8787, process.argv[3] || 'cyclosim.db', process.env.OWNER_CODE).then((s) => console.log(`http://127.0.0.1:${s.address().port}`));
