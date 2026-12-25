// The ride in progress, on the disk every few seconds: one line for what it is, then one
// line for each piece ridden. A computer that stops loses a few seconds, no more.
const fs = require('fs');
const path = require('path');
const store = require('./store');

const file = () => path.join(store.root(), 'sortie-en-cours.jsonl');
let fd = null, line = Promise.resolve(), open = 0;

// One thing after the other: a line is never written into another one
const next = (what) => (line = line.then(what, what));

function start(head) {
  const mine = ++open;
  return next(async () => {
    if (fd) await fd.close().catch(() => {});
    fd = null;
    const h = await fs.promises.open(file(), 'w');
    await h.write(JSON.stringify(head) + '\n');
    await h.datasync();
    if (mine === open) fd = h;
    else await h.close();
  });
}
// The same file goes on, after a ride taken up again
function again() {
  const mine = ++open;
  return next(async () => {
    if (fd) await fd.close().catch(() => {});
    fd = null;
    const h = await fs.promises.open(file(), 'a');
    await h.write('\n'); // (the last line may have been cut)
    if (mine === open) fd = h;
    else await h.close();
  });
}
const add = (part) => next(async () => {
  if (!fd) return;
  await fd.write(JSON.stringify(part) + '\n');
  await fd.datasync();
});
// The ride is saved, or not wanted
function end() {
  open++;
  return next(async () => {
    if (fd) await fd.close().catch(() => {});
    fd = null;
    await fs.promises.rm(file(), { force: true });
  });
}
// -> { head, parts, at (ms) } or null; what was cut in the middle of a line is left out
function read() {
  return next(async () => {
    const text = await fs.promises.readFile(file(), 'utf8').catch(() => '');
    if (!text) return null;
    const list = [];
    for (const l of text.split('\n')) {
      if (!l) continue;
      try {
        list.push(JSON.parse(l));
      } catch {
        /* cut */
      }
    }
    const [head, ...parts] = list;
    if (!head || head.v !== 1 || !parts.length) return null;
    return { head, parts, at: (await fs.promises.stat(file())).mtimeMs };
  });
}
module.exports = { start, again, add, end, read };
