// What else keeps the computer busy during a ride. Only when other programs
// take a large part of the processor (they slow the 3D down, and only the rider
// can close them): Windows is asked which ones, by name, at most a few times in
// a ride. The list stays in the recording on this computer, see perf.js.
const { app } = require('electron');
const { execFile } = require('child_process');
const os = require('os');
const path = require('path');

const MUCH = 25; // share of the processor taken by the others (%)…
const TIMES = 3; // …at so many readings one after the other
const AGAIN = 5 * 60000, MOST = 4; // every five minutes, four times in a ride

// The time each program took, in 3 seconds (in thousandths of one core).
const ASK = `$ErrorActionPreference='Stop'
function look { Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property Name,IDProcess,PercentProcessorTime,Timestamp_Sys100NS }
$a=@{}
look | % { $a[$_.IDProcess.ToString()+'|'+$_.Name]=@([double]$_.PercentProcessorTime,[double]$_.Timestamp_Sys100NS) }
Start-Sleep -Milliseconds 3000
look | % { $o=$a[$_.IDProcess.ToString()+'|'+$_.Name]; if ($o -and $_.IDProcess -gt 0) { $t=[double]$_.Timestamp_Sys100NS-$o[1]; if ($t -gt 0) { $p=[int](1000*([double]$_.PercentProcessorTime-$o[0])/$t); if ($p -gt 10) { $_.IDProcess.ToString()+'|'+$p.ToString()+'|'+$_.Name } } } }`;

function ask() {
  return new Promise((res) => {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ASK], { windowsHide: true, timeout: 45000, maxBuffer: 1 << 20 }, (e, out) => res(e ? null : read(String(out), child.pid)));
    try {
      os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      /* already over */
    }
  });
}

// "4312|850|chrome#2" lines -> [{ nom, part }] (part: of the whole processor, %)
function read(text, own) {
  const ours = new Set([own, process.pid, ...app.getAppMetrics().map((m) => m.pid)]), by = new Map(), cores = os.cpus().length || 1;
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\d+)\|(\d+)\|(.+)$/.exec(line.trim());
    if (!m || ours.has(+m[1])) continue;
    const nom = m[3].replace(/#\d+$/, '').slice(0, 60);
    by.set(nom, (by.get(nom) || 0) + +m[2] / 10 / cores);
  }
  return [...by].map(([nom, part]) => ({ nom, part: Math.round(part * 10) / 10 })).filter((p) => p.part >= 0.5).sort((a, b) => b.part - a.part).slice(0, 12);
}

let high = 0, at = 0, n = 0, busy = false;

// A new ride.
function reset() {
  high = at = n = 0;
}

// others: the share of the other programs, at each reading (every 5 seconds);
// found(list) is called when Windows has answered.
function reading(others, found) {
  high = others >= MUCH ? high + 1 : 0;
  if (process.platform !== 'win32' || busy || high < TIMES || n >= MOST || (at && Date.now() - at < AGAIN)) return;
  busy = true;
  at = Date.now();
  n++;
  ask()
    .then((list) => list && list.length && found(list))
    .catch((e) => console.warn('programs', e))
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
