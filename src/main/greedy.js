// What else keeps the computer busy during a ride. Only when other programs
// take a large part of the processor (they slow the 3D down, and only the rider
// can close them): Windows is asked which ones, by name, at most a few times in
// a ride. The list stays in the recording on this computer, see perf.js.
const { app } = require('electron');
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');

const MUCH = 25; // share of the processor taken by the others (%)…
const TIMES = 2; // …at so many readings one after the other
const AGAIN = 5 * 60000, SOON = 30000, MOST = 5; // every five minutes (sooner after a failure), five times in a ride

// The time each program took in 3 seconds (in thousandths of one core) and its
// memory (MB). The counters of Windows are read directly; through its
// management service (slow on a computer that is already busy) only when that
// is refused.
const ASK = `$ErrorActionPreference='Stop'
function direct { $r=@{}; $d=(New-Object Diagnostics.PerformanceCounterCategory 'Process').ReadCategory(); $i=$d['ID Process']; $m=$d['Working Set - Private']
foreach ($v in $d['% Processor Time'].Values) { $n=$v.InstanceName; $r[[string]$i[$n].RawValue]=@([double]$v.RawValue,[double]$v.Sample.TimeStamp100nSec,[double]$m[$n].RawValue,$n) }
$r }
function service { $r=@{}; Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property Name,IDProcess,PercentProcessorTime,Timestamp_Sys100NS,WorkingSetPrivate | % { $r[[string]$_.IDProcess]=@([double]$_.PercentProcessorTime,[double]$_.Timestamp_Sys100NS,[double]$_.WorkingSetPrivate,$_.Name) }
$r }
$way='direct'
try { $a=direct } catch { $way='service'; $a=service }
Start-Sleep -Milliseconds 3000
$b=& $way
'way|'+$way
foreach ($k in $b.Keys) { $o=$a[$k]; $n=$b[$k]; if ($o -and $k -ne '0' -and $n[1] -gt $o[1]) { $p=[int](1000*($n[0]-$o[0])/($n[1]-$o[1])); $u=[int]($n[2]/1MB); if ($p -gt 10 -or $u -gt 100) { $k+'|'+$p+'|'+$u+'|'+$n[3] } } }`;

// -> { programmes: [{ nom, part, mo }], ms, voie }
function ask() {
  const t = Date.now();
  return new Promise((res, rej) => {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ASK], { windowsHide: true, timeout: 120000, maxBuffer: 1 << 20 }, (e, out, err) => {
      const ms = Date.now() - t;
      if (e) return rej(new Error(e.killed ? `Windows n’a pas répondu en ${Math.round(ms / 1000)} s` : String(err || e.message).trim().split(/\r?\n/)[0].slice(0, 200)));
      const voie = /^way\|(\w+)/m.exec(String(out));
      res({ programmes: read(String(out), child.pid), ms, voie: voie ? voie[1] : '' });
    });
    try {
      // (a computer that is busy already: the shorter the better)
      os.setPriority(child.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL);
    } catch {
      /* already over */
    }
  });
}

// "4312|850|120|chrome#2" lines -> [{ nom, part, mo }] (part: of the whole processor, %)
function read(text, own) {
  const ours = new Set([own, process.pid, ...app.getAppMetrics().map((m) => m.pid)]), by = new Map(), cores = os.cpus().length || 1;
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\d+)\|(-?\d+)\|(\d+)\|(.+)$/.exec(line.trim());
    if (!m || ours.has(+m[1])) continue;
    const nom = m[4].replace(/#\d+$/, '').slice(0, 60), p = by.get(nom) || { nom, part: 0, mo: 0 };
    p.part += Math.max(0, +m[2]) / 10 / cores;
    p.mo += +m[3];
    by.set(nom, p);
  }
  const all = [...by.values()].map((p) => ({ ...p, part: Math.round(p.part * 10) / 10 }));
  const busy = all.filter((p) => p.part >= 0.5).sort((a, b) => b.part - a.part).slice(0, 12), big = all.filter((p) => p.mo >= 200).sort((a, b) => b.mo - a.mo).slice(0, 8);
  return [...new Set([...busy, ...big])];
}

let high = 0, at = 0, n = 0, busy = false, wait = AGAIN;

// A new ride.
function reset() {
  high = at = n = 0;
}

// others: the share of the other programs, at each reading (every 5 seconds);
// found({ gourmands }) or found({ sans_noms: why }) is called after its answer.
function reading(others, found) {
  high = others >= MUCH ? high + 1 : 0;
  if (process.platform !== 'win32' || busy || high < TIMES || n >= MOST || (at && Date.now() - at < wait)) return;
  busy = true;
  at = Date.now();
  n++;
  ask()
    .then((r) => {
      wait = AGAIN;
      found(r.programmes.length ? { gourmands: r.programmes } : { sans_noms: `aucun nom (${r.voie}, ${r.ms} ms)` });
    })
    .catch((e) => {
      wait = SOON;
      found({ sans_noms: String((e && e.message) || e).slice(0, 200) });
    })
    .finally(() => (busy = false));
}

// The same small sum, always: how fast the processor really goes (ms, the best
// of eight; about 1 on a recent computer that is left in peace).
function speed() {
  let best = Infinity, x = 1;
  for (let k = 0; k < 8; k++) {
    const t = performance.now();
    for (let i = 0; i < 1e6; i++) x = (Math.imul(x, 48271) + i) | 0;
    best = Math.min(best, performance.now() - t);
  }
  return x === 0.5 ? 0 : Math.round(best * 100) / 100;
}

module.exports = { ask, read, reading, reset, speed };
