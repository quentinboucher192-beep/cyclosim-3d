// The count of the computers that have the application, for the person who makes it.
// Nothing leaves without a « yes »: then once a day at most, a number drawn at random
// and the version. « No », or a change of mind, erases the line on the server.
const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { app } = require('electron');
const second = require('./second');
const { ask } = require('./cloud');

// Where they are counted. Empty: nothing is asked, nothing is sent
const COUNT = process.env.CYCLOSIM_COUNT_URL || 'https://cyclosim-amis.xpg-licences-workersdev.workers.dev';
const quiet = process.env.CYCLOSIM_QUIET === '1' || (!app.isPackaged && !process.env.CYCLOSIM_COUNT_URL);
const ready = () => !!COUNT && !quiet && !second.here;

// (beside the data, not in it: a backup put back on another computer must not carry the number)
const file = () => path.join(app.getPath('userData'), 'installation.json');
function read() {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) || {};
  } catch {
    return {};
  }
}
function write(v) {
  const tmp = `${file()}.part`;
  fs.writeFileSync(tmp, JSON.stringify(v));
  fs.renameSync(tmp, file());
}
// said: true, false, or null (not answered yet)
const state = () => ({ ready: ready(), said: ((s) => (typeof s === 'boolean' ? s : null))(read().said) });

let turn = Promise.resolve();
async function send() {
  const s = read();
  if (!ready()) return;
  if (s.said === true) {
    const id = s.id || randomBytes(16).toString('hex'), version = app.getVersion();
    if (s.sent && s.version === version && Date.now() - s.sent < 20 * 36e5 && Date.now() >= s.sent) return;
    if (!s.id) write({ ...s, id }); // (kept first: an answer that is lost must not count twice)
    await ask(COUNT, null, 'POST', '/v1/installs', { id, version, agreed: true });
    write({ ...read(), sent: Date.now(), version });
  } else if (s.said === false && s.id) {
    await ask(COUNT, null, 'DELETE', `/v1/installs/${s.id}`);
    write({ said: false });
  }
}
// (one at a time, in the order of the answers; without Internet, at the next opening)
const go = () => (turn = turn.then(send).catch((e) => console.warn('installs', e.message)));

function say(yes) {
  write({ ...read(), said: !!yes });
  void go();
  return state();
}
function start() {
  setTimeout(go, 30000);
  setInterval(go, 6 * 36e5);
}

module.exports = { state, say, start };
