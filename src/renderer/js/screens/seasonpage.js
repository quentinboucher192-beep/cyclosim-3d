// Clan against clan: the season of the month, its ranking, and the segments where my
// clan has a time. (How it is counted: serveur/src/season.js)
import { esc } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { crest } from '../ui/crest.js';
import { dateFormat, fmtNum, fmtTime } from '../ui/format.js';
import * as group from '../cloud/group.js';
import { act, clanForm, plural } from './clanpage.js';

const long = dateFormat({ month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = (m) => long(new Date(`${m}-15T12:00:00Z`));
const daysLeft = (m) => {
  const [y, k] = m.split('-').map(Number);
  return Math.max(1, Math.ceil((Date.UTC(y, k, 1) - Date.now()) / 864e5));
};
const place = (n) => (n === 1 ? '1er' : `${fmtNum(n)}e`);

export async function seasonPage(box, { link, live, again, go, openRoute }) {
  let asked = '';
  const c = link.clan, chief = link.me.rank === 'chief';
  const show = async () => {
    box.innerHTML = '<div class="spinner"></div>';
    const s = await group.call('GET', `season${asked ? `?month=${asked}` : ''}`);
    if (!live()) return;
    const now = s.month === s.now, months = [...new Set([s.now, ...s.months])];
    const row = (r) => `<tr class="${c && r.id === c.id ? 'mine' : ''}"><td class="num">${r.place}</td><td><div class="row gap center">${crest(r.look, 30)}<b>${esc(r.name)}</b><span class="cl-tag">${esc(r.tag)}</span></div></td><td class="num"><b>${fmtNum(r.points)}</b></td><td class="num">${fmtNum(r.held)}</td><td class="num">${fmtNum(r.riders)}</td></tr>`;
    const out = !c ? 'Pour marquer des points, entrez dans un clan ou créez le vôtre.' : c.kind === 'private' ? `« ${c.name} » est privé : il reste invisible, donc hors du classement. ${chief ? 'Choisissez « Public » ou « Sur demande » pour qu’il y entre.' : 'Son chef peut le rendre visible.'}` : '';
    box.innerHTML = `
      <section class="card gr-part">
        <div class="row between wrap gap"><div><h3>${icon('trophy', 18)} Saison ${/^[ao]/.test(monthName(s.month)) ? 'd’' : 'de '}${esc(monthName(s.month))}</h3>
          <p class="muted small">${now ? `Encore ${plural(daysLeft(s.month), 'jour')}. Tout repart de zéro le 1er du mois.` : 'Saison terminée.'}</p></div>
          ${months.length > 1 ? `<select class="input" id="ssMonth" aria-label="Saison">${months.map((m) => `<option value="${m}" ${m === s.month ? 'selected' : ''}>${esc(monthName(m))}</option>`).join('')}</select>` : ''}</div>
        ${out ? `<div class="notice">${icon('info', 18)}<span class="grow">${esc(out)}</span>${!c ? '<button class="btn sm" id="ssFind">Trouver un clan</button>' : chief ? '<button class="btn sm" id="ssEdit">Modifier</button>' : ''}</div>` : ''}
        ${s.rows.length ? `<table class="rec-table gr-rank ss-table"><thead><tr><th class="num">#</th><th>Clan</th><th class="num">Points</th><th class="num">Segments tenus</th><th class="num">Cyclistes</th></tr></thead><tbody>${s.rows.map(row).join('')}${s.mine && !s.rows.some((r) => r.id === s.mine.id) ? row(s.mine) : ''}</tbody></table>`
    : `<div class="empty">${now ? 'Aucun point pour l’instant : il faut deux clans sur un même segment.' : 'Aucun clan n’a marqué de points ce mois-là.'}</div>`}
        <p class="muted small ss-how">Sur chaque segment des parcours ouverts à tous, votre clan est représenté par son meilleur temps du mois : 5 points pour le premier clan, 3 pour le deuxième, 2 pour le troisième, 1 pour les suivants. Il faut au moins deux clans sur le segment. Un temps compte pour le clan où vous étiez en l’envoyant.</p>
      </section>
      ${s.segments.length ? `<section class="card gr-part"><h3>${icon('flag', 18)} Les segments de mon clan</h3><div class="list">${s.segments.map((x) => `<button class="list-row ss-seg" data-route="${esc(x.route)}" data-seg="${esc(x.segment)}"><div><b>${esc(x.name)}</b><div class="muted small">${esc(x.routeName)} · ${esc(x.rider)}, ${fmtTime(x.ms / 1000)}</div></div>
        <span class="badge ${x.clans > 1 && x.place === 1 ? '' : 'dim'}">${x.clans < 2 ? 'aucun autre clan' : `${place(x.place)} sur ${fmtNum(x.clans)} clans`}</span></button>`).join('')}</div></section>` : ''}`;
    const $ = (q) => box.querySelector(q);
    if ($('#ssMonth')) $('#ssMonth').onchange = (e) => {
      asked = e.target.value;
      show().catch((x) => live() && (box.innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(x.message)}</span></div>`));
    };
    act($('#ssFind'), () => go('clans'));
    act($('#ssEdit'), () => clanForm(c, { onDone: again }));
    box.querySelectorAll('.ss-seg').forEach((b) => act(b, () => openRoute(b.dataset.route, b.dataset.seg)));
  };
  await show();
}
