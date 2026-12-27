// The names of the functions of the built page, for the stacks of the slow
// pictures (src/renderer/js/perf/stacks.js). The browser only knows a function by
// its place: "render, line 4787, column 1379", or no name at all. This table
// gives "WebGLRenderer.render" for that place, and "ride.js:341" when the
// function has no name in the sources either.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// dir: where app.js and its source map were written. The map does not stay.
export function writeNames(dir) {
  const js = join(dir, 'app.js'), map = js + '.map';
  const names = namesOf(readFileSync(js, 'utf8'), JSON.parse(readFileSync(map, 'utf8')));
  writeFileSync(join(dir, 'functions.js'), `export default ${JSON.stringify(names)};\n`);
  rmSync(map);
}

// { line: { column: name } }, both from 1, at the place that the browser gives.
export function namesOf(code, map) {
  const starts = [0], sources = map.sourcesContent.map((s) => s.split('\n')), found = [];
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.push(i + 1);
  let last = -1;
  for (const [line, col, src, row, at] of segments(map.mappings)) {
    const i = starts[line] + col, [place, arrow] = functionAt(code, i);
    if (place <= last) continue;
    last = place;
    const file = map.sources[src].split('/').pop(), name = nameAt(sources[src], row, at, arrow), top = name ? holder(sources[src], row, name) : '';
    found.push({ line: line + 1, col: place - starts[line] + 1, file, row: row + 1, label: name ? top + name : `${file}:${row + 1}` });
  }
  // (the same name twice: with its file, then with its line)
  for (const more of [(f) => ` (${f.file})`, (f) => ` (${f.file}:${f.row})`]) {
    const seen = new Map(), base = found.map((f) => f.label);
    for (const f of found) (seen.get(f.label) || seen.set(f.label, new Set()).get(f.label)).add(more(f));
    found.forEach((f, i) => seen.get(base[i]).size > 1 && (f.label = base[i].replace(/ \(.*/, '') + more(f)));
  }
  const out = {};
  for (const f of found) (out[f.line] = out[f.line] || {})[f.col] = f.label;
  return out;
}

const NOT = new Set(['if', 'for', 'while', 'switch', 'catch', 'with']);
const NAMED = /(?:async function\*?|[\w$#]+) ?\(/y, ARROW = /(?:async )?[\w$]+ ?=>/y; // (the spaces: with --dev)

// A function starts here in the built page? Its place for the browser (the
// parenthesis of name(…){ and function(…){, the first letter of an arrow), and
// whether it is an arrow.
function functionAt(code, i) {
  if (code[i] === ' ') i++; // (return async x=>…)
  NAMED.lastIndex = ARROW.lastIndex = i;
  if (ARROW.test(code) || (code[i] === '(' && code.startsWith('=>', closing(code, i)))) return [code.startsWith('async ', i - 6) ? -1 : i, true];
  const m = NAMED.exec(code);
  if (!m) return [-1];
  const open = i + m[0].length - 1, word = m[0].slice(0, -1).trim(), end = closing(code, open);
  if (word === 'async' && code.startsWith('=>', end)) return [i, true];
  return [code[end] === '{' && !NOT.has(word) ? open : -1, false];
}

// After the parenthesis that closes this one, and its space (parameters: never
// very long).
function closing(code, i) {
  let depth = 0;
  for (const last = i + 600; i < last; i++) {
    const c = code[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (!--depth) return code[i + 1] === ' ' ? i + 2 : i + 1;
    } else if (c === '"' || c === "'" || c === '`') while (code[++i] !== c && i < last) if (code[i] === '\\') i++;
  }
  return -1;
}

// What the sources call it: its own name, or what it is given to.
function nameAt(lines, row, at, arrow) {
  const own = !arrow && /^(?!function\b|async\b)#?[\w$]+/.exec(lines[row].slice(at));
  if (own) return own[0];
  let before = lines[row].slice(0, at);
  if (!before.trim()) before = lines[row - 1] || '';
  const given = /(?:([\w$]+)\s*=|(?:^|[{,])\s*['"]?([\w$]+)['"]?\s*:)\s*(?:async\s*)?\(?$/.exec(before.trimEnd());
  return given ? given[1] || given[2] : '';
}

// The class or the function of the first column that it is in, with a dot.
const TOP = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:class|function\s*\*?|const|let|var)\s+([\w$]+)/;
function holder(lines, row, name) {
  for (let r = row; r >= 0; r--) {
    const m = TOP.exec(lines[r]);
    if (m) return m[1] === name && r === row ? '' : m[1] + '.';
    if (r < row && /^[)\]}]/.test(lines[r])) return '';
  }
  return '';
}

// The source map: [line, column, source, line there, column there], from 0.
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function* segments(text) {
  let line = 0, col = 0, v = [], x = 0, shift = 0;
  const at = [0, 0, 0];
  for (const c of text + ';') {
    if (c === ',' || c === ';') {
      if (v.length) col += v[0];
      if (v.length > 3) yield [line, col, (at[0] += v[1]), (at[1] += v[2]), (at[2] += v[3])];
      v = [];
      if (c === ';') {
        line++;
        col = 0;
      }
      continue;
    }
    const d = DIGITS.indexOf(c);
    x |= (d & 31) << shift;
    shift += 5;
    if (d & 32) continue;
    v.push(x & 1 ? -(x >> 1) : x >> 1);
    x = shift = 0;
  }
}
