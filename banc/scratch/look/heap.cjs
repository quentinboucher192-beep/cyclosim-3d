// The biggest things of a heap snapshot, by the field that holds them.
const fs = require('fs'), f = process.argv[2];
const d = JSON.parse(fs.readFileSync(f, 'utf8')), S = d.snapshot, N = S.meta.node_fields.length, E = S.meta.edge_fields.length;
const nodes = d.nodes, edges = d.edges, str = d.strings, T = S.meta.node_types[0], ET = S.meta.edge_types[0];
const iN = S.meta.node_fields.indexOf('name'), iT = 0, iS = S.meta.node_fields.indexOf('self_size'), iE = S.meta.node_fields.indexOf('edge_count');
const count = nodes.length / N, first = new Uint32Array(count + 1);
for (let i = 0, e = 0; i < count; i++) { first[i] = e; e += nodes[i * N + iE]; if (i === count - 1) first[count] = e; }
let total = 0; const by = {};
for (let i = 0; i < count; i++) { const s = nodes[i * N + iS], t = T[nodes[i * N]], n = t === 'object' || t === 'native' || t === 'closure' ? str[nodes[i * N + iN]] : '(' + t + ')'; total += s; const k = n.slice(0, 60); (by[k] ??= [0, 0])[0] += s; by[k][1]++; }
const MB = (b) => (b / 1048576).toFixed(1);
console.log('total', MB(total));
for (const [k, v] of Object.entries(by).sort((a, b) => b[1][0] - a[1][0]).slice(0, 26)) console.log(MB(v[0]), v[1], k);
// breadth first from the root: each node counts for the first path that reaches it
const par = new Int32Array(count).fill(-1), via = new Int32Array(count).fill(-1), order = new Uint32Array(count); let h = 0, q = 0; par[0] = 0; order[q++] = 0;
while (h < q) { const i = order[h++]; for (let e = first[i]; e < first[i + 1]; e++) { const ty = ET[edges[e * E]]; if (ty === 'weak') continue; const to = edges[e * E + 2] / N; if (par[to] === -1) { par[to] = i; via[to] = e; order[q++] = to; } } }
const kept = new Float64Array(count); for (let k = q - 1; k >= 0; k--) { const i = order[k]; kept[i] += nodes[i * N + iS]; if (i) kept[par[i]] += kept[i]; }
const name = (i) => { const e = via[i]; if (e < 0) return '?'; const ty = ET[edges[e * E]], n = edges[e * E + 1]; return ty === 'element' || ty === 'hidden' ? '[' + n + ']' : str[n]; };
const path = (i) => { const p = []; while (i && p.length < 9) { p.push(name(i) + ':' + str[nodes[i * N + iN]].slice(0, 26)); i = par[i]; } return p.reverse().join(' > '); };
// sum over like paths (the indexes left out)
const sum = {}; for (let k = 1; k < q; k++) { const i = order[k]; if (kept[i] < 20000) continue; const p = path(i).replace(/\[\d+\]/g, '[]').replace(/\b\d+\b/g, '#'); (sum[p] ??= [0, 0])[0] += kept[i]; sum[p][1]++; }
console.log('--- kept, by path');
for (const [k, v] of Object.entries(sum).sort((a, b) => b[1][0] - a[1][0]).slice(0, +(process.argv[3] || 90))) console.log(MB(v[0]), v[1], k.slice(0, 420));
