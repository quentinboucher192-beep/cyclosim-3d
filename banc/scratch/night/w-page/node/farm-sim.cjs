// The simulated ride (pace.js, already bundled with a version of the project) on one of the other machines, two versions at a time:
//   g.sh <log> node compress-run.cjs <project> empty.js farm-sim.cjs <bundle.mjs…> -- <args of the script…>
const { spawn } = require('child_process');
const os = require('os');
module.exports = async ({ args }) => {
  const k = args.indexOf('--'), files = args.slice(0, k), rest = args.slice(k + 1);
  console.log(os.cpus().length, 'x', os.cpus()[0].model, 'node', process.version);
  const one = (f) => new Promise((ok) => {
    const p = spawn('node', [f, ...rest], { env: { ...process.env, CPU: 'wall' } });
    let s = '';
    for (const o of [p.stdout, p.stderr]) o.on('data', (d) => (s += d));
    p.on('close', (c) => {
      console.log(`== ${f.split('/').pop()} (code ${c}) ${rest.slice(1).join(' ')}\n${s.split('\n').filter((l) => !/Failed to parse/.test(l)).map((l) => l.slice(0, 500)).join('\n')}`);
      ok();
    });
  });
  for (let i = 0; i < files.length; i += 2) await Promise.all(files.slice(i, i + 2).map(one));
};
