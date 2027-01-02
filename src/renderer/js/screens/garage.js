// « Mon garage », in the profile: the parts of the bike, their wear, what was changed.
import { state } from '../state.js';
import { starter, tipOf, usedOf, wheels, wornBy } from '../stats/garage.js';
import { loadRideMetas } from '../stats/records.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum } from '../ui/format.js';

const WORD = { ok: 'Bon', mid: 'Bientôt', low: 'À vérifier' }, WHERE = { all: 'Dehors et sur home trainer', out: 'Dehors seulement', in: 'Sur home trainer seulement' };
const date = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
const sentOf = () => (state.settings.ftpPlan && state.settings.ftpPlan.sent) || [];

export async function mountGarage(el, rides) {
  const draw = async () => {
    const parts = state.settings.garage, now = new Date();
    if (!parts) {
      el.innerHTML = `<h3>${icon('bike')} Mon garage</h3><div class="row wrap gap center"><p class="muted grow ga-say">Chaîne, pneus, freins : le logiciel compte les kilomètres de chaque pièce, sur vos sorties d’ici et sur celles que vous envoyez, et prévient quand il est temps de regarder.</p><button class="btn primary" id="gaNew">${icon('plus', 14)} Créer mon garage</button></div>`;
      el.querySelector('#gaNew').onclick = () => put(starter(new Date()), 'Garage créé. Avec le crayon, indiquez les kilomètres déjà faits par chaque pièce.');
      return;
    }
    const list = wheels(rides, sentOf());
    el.innerHTML = `<div class="row between wrap gap"><h3>${icon('bike')} Mon garage</h3><button class="btn sm" id="gaAdd">${icon('plus', 13)} Ajouter une pièce</button></div>
      <div class="ga-list">${parts.map((p, i) => {
        const u = usedOf(p, list, now);
        return `<div class="ga-part ${u.tone}"><div class="ga-name"><b>${esc(p.name)}</b><span class="ga-word">${WORD[u.tone]}</span></div>
          <i><em style="width:${Math.min(100, Math.round(u.share * 100))}%"></em></i>
          <small class="muted">${p.days ? `${fmtNum(u.days)} jour${u.days > 1 ? 's' : ''} sur ${fmtNum(p.days)}` : `${fmtNum(u.km)} km sur ${fmtNum(p.km)}`} · ${p.base ? 'suivi ' : ''}depuis le ${date(new Date(p.since))}${u.tone === 'ok' ? '' : `<br>${esc(tipOf(p.id))}`}</small>
          <div class="ga-acts"><button class="btn sm" data-done="${i}">${icon('check', 13)} ${p.id === 'clean' || p.id === 'service' ? 'Fait' : 'Changé'}</button><button class="icon-btn" data-edit="${i}" title="Modifier">${icon('edit', 14)}</button></div></div>`;
      }).join('')}</div><p class="muted small">Durées de vie habituelles, à corriger selon votre matériel : la pluie, la montagne et l’entretien changent tout. Rien ne remplace un coup d’œil avant de partir.</p>`;
    el.querySelector('#gaAdd').onclick = () => edit(-1);
    el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => edit(+b.dataset.edit)));
    el.querySelectorAll('[data-done]').forEach((b) => (b.onclick = async () => {
      const p = parts[+b.dataset.done], u = usedOf(p, list, new Date());
      if (!(await confirmDialog(`Remettre « ${esc(p.name)} » à zéro ? ${p.days ? '' : `Elle a fait ${fmtNum(u.km)} km.`}`, { ok: 'Oui, c’est fait' }))) return;
      const past = [{ date: new Date().toISOString(), km: Math.round(u.km), days: u.days }, ...(p.past || [])].slice(0, 12);
      put(parts.map((q) => (q === p ? { ...p, since: new Date().toISOString(), base: 0, past } : q)), `${p.name} : le compteur repart de zéro.`);
    }));
  };
  const put = async (parts, say) => {
    state.settings.garage = parts;
    await state.save();
    if (say) toast(esc(say), 'ok', 7000);
    if (el.isConnected) draw();
  };
  function edit(i) {
    const parts = state.settings.garage, p = parts[i] || { id: `p${Date.now()}`, name: '', on: 'all', km: 5000, days: 0, since: new Date().toISOString(), base: 0 }, u = usedOf(p, wheels(rides, sentOf()), new Date()), was = Math.round(u.km);
    const m = modal({
      title: i < 0 ? 'Ajouter une pièce' : p.name,
      content: `<div class="form"><label>Nom<input class="input" id="gaName" maxlength="40" value="${esc(p.name)}"></label>
        ${p.days ? `<label>À refaire tous les (jours)<input class="input" type="number" min="7" max="3650" id="gaMax" value="${p.days}"></label><label>Fait le<input class="input" type="date" id="gaSince" max="${new Date().toISOString().slice(0, 10)}" value="${new Date(p.since).toISOString().slice(0, 10)}"></label>` : `<label>Durée de vie (km)<input class="input" type="number" min="50" max="100000" step="50" id="gaMax" value="${p.km}"></label><label>Kilomètres déjà faits<input class="input" type="number" min="0" max="100000" id="gaKm" value="${was}"></label><label>Elle s’use<select class="input" id="gaOn">${Object.entries(WHERE).map(([k, n]) => `<option value="${k}"${k === p.on ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`}</div>
        ${tipOf(p.id) ? `<p class="muted small">${esc(tipOf(p.id))}</p>` : ''}
        ${(p.past || []).length ? `<h4>Avant</h4><div class="list">${p.past.map((x) => `<div class="list-row"><span>${date(new Date(x.date))}</span><b>${p.days ? `${fmtNum(x.days)} jours` : `${fmtNum(x.km)} km`}</b></div>`).join('')}</div>` : ''}
        <div class="row gap end" style="margin-top:16px">${i < 0 ? '' : `<button class="btn danger" id="gaDel">${icon('trash', 14)} Retirer</button>`}<button class="btn primary" id="gaOk">Enregistrer</button></div>`,
    }), $ = (q) => m.body.querySelector(q), num = (q, lo, hi, or) => (Number.isFinite(parseFloat($(q).value)) ? Math.max(lo, Math.min(hi, parseFloat($(q).value))) : or);
    if (i >= 0) $('#gaDel').onclick = () => (m.close(), void put(parts.filter((q) => q !== p), `${p.name} : pièce retirée.`));
    $('#gaOk').onclick = () => {
      const q = { ...p, name: $('#gaName').value.trim() || p.name || 'Pièce' };
      if (p.days) {
        q.days = Math.round(num('#gaMax', 7, 3650, p.days));
        if (/^20\d\d-\d\d-\d\d$/.test($('#gaSince').value) && $('#gaSince').value !== new Date(p.since).toISOString().slice(0, 10)) q.since = new Date($('#gaSince').value + 'T12:00:00').toISOString();
      } else {
        q.km = Math.round(num('#gaMax', 50, 100000, p.km));
        q.on = $('#gaOn').value;
        // (what the rides count is kept: only the difference is added)
        const own = usedOf({ ...q, base: 0 }, wheels(rides, sentOf()), new Date()).km, now = num('#gaKm', 0, 100000, was);
        if (Math.round(now) !== was || i < 0) q.base = Math.round(now - own);
      }
      m.close();
      put(i < 0 ? [...parts, q] : parts.map((x) => (x === p ? q : x)));
    };
  }
  await draw();
}

// At the end of a ride: what is due for a look
export async function garageSays(meta) {
  if (!state.settings.garage || meta.sim) return;
  const rides = [...(await loadRideMetas()).filter((m) => m.id !== meta.id), meta];
  for (const p of wornBy(state.settings.garage, rides, sentOf(), meta.id, new Date())) toast(`${esc(p.name)} : ${fmtNum(p.km)} km atteints, à vérifier (Profil, « Mon garage »).`, 'warn', 12000);
}
