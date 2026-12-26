// « Mon clan voit mes sorties »: the choice in « Profil », figure by figure, with what
// the clan will read, and the list of the rides that a member shows.
import { app } from '../ctx.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtNum } from '../ui/format.js';
import { zoneStrip } from '../ui/zonebars.js';
import { loadRideMetas } from '../stats/records.js';
import * as group from '../cloud/group.js';
import { choose, chosen, day, FIGURES, showable, statsOf } from '../cloud/shown.js';

const dayText = dateFormat({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const SAY = {
  km: (v) => `${fmtNum(v, 1)} km`, sec: (v) => fmtDuration(v), up: (v) => `${fmtNum(v)} m D+`, kmh: (v) => `${fmtNum(v, 1)} km/h`,
  watts: (v) => `${fmtNum(v)} W`, np: (v) => `NP ${fmtNum(v)} W`, wkg: (v) => `${fmtNum(v, 2)} W/kg`, max: (v) => `max ${fmtNum(v)} W`,
  kj: (v) => `${fmtNum(v)} kJ`, hr: (v) => `${fmtNum(v)} bpm`, prs: (v) => `${fmtNum(v)} record${v > 1 ? 's' : ''}`,
};
// A ride as the clan reads it: { day, km, … }
const line = (r) => `<div class="cw-ride"><div class="cw-top"><b>${esc(dayText(`${r.day}T12:00:00`))}</b>${typeof r.name === 'string' ? `<span class="muted">${esc(r.name)}</span>` : ''}</div>
  <div class="cw-figs">${Object.keys(SAY).filter((k) => Number.isFinite(r[k])).map((k) => `<span>${esc(SAY[k](r[k]))}</span>`).join('') || '<span class="muted">sans chiffres</span>'}</div>${Array.isArray(r.zones) ? zoneStrip(r.zones.slice(0, 7).map((z) => +z || 0)) : ''}</div>`;

// ------------------------------------------------------------ in « Profil » --
export async function mountClanShow(box, live) {
  const head = `<h3>${icon('users')} Mon clan voit mes sorties</h3>`;
  const link = await group.where().catch(() => null);
  if (!live()) return;
  const to = (text) => {
    box.innerHTML = `${head}<p class="muted">${text}</p><div><button class="btn" id="cwGo">${icon('users', 15)} Voir les clans</button></div>`;
    box.querySelector('#cwGo').onclick = () => app.navigate('friends');
  };
  if (!link || !link.joined) return to('Rejoignez un clan pour montrer vos sorties à ses membres, avec les chiffres de votre choix.');
  box.innerHTML = `${head}<div class="spinner"></div>`;
  let clan, all;
  try {
    [{ clan }, all] = await Promise.all([group.call('GET', 'me'), loadRideMetas()]);
  } catch (e) {
    if (live()) box.innerHTML = `${head}<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`;
    return;
  }
  if (!live()) return;
  if (!clan) return to('Vous n’êtes dans aucun clan pour l’instant : vos sorties ne sont visibles que par vous.');
  const was = chosen(), other = was.on && was.clan !== clan.id, now = { on: was.on && !other, keys: new Set(was.keys), old: !was.since }, saved = () => JSON.stringify([was.on && !other, [...was.keys].sort(), !was.since]);
  box.innerHTML = `${head}
    ${other ? `<div class="notice warn">${icon('info', 18)}<span>Vous avez changé de clan : vos sorties ne sont plus montrées. Réactivez pour « ${esc(clan.name)} ».</span></div>` : ''}
    <label class="check"><input type="checkbox" id="cwOn" ${now.on ? 'checked' : ''}><span><b>Montrer mes sorties à « ${esc(clan.name)} »</b><small>À ses membres seulement. L’heure et le tracé ne sont jamais envoyés.</small></span></label>
    <div id="cwMore"><div class="cw-what" role="group" aria-label="Statistiques montrées">${FIGURES.map(([k, name]) => `<label class="check"><input type="checkbox" data-k="${k}" ${now.keys.has(k) ? 'checked' : ''}><span>${name}</span></label>`).join('')}</div>
      <label class="check"><input type="checkbox" id="cwOld" ${now.old ? 'checked' : ''}><span>Aussi mes sorties déjà faites</span></label>
      <p class="muted small" id="cwWarn"></p>
      <div class="cw-see"><span class="muted small">Votre clan verra :</span><div id="cwSee"></div></div></div>
    <div class="row gap center"><button class="btn primary" id="cwSave">Enregistrer</button><span class="muted small" id="cwSay" role="status"></span></div>
    <p class="muted small">Décocher un chiffre l’efface du serveur. Les sorties importées de Strava et celles du simulateur ne sont pas montrées.</p>`;
  const $ = (s) => box.querySelector(s), last = showable(all)[0];
  const paint = () => {
    const keys = FIGURES.map((f) => f[0]).filter((k) => now.keys.has(k)), changed = JSON.stringify([now.on, [...keys].sort(), now.old]) !== saved();
    $('#cwMore').hidden = !now.on;
    $('#cwWarn').textContent = [now.keys.has('wkg') && (now.keys.has('watts')) ? 'Avec les watts et les W/kg, on peut calculer votre poids.' : '', now.keys.has('hr') ? 'La fréquence cardiaque est une donnée de santé.' : ''].filter(Boolean).join(' ');
    $('#cwWarn').hidden = !$('#cwWarn').textContent;
    $('#cwSee').innerHTML = last ? line({ day: day(last.createdAt), ...statsOf(last, keys) }) : '<span class="muted small">Votre première sortie, dès qu’elle sera faite.</span>';
    $('#cwSave').disabled = !changed;
  };
  $('#cwOn').onchange = (e) => {
    now.on = e.target.checked;
    paint();
  };
  $('#cwOld').onchange = (e) => {
    now.old = e.target.checked;
    paint();
  };
  box.querySelectorAll('[data-k]').forEach((el) => (el.onchange = () => {
    if (el.checked) now.keys.add(el.dataset.k);
    else now.keys.delete(el.dataset.k);
    paint();
  }));
  $('#cwSave').onclick = async () => {
    $('#cwSave').disabled = true;
    $('#cwSay').textContent = now.on ? 'Envoi…' : 'Effacement…';
    try {
      await choose({ on: now.on, keys: FIGURES.map((f) => f[0]).filter((k) => now.keys.has(k)), since: now.old ? null : was.since || day(Date.now()) });
      toast(now.on ? 'Votre clan voit vos sorties, avec ces chiffres seulement.' : 'Vos sorties ne sont plus visibles : elles sont effacées du serveur.', 'ok', 6000);
      if (live()) void mountClanShow(box, live);
    } catch (e) {
      toast(e.message, 'error', 8000);
      if (live() && box.contains($('#cwSave'))) {
        $('#cwSay').textContent = '';
        paint();
      }
    }
  };
  paint();
}

// ------------------------------------------------------------- in the clan --
export async function openShownRides(who) {
  const m = modal({ title: who.me ? 'Mes sorties, vues par le clan' : `Les sorties de ${who.name}`, wide: true, content: '<div class="cw-list"><div class="spinner"></div></div><div class="cw-more"></div>' });
  const list = m.body.querySelector('.cw-list'), foot = m.body.querySelector('.cw-more');
  let page = 0;
  const load = async () => {
    try {
      const r = await group.call('GET', `rides/${who.id}?page=${page}`), html = r.rides.map(line).join('');
      if (page) list.insertAdjacentHTML('beforeend', html);
      else list.innerHTML = html || '<div class="empty">Aucune sortie montrée pour l’instant.</div>';
      foot.innerHTML = r.more ? '<button class="btn">Voir les précédentes</button>' : '';
      if (r.more) foot.firstElementChild.onclick = (e) => {
        e.target.disabled = true;
        page++;
        void load();
      };
    } catch (e) {
      if (page) page--;
      foot.innerHTML = '';
      if (list.querySelector('.spinner')) list.innerHTML = '';
      list.insertAdjacentHTML('beforeend', `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`);
    }
  };
  await load();
}
