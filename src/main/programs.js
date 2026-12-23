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

// -> [[vertex shader, fragment shader, [[index, attribute]…]]…], none if there is no list
async function list(quality) {
  if (!/^(low|medium|high)$/.test(quality)) return [];
  try {
    const d = JSON.parse((await open(await fs.promises.readFile(path.join(DIR, quality + '.br')))).toString('utf8'));
    return d.version === app.getVersion() ? d.programs : []; // (those of another version would be of no use)
  } catch {
    return [];
  }
}

module.exports = { list };
