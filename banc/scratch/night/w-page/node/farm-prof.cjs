// The simulated ride (pace.js, bundled) with the profiler, on one of the other machines: the functions that cost
// the most, each with what it calls, for two versions side by side:
//   g.sh <log> node compress-run.cjs <project> empty.js farm-prof.cjs <bundle.mjs> <bundle.mjs> -- <args of the script…>
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
module.exports = async ({ args }) => {
  const k = args.indexOf('--'), files = args.slice(0, k), rest = args.slice(k + 1);
  console.log(os.cpus().length, 'x', os.cpus()[0].model, 'node', process.version);
  await Promise.all(files.map((f) => new Promise((ok) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prof-')), p = spawn('node', ['--cpu-prof', `--cpu-prof-dir=${dir}`, '--cpu-prof-interval', '500', f, ...rest], { env: { ...process.env, CPU: 'wall' } });
    let s = '';
    for (const o of [p.stdout, p.stderr]) o.on('data', (d) => (s += d));
    p.on('close', (c) => {
      console.log(`== ${f.split('/').pop()} (code ${c}) ${rest.slice(1).join(' ')}\n${s.split('\n').filter((l) => /^work|^tiles made|^nearest not whole along|^  [a-z]+: /.test(l)).map((l) => l.slice(0, 260)).join('\n')}`);
      const name = fs.readdirSync(dir).find((n) => n.endsWith('.cpuprofile'));
      if (!name) return ok(console.log('no profile'));
      const { nodes, samples, timeDeltas } = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), by = new Map(nodes.map((n) => [n.id, n]));
      for (const n of nodes) for (const q of n.children || []) by.get(q).up = n;
      const label = (n) => `${n.callFrame.functionName || '(anon)'}:${n.callFrame.lineNumber + 1}`, own = new Map(), all = new Map(), add = (m, a, v) => m.set(a, (m.get(a) || 0) + v);
      samples.forEach((id, i) => {
        const dt = (timeDeltas[i] || 0) / 1000, seen = new Set();
        add(own, label(by.get(id)), dt);
        for (let n = by.get(id); n; n = n.up) if (!seen.has(label(n))) {
          seen.add(label(n));
          add(all, label(n), dt);
        }
      });
      const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([a, v]) => `  ${v.toFixed(0)} ms ${a}`).join('\n');
      console.log('-- alone\n' + top(own, 40) + '\n-- with what they call\n' + top(all, 70));
      ok();
    });
  })));
};
