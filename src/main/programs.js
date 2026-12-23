// The programs of the 3D this version will ask for (assets/programs, made by
// tools/make-programs.mjs): the page has them written in advance, see
// src/renderer/js/world/programs.js.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');

const DIR = path.join(__dirname, '../../dist/renderer/assets/programs');
const open = promisify(zlib.brotliDecompress);
const KEEP = 60000; // (ms) the page comes back for the next ones

let kept = null; // { quality, programs: promise }, a few megabytes of text
let timer = 0;

async function read(quality) {
  try {
    const d = JSON.parse((await open(await fs.promises.readFile(path.join(DIR, quality + '.br')))).toString('utf8'));
    return d.version === app.getVersion() ? d.programs : []; // (those of another version would be of no use)
  } catch {
    return [];
  }
}

// A few at a time -> { total, programs: [[vertex shader, fragment shader, [[index, attribute]…]]…] }
async function list(quality, from, count) {
  if (!/^(low|medium|high)$/.test(quality)) return { total: 0, programs: [] };
  if (!kept || kept.quality !== quality) kept = { quality, programs: read(quality) };
  clearTimeout(timer);
  timer = setTimeout(() => (kept = null), KEEP);
  const all = await kept.programs;
  return { total: all.length, programs: all.slice(from, from + count) };
}

module.exports = { list };
