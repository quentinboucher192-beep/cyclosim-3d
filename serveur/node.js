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

async function start(port, file, ownerCode) {
  const { handle } = await import('./src/app.js'), DB = open(file);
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
    const out = await handle(new Request(`http://localhost${req.url}`, { method: req.method, headers, body, duplex: 'half' }), { DB, OWNER_CODE: ownerCode, IP: req.socket.remoteAddress });
    res.writeHead(out.status, Object.fromEntries(out.headers));
    res.end(await out.text());
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return server;
}
module.exports = { start };

if (require.main === module) start(+process.argv[2] || 8787, process.argv[3] || 'cyclosim.db', process.env.OWNER_CODE).then((s) => console.log(`http://127.0.0.1:${s.address().port}`));
