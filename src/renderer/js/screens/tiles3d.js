// « Tuiles 3D »: the place taken by the relief and the photos, the tiles that several
// routes share, those of each route, and what would be lost without them.
import { esc, modal, toast } from '../ui/dom.js';
import { api } from '../api.js';
import { fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';
import { holdDownloads } from '../views/manager.js';
import { bytesOf, hurt, readUse, sharedZones, takeAway, Tiles } from '../world/tileuse.js';
import { fmtMB } from './reliefui.js';

const s = (n) => (n > 1 ? 's' : ''), pct = (v) => Math.max(1, Math.round(100 * v));
const PAGES = [['shared', 'Tuiles partagées'], ['routes', 'Par parcours'], ['rest', 'Sans parcours']];

// What a route loses -> { level: 2 its scenery, 1 a part of it, 0 next to nothing; text }
export function lossOf({ now, then }) {
  if (!then.dem) return { level: 2, text: 'Perd son décor réel : il se roule dans un décor généré.' };
  const less = [];
  if (now.img && !then.img) less.push('perd les photos du sol');
  else if (now.sharp - then.sharp > 0.005) less.push(`sol moins net sur environ ${pct(now.sharp - then.sharp)} % du tracé`);
  if (now.far - then.far > 0.005) less.push('montagnes au loin incomplètes');
  return less.length ? { level: 1, text: `Garde son relief, mais ${less.join(', ')}.` } : { level: 0, text: 'Presque rien ne change.' };
}
const lossRow = (h) => {
  const { level, text } = lossOf(h);
  return `<div class="ti-loss l${level}"><b>${esc(h.route.name)}</b><span>${text}</span><small>${fmtMB(h.bytes)} à reprendre pour tout retrouver</small></div>`;
};
export const lossList = (list) => (list.length ? `<div class="ti-losses">${list.map(lossRow).join('')}</div>` : '<p class="muted small">Aucun parcours n’est concerné.</p>');

// The last word before they go. -> true when they are gone
function ask(use, gone, title) {
  const list = hurt(use, gone), bytes = bytesOf(use, gone);
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title,
      onClose: () => resolve(done),
      content: `<div class="ti-gain">${icon('trash', 20)}<div><b>${fmtMB(bytes)} gagnés</b><span class="muted small">${fmtNum(gone.size)} tuile${s(gone.size)} supprimée${s(gone.size)} de l’ordinateur</span></div></div>
        ${list.length ? `<h4>${list.length > 1 ? `Conséquences sur ${list.length} parcours` : 'Conséquence sur le parcours'}</h4>${lossList(list)}` : ''}
        <p class="muted small">Les parcours, leurs altitudes et vos sorties restent. Les replays et les vidéos des sorties faites à ces endroits perdent le même décor. Tout peut se télécharger de nouveau depuis la fiche d’un parcours.</p>
        <div class="row end gap" style="margin-top:14px"><button class="btn ghost" data-no>Annuler</button><button class="btn danger" data-yes>${icon('trash', 15)} Supprimer ${fmtMB(bytes)}</button></div>`,
    });
    m.body.querySelector('[data-no]').onclick = () => m.close();
    m.body.querySelector('[data-yes]').onclick = async (e) => {
      const b = e.currentTarget, go = holdDownloads();
      b.disabled = true;
      b.textContent = 'Suppression…';
      try {
        const got = await takeAway(use, gone);
        done = true;
        toast(`${fmtMB(got.bytes)} libérés.${got.left ? ` ${got.left} tuile${s(got.left)} encore utilisée${s(got.left)} n’${got.left > 1 ? 'ont' : 'a'} pas pu être supprimée${s(got.left)}.` : ''}`, got.left ? 'warn' : 'ok', 6000);
      } catch (err) {
        toast(`Suppression impossible : ${err.message}`, 'error', 7000);
      } finally {
        go();
      }
      m.close();
    };
  });
}

