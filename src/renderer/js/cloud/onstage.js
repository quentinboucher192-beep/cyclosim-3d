// « Mon clan peut me regarder »: my ride, live, for my clan alone (js/screens/watch.js).
// Nothing leaves before it is asked for, for one clan at a time; the ends of the route
// stay on this computer, and only the figures that are ticked go out. Whatever goes
// wrong here, the ride never knows.
import { state, riderLook } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { cheers } from '../ui/cheers.js';
import { packPoints } from './pack.js';
import { maskEnds, lengths, thin } from './mask.js';
import { openStand } from './standlink.js';
import * as group from './group.js';

const EVERY = 1000, STILL = 120000; // ms between two places; between two « I still ride »
const HIDE = [[0, 'Rien : tout le parcours'], [200, 'Environ 200 m'], [500, 'Environ 500 m'], [1000, 'Environ 1 km'], [2000, 'Environ 2 km']];

// What is chosen: { on, clan, watts, hr, hide (m around both ends of my own routes) }
export function stage() {
  const v = group.consent().live;
  return { on: false, clan: null, watts: true, hr: false, hide: 500, ...(v && typeof v === 'object' ? v : {}) };
}
const save = async (v) => {
  group.consent().live = v;
  await state.save();
};

// The choice of the rider, in a window. -> true when something was saved
export async function openStage() {
  const { clan } = await group.renew();
  if (!clan) return toast('Rejoignez d’abord un clan.', 'info', 5000), false;
  const was = stage(), on = was.on && was.clan === clan.id;
  return new Promise((done) => {
    let saved = false;
    const m = modal({
      title: 'Me laisser regarder',
      onClose: () => done(saved),
      content: `<div class="live-ask">
        <label class="check"><input type="checkbox" id="stOn" ${on ? 'checked' : ''}><span><b>« ${esc(clan.name)} » peut me regarder rouler</b><small>Pendant vos sorties, les membres vous voient en 3D et vous envoient des emojis.</small></span></label>
        <div id="stMore">
          <label class="check"><input type="checkbox" id="stW" ${was.watts ? 'checked' : ''}><span>Montrer mes watts</span></label>
          <label class="check"><input type="checkbox" id="stH" ${was.hr ? 'checked' : ''}><span>Montrer ma fréquence cardiaque <small>C’est une donnée de santé.</small></span></label>
          <label>Cacher autour du départ et de l’arrivée de mes parcours<select class="input" id="stHide">${HIDE.map(([v, t]) => `<option value="${v}"${v === was.hide ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
          <p class="muted small">Votre clan reçoit aussi le nom et le tracé du parcours, votre vitesse, votre cadence et l’allure de votre cycliste. Le tracé est effacé du serveur à la fin de la sortie, le reste n’est jamais gardé.</p>
        </div>
        <div class="row end gap"><button class="btn ghost" id="stNo">Annuler</button><button class="btn primary" id="stGo">Enregistrer</button></div></div>`,
    });
    const $ = (s) => m.body.querySelector(s), paint = () => ($('#stMore').hidden = !$('#stOn').checked);
    $('#stOn').onchange = paint;
    $('#stNo').onclick = () => m.close();
    $('#stGo').onclick = async () => {
      const yes = $('#stOn').checked;
      await save({ on: yes, clan: yes ? clan.id : null, watts: $('#stW').checked, hr: $('#stH').checked, hide: +$('#stHide').value });
      saved = true;
      toast(yes ? 'Votre clan pourra vous regarder à la prochaine sortie.' : 'Personne ne peut plus vous regarder.', 'ok', 5000);
      m.close();
    };
    paint();
  });
}

// Is it on, here and now? -> { clan } to propose it, with on; null: no clan
export async function stageNow() {
  const link = await group.where();
  if (!link.joined) return null;
  const clan = link.clan !== undefined ? link.clan : (await group.renew()).clan, s = stage();
  return clan ? { clan, on: s.on && s.clan === clan.id } : null;
}

// Why this route cannot be shown, or null
export const notShown = (doc) => (doc.source === 'strava' ? 'Cet itinéraire vient de Strava : Strava ne permet pas de le montrer à d’autres.' : null);

// hud: the figures over the 3D of the ride. now(): { state: 0 to 3 }. -> { end() }
export function goLive({ hud, doc, route, path, session, sim, now }) {
  let stand = null, over = false, eyes = [], sent = 0, last = -1, timer = 0, still = 0, shown = null, mute = false;
  const pop = cheers(hud), loc = {}, badge = document.createElement('button');
  badge.className = 'glass eyes';
  badge.hidden = true;
  hud.append(badge);
  const paint = () => {
    badge.hidden = !eyes.length;
    badge.innerHTML = `${icon('eye', 16)} <b>${eyes.length}</b>${mute ? '<small>emojis coupés</small>' : ''}`;
    badge.title = `${eyes.map((e) => e[0]).join(', ')} ${eyes.length > 1 ? 'vous regardent' : 'vous regarde'}. Cliquez pour ${mute ? 'revoir' : 'couper'} les emojis.`;
  };
  badge.onclick = () => {
    mute = !mute;
    badge.blur();
    paint();
  };

  function put() {
    if (!stand || !stand.connected || !eyes.length) return;
    const st = now(), t = performance.now();
    if (st === last && t - sent < EVERY) return;
    [sent, last] = [t, st];
    const c = stage(), q = path.locate(session.s, loc), d = q.d * shown.k - shown.from, run = st === 1;
    const hidden = d < -5 || d > shown.long + 5;
    stand.say({
      p: [Math.round(Math.max(0, Math.min(shown.long, d)) * 10) / 10, run ? Math.round(Math.min(45, session.speed) * 100) / 100 : 0, run ? Math.round(Math.min(250, session.cadence || 0)) : 0, st, c.watts ? Math.round(Math.max(0, Math.min(3000, session.power3s || 0))) : null, c.hr && session.hr >= 20 && session.hr <= 260 ? Math.round(session.hr) : null],
      m: Math.round(session.s), sec: Math.round(session.elapsed), h: (hidden ? 1 : 0) + (q.dir < 0 ? 2 : 0),
    });
  }
  const news = (e) => {
    const m = e.detail;
    if (m.eyes) {
      const more = m.eyes.find((x) => !eyes.some((y) => y[0] === x[0]));
      eyes = m.eyes;
      paint();
      if (more) {
        last = -1; // (they see something at once)
        put();
        if (!mute) toast(`${more[0]} vous regarde rouler.`, 'info', 4000);
      }
    }
    if (m.e && !mute) pop(...m.e);
  };
  async function open() {
    const c = stage(), link = await group.where();
    if (!c.on || !link.joined) return;
    const why = notShown(doc);
    if (why) return void toast(`${why} Votre clan ne vous verra pas cette fois.`, 'info', 8000);
    const { me, clan } = await group.call('GET', 'me');
    if (!clan || clan.id !== c.clan) return; // (another clan: it has to be asked for again)
    // (a great climb, a route of somebody else, the kilometre before a segment: nobody's home)
    const own = !['classic', 'demo', 'friend'].includes(doc.source) && !doc.lead, cut = maskEnds(doc.points, own ? c.hide : 0);
    if (!cut) return void toast('Ce parcours est trop court pour cacher ses bouts : votre clan ne vous verra pas cette fois.', 'info', 8000);
    const all = lengths(doc.points).pop(), points = thin(cut.points);
    shown = { from: cut.from, long: cut.to - cut.from, k: all / route.length };
    const card = { name: doc.name.slice(0, 80), points: packPoints(points), look: { ...riderLook(), back: path.mode === 'outback', sim: !!sim } };
    await group.call('POST', 'live', card);
    if (over) return void group.call('DELETE', 'live').catch(() => {});
    stand = await openStand(me.id, true);
    if (over) return stop();
    stand.on.addEventListener('news', news);
    stand.on.addEventListener('link', (e) => {
      if (e.detail) last = -1;
      else (eyes = []), paint();
    });
    stand.on.addEventListener('end', () => {
      eyes = [];
      paint();
    });
    timer = setInterval(put, 250);
    still = setInterval(() => {
      group.call('POST', `live/${me.id}/still`, {}).then((r) => r.on || over || group.call('POST', 'live', card)).catch(() => {});
    }, STILL);
  }
  function stop() {
    if (stand) {
      stand.say({ bye: 1 });
      stand.close();
    }
    stand = null;
    void group.call('DELETE', 'live').catch(() => {}); // (else the server forgets it by itself)
  }
  const opened = open().catch((e) => console.warn('live', e.message));
  const live = {
    opened,
    get eyes() {
      return eyes;
    },
    get stand() {
      return stand;
    },
    // where I really am on the road that is shown (tests)
    get place() {
      return shown && path.locate(session.s, {}).d * shown.k - shown.from;
    },
    end() {
      if (over) return;
      over = true;
      clearInterval(timer);
      clearInterval(still);
      badge.remove();
      if (stand) stop();
      if (window.__cycloLive === live) delete window.__cycloLive;
    },
  };
  window.__cycloLive = live; // inspected by the automated tests
  return live;
}
