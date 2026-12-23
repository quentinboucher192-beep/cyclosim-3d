// The tiles of several places made by several versions (tiles.js, already bundled), on one of the other machines:
// their work by part, and one number for all their arrays (the same number: the same picture).
//   g.sh <log> node compress-run.cjs <project> empty.js farm-places.cjs <bundle.mjs…> -- <times> <gpx> <km> <quality> <radius> [<gpx> <km> …]
const { spawn } = require('child_process');
const os = require('os');
module.exports = async ({ args }) => {
  const k = args.indexOf('--'), files = args.slice(0, k), [times, ...rest] = args.slice(k + 1), places = [];
  for (let i = 0; i + 3 < rest.length; i += 4) places.push(rest.slice(i, i + 4));
  console.log(os.cpus().length, 'x', os.cpus()[0].model, 'node', process.version);
  const one = (f, p) => new Promise((ok) => {
    const c = spawn('node', [f, ...p, times]);
    let s = '';
    for (const o of [c.stdout, c.stderr]) o.on('data', (d) => (s += d));
    c.on('close', (code) => {
      const l = s.split('\n'), part = l.filter((x) => /^  [a-z]+: \d+ steps/.test(x)).map((x) => x.replace(/ steps, /, ' ').replace(/ ms, worst.*/, '').trim()).slice(0, 6).join(' | ');
      const own = l.indexOf('own, in all (ms)');
      ok({ line: `  ${f.split('/').pop()} (code ${code}): ${(l.find((x) => / tiles, /.test(x)) || s.slice(-300)).slice(0, 74)} | ${part}`, hash: (l.find((x) => /^hash/.test(x)) || 'no hash').slice(5, 21), own: own < 0 ? '' : l.slice(own + 1, own + 15).map((x) => x.trim()).join(', ') });
    });
  });
  for (const p of places) {
    const r = [];
    for (let i = 0; i < files.length; i += 2) r.push(...(await Promise.all(files.slice(i, i + 2).map((f) => one(f, p)))));
    console.log(`== ${p[0].split('/').pop()} ${p.slice(1).join(' ')}: ${r.map((x) => x.hash).join(' ')}${r[0].hash === r[1].hash ? ' THE SAME' : ' not the same'}`);
    for (const x of r) console.log(x.line + (process.env.OWN ? '\n      ' + x.own : ''));
  }
};