/** From the sheet of a route: only its own tiles, or all those it uses. onDone(true) when some are gone */
export async function openTileRemoval(id, onDone = () => {}, had = null) {
  let left = false;
  const m = modal({ title: 'Supprimer les tuiles 3D', onClose: () => (left = true), content: '<div class="progress"><div class="bar"></div></div><p class="muted small">Mesure des tuiles…</p>' });
  const use = had || (await readUse((p) => !left && (m.body.querySelector('.bar').style.width = `${100 * p}%`), () => left));
  if (left || !use) return onDone(false);
  const r = use.routes.find((q) => q.id === id);
  if (!r) {
    m.body.innerHTML = '<p>Ce parcours n’a pas de relief réel complet sur l’ordinateur. Ce qui reste d’un téléchargement interrompu est dans l’onglet « Tuiles 3D », « Sans parcours ».</p>';
    return onDone(false);
  }
  const all = new Tiles().join(r.own).join(r.common), others = hurt(use, r.common).filter((h) => h.route !== r), a = bytesOf(use, r.own), b = bytesOf(use, r.common);
  m.body.innerHTML = `<p>« <b>${esc(r.name)}</b> » utilise ${fmtMB(a + b)} de tuiles.</p>
    <label class="ti-way"><input type="radio" name="tiWay" value="own" ${r.own.size ? 'checked' : 'disabled'}><span><b>Seulement les siennes · ${fmtMB(a)}</b><small>${r.own.size ? `Les autres parcours ne perdent rien.${b ? ` ${fmtMB(b)} partagés restent.` : ''}` : 'Il n’en a aucune à lui seul.'}</small></span></label>
    ${r.common.size ? `<label class="ti-way"><input type="radio" name="tiWay" value="all" ${r.own.size ? '' : 'checked'}><span><b>Toutes, même les partagées · ${fmtMB(a + b)}</b><small>Aussi utilisées par ${others.length} autre${s(others.length)} parcours : ${esc(others.slice(0, 4).map((h) => h.route.name).join(', '))}${others.length > 4 ? '…' : ''}.</small></span></label>` : ''}
    <div class="row end gap" style="margin-top:14px"><button class="btn ghost" data-no>Annuler</button><button class="btn danger" data-yes>${icon('trash', 15)} Continuer</button></div>`;
  m.body.querySelector('[data-no]').onclick = () => (m.close(), onDone(false));
  m.body.querySelector('[data-yes]').onclick = async () => {
    const whole = m.body.querySelector('input:checked').value === 'all';
    m.close();
    onDone(await ask(use, whole ? all : r.own, whole ? 'Supprimer toutes ses tuiles ?' : 'Supprimer ses tuiles ?'));
  };
}

// ----------------------------------------------------------------- the tab ---
let visit = 0, page = 'shared';
export const dispose = () => void visit++;

