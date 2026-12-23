// What the memory of the page is made of: analyse(the text of a heap snapshot).
// The large arrays with the path that keeps them, then the tree of who keeps what.
exports.analyse = (chunks, say = console.log) => {
  const S = JSON.parse(chunks), m = S.snapshot.meta, N = S.nodes, E = S.edges, str = S.strings;
  const nf = m.node_fields, ef = m.edge_fields, NF = nf.length, EF = ef.length, nt = m.node_types[0], et = m.edge_types[0];
  const iT = nf.indexOf('type'), iN = nf.indexOf('name'), iS = nf.indexOf('self_size'), iE = nf.indexOf('edge_count');
  const eT = ef.indexOf('type'), eN = ef.indexOf('name_or_index'), eTo = ef.indexOf('to_node');
  const n = N.length / NF, first = new Uint32Array(n + 1);
  for (let i = 0, e = 0; i < n; i++) { first[i] = e; e += N[i * NF + iE]; first[i + 1] = e; }
  const weak = et.indexOf('weak'), element = et.indexOf('element'), hidden = et.indexOf('hidden'), internal = et.indexOf('internal'), shortcut = et.indexOf('shortcut');
  const from = new Int32Array(n).fill(-1), by = new Int32Array(n).fill(-1), order = new Int32Array(n);
  let q = 0, end = 1; from[0] = 0;
  // (system roots after all the rest: what the page itself keeps is told by the page's own names)
  while (q < end) {
    const a = order[q++];
    for (let e = first[a]; e < first[a + 1]; e++) {
      if (E[e * EF + eT] === weak || E[e * EF + eT] === shortcut) continue;
      const b = E[e * EF + eTo] / NF;
      if (from[b] !== -1) continue;
      from[b] = a; by[b] = e; order[end++] = b;
    }
  }
  const label = (i) => str[N[i * NF + iN]].slice(0, 40), kind = (i) => nt[N[i * NF + iT]];
  const edge = (e) => (E[e * EF + eT] === element || E[e * EF + eT] === hidden ? '[]' : str[E[e * EF + eN]].slice(0, 40));
  const path = (i, k = 9) => { const p = []; for (; i > 0 && p.length < 40; i = from[i]) p.unshift(edge(by[i])); return p.filter((x) => !/^(elements|properties|map|buffer|backing_store|table|<.*)$/.test(x)).slice(-k).join('.'); };
  const MB = (b) => (b / 1048576).toFixed(1);
  let all = 0; const kinds = {}, big = new Map();
  for (let i = 0; i < n; i++) {
    const s = N[i * NF + iS];
    all += s;
    const c = kind(i), k = c === 'object' || c === 'closure' || c === 'native' ? c + ' ' + label(i) : c;
    const o = (kinds[k] ||= [0, 0]); o[0]++; o[1] += s;
    if (s >= 60000) { const p = kind(i) + ' ' + path(i), g = big.get(p) || [0, 0]; g[0]++; g[1] += s; big.set(p, g); }
  }
  say(`heap ${MB(all)} MB, ${n} things`);
  say('---- by kind\n' + Object.entries(kinds).sort((a, b) => b[1][1] - a[1][1]).slice(0, 26).map(([k, v]) => `  ${MB(v[1])} MB  ${v[0]} x ${k}`).join('\n'));
  say('---- large ones, by the path that keeps them\n' + [...big].sort((a, b) => b[1][1] - a[1][1]).slice(0, 70).map(([k, v]) => `  ${MB(v[1])} MB  ${v[0]} x ${k}`).join('\n'));
  // ---- the tree: each thing counted once, under the shortest way to it
  const sum = new Float64Array(n);
  for (let k = end - 1; k > 0; k--) { const i = order[k]; sum[i] += N[i * NF + iS]; sum[from[i]] += sum[i]; }
  const kids = new Map();
  for (let k = 1; k < end; k++) { const i = order[k]; if (sum[i] > 1.2e6) (kids.get(from[i]) || kids.set(from[i], []).get(from[i])).push(i); }
  say('---- the tree');
  const go = (i, d) => { for (const c of (kids.get(i) || []).sort((a, b) => sum[b] - sum[a]).slice(0, 14)) { say(`${'  '.repeat(d)}${MB(sum[c])} ${edge(by[c])} (${kind(c)} ${label(c)})`); if (d < 14) go(c, d + 1); } };
  go(0, 0);
};
