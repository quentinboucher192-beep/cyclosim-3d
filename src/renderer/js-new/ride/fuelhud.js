// The small panel of a long ride: « Mangez un peu », and what was taken so far.
import { Fuel, fuelSettings } from './fuel.js';
import { fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';

const ASK = { eat: ['Mangez un peu', 'Pensez à manger un peu.'], drink: ['Buvez quelques gorgées', 'Quelques gorgées d’eau.'], 'eat+drink': ['Mangez un peu et buvez', 'Pensez à manger un peu, et à boire.'] };
// say(text): the coach; back: the ride goes on after a crash
export function fuelHud({ root, S, session, path, workout, say }) {
  const set = fuelSettings(S), fuel = new Fuel(set, session.events), box = document.createElement('div');
  box.className = 'glass fuel';
  box.innerHTML = `<b></b><span class="muted small"></span><div class="row gap"><button class="btn sm" data-k="eat" title="Mangé (G)">${icon('check', 14)} Mangé</button><button class="btn sm" data-k="drink" title="Bu (B)">${icon('check', 14)} Bu</button></div>`;
  box.hidden = true;
  root.querySelector('.hud').appendChild(box);
  const head = box.querySelector('b'), line = box.querySelector('span');
  // how long it should last: the session, or the road left at the speed held so far
  const hours = () => {
    if (workout && session.workout && session.workout.total) return session.workout.total / 3600;
    const t = session.elapsed;
    return path.infinite || t < 600 || session.s < 1000 ? t / 3600 : (path.total * (t / session.s)) / 3600;
  };
  const done = (kind) => {
    session.events.push(fuel.take(kind, session.elapsed));
    draw(fuel.tick(session.elapsed, hours()));
    return kind === 'eat' ? `Mangé : ${fuel.portion} g` : 'Bu';
  };
  function draw(q) {
    const want = q.eat && q.drink ? 'eat+drink' : q.eat ? 'eat' : q.drink ? 'drink' : '';
    if (want) box.hidden = false;
    box.classList.toggle('due', !!want);
    head.textContent = want ? ASK[want][0] : 'Ravitaillement';
    const h = session.elapsed / 3600;
    line.textContent = `${fuel.g} g de glucides${fuel.g && h > 0.4 ? ` (${fmtNum(fuel.g / h)} g/h)` : ''} · ${fmtNum(fuel.ml / 1000, 1)} L`;
  }
  box.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    done(b.dataset.k);
    b.blur();
  };
  let at = -10;
  const onTick = () => {
    if (session.elapsed - at < 1 && session.elapsed >= at) return;
    at = session.elapsed;
    const q = fuel.tick(at, hours());
    draw(q);
    if (q.ask) say(ASK[q.ask][1]);
  };
  session.addEventListener('tick', onTick);
  if (fuel.g || fuel.ml) box.hidden = false;
  return { take: (kind) => ((box.hidden = false), done(kind)), on: () => fuel.per(hours()) > 0, hide: () => (box.hidden = true), destroy: () => session.removeEventListener('tick', onTick) };
}
