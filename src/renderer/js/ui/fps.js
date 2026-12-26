// The pictures drawn each second, in a corner of the ride: over the last second,
// and the longest one when a picture stayed on the screen (a jerk).
export function fpsMeter(box, num, jerk, shown) {
  let n = 0, from = 0, last = 0, worst = 0, until = 0, text = '', cls = null;
  return (t) => {
    const wait = last ? t - last : 0;
    last = t;
    if (!from) from = t;
    n++;
    if (wait > worst) worst = wait;
    if (t - from < 1000) return;
    const on = shown();
    if (box.hidden === on) box.hidden = !on;
    if (on) {
      const fps = Math.round((n * 1000) / (t - from)), c = fps >= 50 ? '' : fps >= 30 ? 'mid' : 'low';
      num.textContent = fps;
      if (c !== cls) box.className = 'glass hud-fps ' + (cls = c);
      // (much longer than the others: seen as a jerk; it stays 4 seconds)
      if (worst > 90 && worst > (2.5 * (t - from)) / n) {
        text = `à-coup ${(worst / 1000).toFixed(worst < 1000 ? 2 : 1).replace('.', ',')} s`;
        until = t + 4000;
      } else if (t > until) text = '';
      if (jerk.textContent !== text) jerk.textContent = text;
    }
    n = 0;
    from = t;
    worst = 0;
  };
}
