// The two versions of the page's code in turn on one machine: c1-ab2.cjs <project with js and js-new> <gpx> <km> <quality> <N>
// (sent along: process.env.TOGGLE process.env.TABLE process.env.STEP)
const { execFileSync } = require('child_process');
const env = { ...process.env, PROF: process.env.PROF || '', COUNTS: process.env.COUNTS || '', ROUNDS: process.env.ROUNDS || '', CARD: process.env.CARD || '' };
for (const k of ['PROF', 'COUNTS', 'ROUNDS', 'CARD', 'TOGGLE']) if (!process.env[k]) delete env[k];
const T = +(process.env.TIMES || 4), one = process.env.ONE || 'c1-oth.cjs';
for (let i = 0; i < T; i++) for (const side of i % 2 ? ['js-new', 'js'] : ['js', 'js-new']) { console.log('SIDE', side, i); try { console.log(execFileSync('node', [__dirname + '/' + one, ...process.argv.slice(2)], { env: { ...env, PJS: side }, encoding: 'utf8', maxBuffer: 1e9, timeout: 400000 })); } catch (e) { console.log('FAILED', String(e.message).slice(0, 600)); } }
