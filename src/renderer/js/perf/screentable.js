// The card « Les écrans du logiciel » of the tab "Performances logiciel": one
// line for each screen, the slowest first, and why under those that are slow.
import { esc, $, $$ } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { PACE, byVersion, screenRows, s } from './screenreport.js';

const SHOWN = 6; // lines before « Voir les autres »
let all = false;

const two = (main, more) => `<b>${main}</b>${more ? `<span class="muted small">${more}</span>` : ''}`;
const none = '<span class="muted" role="img" aria-label="pas encore mesuré">—</span>';
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

function line(r) {
  const smooth = r.defile.images >= 20, { ouvertures: n, abandons: left } = r;
  return `<tr${r.causes.length ? ' class="perf-has"' : ''}>
    <th scope="row" tabindex="-1">${esc(r.nom)}</th>
    <td><span class="badge score ${PACE[r.note].cls}">${PACE[r.note].nom}</span></td>
    <td class="num">${n + left.n || none}</td>
    <td class="num">${n ? two(s(r.fin.habituel), `pire ${s(r.fin.pire)}`) : left.n ? two(`plus de ${s(left.moyen)}`, 'quitté avant la fin') : none}</td>
    <td class="num">${r.clics.n ? two(s(r.clics.habituel), `pire ${s(r.clics.pire)}`) : none}</td>
    <td class="num">${smooth ? two(`${Math.floor((1 - r.defile.tard) * 100)} %`, `pire ${s(r.defile.pire)}`) : none}</td>
    <td class="num">${r.memoire ? `${fmtNum(r.memoire)} Mo` : none}</td>
  </tr>${r.causes.length ? `<tr class="perf-why"><td colspan="7">${r.causes.map((c) => `<p>${esc(c).replace(/ ([:;!?%»])/g, '\u00a0$1')}</p>`).join('')}</td></tr>` : ''}`;
}

// days: the documents kept; on: is the watch on; clear(): erases them
export function drawScreens(el, days, { on, clear }) {
  const v = byVersion(days)[0], rows = v ? screenRows(v.sum) : [];
  if (!rows.length) {
    el.innerHTML = `
      <h3>${icon('gauge')} Les écrans du logiciel</h3>
      <p class="muted">${on ? 'Rien de mesuré pour l’instant. Ouvrez quelques onglets : leurs temps s’afficheront ici, sans rien régler.' : 'Rien de mesuré : la surveillance est arrêtée.'}</p>`;
    return;
  }
  // (the slow ones are always in sight)
  const slow = rows.filter((r) => r.note).length, shown = all ? rows : rows.slice(0, Math.max(SHOWN, slow)), opened = rows.reduce((n, r) => n + r.ouvertures, 0);
  const quick = rows.length - slow, others = !quick ? '' : quick > 1 ? `, les ${quick} autres sont rapides` : ', l’autre est rapide';
  const verdict = slow ? `${slow > 1 ? `${slow} écrans sont lents ou un peu lents` : `Un écran est ${PACE[rows[0].note].nom.toLowerCase()}`}${others}.` : 'Tous les écrans ouverts sont rapides.';
  el.innerHTML = `
    <div class="row between gap"><h3>${icon('gauge')} Les écrans du logiciel</h3><button class="btn sm ghost" id="pfScreensClear">Effacer</button></div>
    <p>${verdict}${opened < 10 ? ' <span class="muted">Encore peu de mesures : cela peut changer.</span>' : ''}</p>
    <table class="rec-table perf-screens">
      <caption class="muted small">Mesurés tant que le logiciel est ouvert, ${v.jours > 1 ? `du ${day(v.du)} au ${day(v.au)}` : `le ${day(v.au)}`}, version ${esc(v.version)}. Du plus lent au plus rapide.</caption>
      <thead><tr><th scope="col">Écran</th><th scope="col">Verdict</th><th scope="col" class="num">Ouvertures</th><th scope="col" class="num">Temps d’ouverture</th><th scope="col" class="num">Réponse aux clics</th><th scope="col" class="num">Défilement</th><th scope="col" class="num">Mémoire</th></tr></thead>
      <tbody>${shown.map(line).join('')}</tbody>
    </table>
    ${shown.length < rows.length ? `<button class="btn sm ghost" id="pfScreensAll">Voir ${rows.length - shown.length > 1 ? `les ${rows.length - shown.length} autres` : 'le dernier'}</button>` : ''}
    <p class="muted small">Temps habituel, et le pire. Ouverture : du clic jusqu’à ce que tout soit affiché, sans compter la fermeture de l’écran d’avant. Réponse : du clic ou de la touche jusqu’à l’image suivante. Défilement : part des images arrivées à l’heure. Mémoire : celle de la page quand cet écran est ouvert.</p>`;
  const more = $('#pfScreensAll', el);
  if (more) more.onclick = () => {
    all = true;
    drawScreens(el, days, { on, clear });
    // (the button is gone: the keyboard goes on from the first new line)
    $$('tbody th', el)[shown.length].focus();
  };
  $('#pfScreensClear', el).onclick = clear;
}