export async function render(root) {
  const mine = ++visit, live = () => mine === visit;
  root.innerHTML = `<header class="page-head"><div><h1>Tuiles 3D</h1><p class="muted">Le relief et les photos aériennes gardés sur l’ordinateur, et la place à gagner.</p></div></header>
    <div id="tiBody"><div class="progress" style="max-width:420px"><div class="bar"></div></div><p class="muted small">Mesure des tuiles…</p></div>`;
  const box = root.querySelector('#tiBody');
  let use;
  try {
    use = await readUse((p) => live() && (box.querySelector('.bar').style.width = `${100 * p}%`), () => !live());
  } catch (e) {
    if (live()) box.innerHTML = `<div class="empty">Les tuiles n’ont pas pu être lues : ${esc(e.message)}</div>`;
    return;
  }
  if (!use || !live()) return;
  const zones = sharedZones(use), sum = (list) => list.reduce((n, z) => n + z.bytes, 0), total = [...use.disk.values()].reduce((n, m) => n + [...m.values()].reduce((a, b) => a + b, 0), 0);
  const rest = [['free', use.free, 'Restes', 'Anciens parcours, anciens tracés, téléchargements interrompus, images des fiches et vue satellite de « Carte GPX ». Les replays des sorties faites sur un parcours supprimé ou modifié peuvent encore s’en servir.'], ['map', use.map, 'Fond de carte', 'Le plan affiché dans « Carte GPX » : il revient tout seul quand vous regardez la carte.']]
    .filter(([, t]) => t.size).map(([id, tiles, name, text]) => ({ id, tiles, name, text, bytes: bytesOf(use, tiles) }));
  const again = () => live() && render(root);
  const counts = { shared: zones.length, routes: use.routes.length, rest: rest.length };
  box.innerHTML = `<div class="in-sums"><div><b>${fmtMB(total)}</b><span>sur l’ordinateur</span></div><div><b>${fmtMB(sum(zones))}</b><span>partagés entre parcours</span></div><div><b>${fmtMB(sum(rest))}</b><span>sans parcours</span></div></div>
    <div class="toolbar"><div class="seg" id="tiPages">${PAGES.map(([id, label]) => `<button data-v="${id}">${label}${counts[id] ? ` (${counts[id]})` : ''}</button>`).join('')}</div></div><div id="tiPage"></div>`;
  const P = box.querySelector('#tiPage');

  const shared = () => {
    if (!zones.length) {
      P.innerHTML = '<div class="empty">Aucune tuile partagée : vos parcours avec relief réel ne passent pas aux mêmes endroits.</div>';
      return;
    }
    const names = (z) => z.routes.map((r) => r.name);
    P.innerHTML = `<p class="muted">Chaque tuile est gardée une seule fois, même si plusieurs parcours s’en servent. Cochez des zones pour voir ce que leur suppression changerait.</p>
      <div class="ti-cols"><div><label class="check ti-all"><input type="checkbox"> Tout cocher</label><div class="ti-list">${zones.map((z, i) => `<label class="ti-zone"><input type="checkbox" data-i="${i}"><span><b data-name="${i}">${z.at ? `Zone ${i + 1}` : 'Montagnes et plaines au loin'}</b><small>${z.routes.length} parcours : ${esc(names(z).slice(0, 5).join(', '))}${z.routes.length > 5 ? ` et ${z.routes.length - 5} autre${s(z.routes.length - 5)}` : ''}</small></span><em>${fmtMB(z.bytes)}</em></label>`).join('')}</div></div>
      <aside class="ti-side card" id="tiSide"></aside></div>`;
    const side = P.querySelector('#tiSide'), boxes = [...P.querySelectorAll('[data-i]')], all = P.querySelector('.ti-all input');
    const picked = () => boxes.filter((b) => b.checked).map((b) => zones[+b.dataset.i]);
    const show = () => {
      const list = picked(), gone = list.reduce((t, z) => t.join(z.tiles), new Tiles());
      all.checked = list.length === zones.length;
      all.indeterminate = list.length > 0 && !all.checked;
      if (!list.length) {
        side.innerHTML = '<p class="muted">Aucune zone cochée.</p>';
        return;
      }
      const h = hurt(use, gone);
      side.innerHTML = `<h3>${fmtMB(bytesOf(use, gone))} à gagner</h3><p class="muted small">${list.length} zone${s(list.length)} · ${h.length} parcours concerné${s(h.length)}</p>${lossList(h)}<button class="btn danger" id="tiGo">${icon('trash', 15)} Supprimer</button>`;
      side.querySelector('#tiGo').onclick = async () => (await ask(use, gone, `Supprimer ${list.length > 1 ? `ces ${list.length} zones partagées` : 'cette zone partagée'} ?`)) && again();
    };
    boxes.forEach((b) => (b.onchange = show));
    all.onchange = () => {
      boxes.forEach((b) => (b.checked = all.checked));
      show();
    };
    show();
    // (the names of the communes come after)
    const placed = zones.map((z, i) => [z, i]).filter(([z]) => z.at);
    if (placed.some(([z]) => !z.name)) api.towns.at(placed.map(([z]) => z.at)).then((got) => got.forEach((t, k) => t && (placed[k][0].name = t[0]))).catch(() => {}).then(() => {
      if (live()) for (const [z, i] of placed) if (z.name && P.querySelector(`[data-name="${i}"]`)) P.querySelector(`[data-name="${i}"]`).textContent = `Autour de ${z.name}`;
    });
  };
  const routes = () => {
    const list = use.routes.map((r) => ({ r, own: bytesOf(use, r.own), common: bytesOf(use, r.common) })).sort((a, b) => b.own - a.own);
    P.innerHTML = list.length ? `<div class="ti-list">${list.map((q, i) => `<div class="ti-zone"><span><b>${esc(q.r.name)}</b><small>${fmtMB(q.own)} à lui seul${q.common ? ` · ${fmtMB(q.common)} partagés` : ''}</small></span><em>${fmtMB(q.own + q.common)}</em><button class="btn sm" data-r="${i}">${icon('trash', 14)} Supprimer…</button></div>`).join('')}</div>` : '<div class="empty">Aucun parcours n’a de relief réel sur l’ordinateur.</div>';
    P.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => void openTileRemoval(list[+b.dataset.r].r.id, (done) => done && again(), use)));
  };
  const others = () => {
    P.innerHTML = rest.length ? `<div class="ti-list">${rest.map((q, i) => `<div class="ti-zone"><span><b>${q.name}</b><small>${q.text}</small></span><em>${fmtMB(q.bytes)}</em><button class="btn sm" data-r="${i}">${icon('trash', 14)} Supprimer…</button></div>`).join('')}</div>` : '<div class="empty">Toutes les tuiles servent à un parcours.</div>';
    P.querySelectorAll('[data-r]').forEach((b) => (b.onclick = async () => (await ask(use, rest[+b.dataset.r].tiles, `Supprimer : ${rest[+b.dataset.r].name.toLowerCase()} ?`)) && again()));
  };
  const go = (id) => {
    page = id;
    box.querySelectorAll('#tiPages button').forEach((b) => b.classList.toggle('on', b.dataset.v === id));
    ({ shared, routes, rest: others })[id]();
  };
  box.querySelectorAll('#tiPages button').forEach((b) => (b.onclick = () => go(b.dataset.v)));
  go(page);
}
