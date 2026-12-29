// "Performances logicielles" screen: how smooth the 3D was, ride by ride, what
// slowed it down, what the rider can do about it, and the file to send so that
// the rest gets corrected. Written for someone who knows nothing of computers:
// first the verdict and what to do, then the figures.
import { PACKED, refused, lightSince, forgetLosses } from '../world/losses.js';
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state, DEFAULT_SETTINGS } from '../state.js';
import { esc, $, $$, toast, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, fmtTime, dateFormat } from '../ui/format.js';
import { CAUSES, CHARGER, TAB, VERDICTS, advice, causeName, causesByLoss, fmtLong, fmtMs, holdsBack, lower, troubles, verdict } from '../perf/causes.js';
import { busyText, together } from '../perf/programs.js';
import { describe, isSoftware, warnings, QUALITES } from '../perf/machine.js';
import { PaceChart } from '../perf/chart.js';
import { buildReport, contents, contentsText, places, summaryLines, stretches, kindName, kindWords } from '../perf/report.js';
import { secretWords } from '../perf/clean.js';
import { cardString } from '../perf/gpu.js';
import { screenDays, clearScreens } from '../perf/pagewatch.js';
import { drawScreens, stackHtml } from '../perf/screentable.js';
import { SCREENS } from '../perf/screenreport.js';

export { TAB };

const LIST = 5, WORST = 6; // lines shown before « Voir les autres »

let metas = [], journal = { gels: [], erreurs: [] }, days = [], machine = null, card = '';
let picked = null, newest = null, doc = null, axis = 'temps', only = false, allRows = false, allWorst = false, allCauses = false;
// (only: the report holds nothing but the chosen ride; else everything)
let chart = null, visit = 0;
let who = null, asking = false; // what keeps the computer busy (perf.programs())

const many = (n, one, more = one + 's') => `${n} ${n > 1 ? more : one}`;
const day = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
const near = dateFormat({ day: 'numeric', month: 'short' });
const hour = dateFormat({ hour: '2-digit', minute: '2-digit' });
const kms = (m) => `${fmtNum(m / 1000, 1).replace(',0', '')} km`;
const dots = (list) => list.filter(Boolean).map((x) => `<span>${x}</span>`).join(''); // (in .perf-dots: a point between them)
const times = (n) => (n > 1 ? `${n} fois` : 'une fois');
const frozen = (ms) => (ms < 90000 ? fmtMs(ms) : fmtLong(ms / 1000));
const share = (v) => (v < 0.01 ? 'moins de 1 %' : `${Math.round(v * 100)} %`);
const badge = (m) => {
  const v = VERDICTS[verdict(m.bilan)];
  return `<span class="badge score ${v.cls}${v.nom.length > 20 ? ' long' : ''}">${v.nom}</span>`;
};
// French signs stay on the line of the word they belong to.
const put = (el, html) => (el.innerHTML = html.replace(/ ([:;!?%»])/g, '\u00a0$1').replace(/« /g, '«\u00a0'));

export function dispose() {
  visit++;
  if (chart) chart.dispose();
  chart = null;
}

export async function render(root) {
  dispose();
  const me = visit;
  put(root, `
    <header class="page-head perf-head">
      <div><h1>${TAB}</h1><p class="muted">La fluidité de la 3D, la rapidité de chaque écran, et ce qui les ralentit.</p></div>
      <label class="check"><input type="checkbox" id="pfWatch"> Surveiller en permanence</label>
    </header>
    <div id="pfOff"></div>
    <section class="card pad perf-pc" id="pfMachine"></section>
    <div class="perf-grid" id="pfGrid"><div class="spinner"></div></div>`);
  const box = $('#pfWatch', root);
  box.checked = watched();
  box.onchange = async () => {
    state.settings.perf = { ...state.settings.perf, watch: box.checked };
    drawOff(root);
    await state.save();
  };
  drawOff(root);
  drawMachine(root);
  // (a folder that cannot be read does not hide what is known of the computer)
  let trouble = '';
  const quiet = (p, none) => p.catch((e) => ((trouble = String((e && e.message) || e)), none));
  [metas, journal, days] = await Promise.all([quiet(api.perf.list(), []), quiet(api.perf.journal(), { gels: [], erreurs: [] }), quiet(screenDays(), [])]);
  if (me !== visit) return;
  if (trouble) toast('Les enregistrements ne peuvent pas être lus : ' + trouble, 'error', 8000);
  // (the choice stays, unless a ride or a replay was made since: that one)
  const last = metas.length ? metas[0].id : null;
  if (last !== newest || !metas.some((m) => m.id === picked)) picked = last;
  newest = last;
  drawGrid(root);
  drawDays(root);
  await pick(root, picked);
  // (the first answer of the graphics driver can take a few seconds)
  if (!machine) machine = await api.perf.machine();
  else machine = { ...(await api.perf.machine()), programmes: machine.programmes };
  if (!card) card = cardOf(machine);
  if (me !== visit) return;
  drawMachine(root);
  drawAdvice(root); // (it can come from what the computer is)
}

const watched = () => !state.settings.perf || state.settings.perf.watch !== false;

// The graphics card as the 3D world gets it. With a single one the main process
// knows its name; else a 3D canvas has to be made to know which one it is.
const cardOf = (m) => (m.rendu && m.cartes.filter((c) => c.vendeur !== 0x1414).length < 2 ? m.rendu : readCard());
function readCard() {
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { powerPreference: 'high-performance' });
  if (!gl) return '';
  const s = cardString(gl);
  const lose = gl.getExtension('WEBGL_lose_context');
  if (lose) lose.loseContext();
  return s;
}

function drawOff(root) {
  put($('#pfOff', root), watched() ? '' : `<div class="notice">${icon('info')}<div>La surveillance est arrêtée : ni les écrans ni vos prochaines sorties ne seront mesurés.</div></div>`);
}

// ------------------------------------------------------- the computer ---
function drawMachine(root) {
  const el = $('#pfMachine', root), S = state.settings;
  const cells = machine ? describe(machine, card, S) : ['Carte graphique', 'Processeur', 'Mémoire', 'Écran', 'Qualité 3D', 'Version'].map((label) => ({ label }));
  put(el, `
    <h3>${icon('gear')} Votre ordinateur</h3>
    <div class="perf-machine">${cells.map((d) => (d.value ? `<div><label>${d.label}</label><b title="${esc(d.value)}">${esc(d.value)}</b>${d.more ? `<span class="muted small">${esc(d.more)}</span>` : ''}</div>` : `<div><label>${d.label}</label><b class="muted">…</b></div>`)).join('')}</div>
    ${machine ? warnings(machine, card, S).map((w) => `
      <div class="notice ${w.level === 'warn' ? 'warn' : ''}">${icon('info')}<div><b>${esc(w.title)}</b><p>${esc(w.text)}</p><p>${esc(w.todo)}</p>${w.act === 'settings' ? '<button class="btn sm" data-go="settings">Ouvrir les Réglages</button>' : w.act === 'restart' ? '<button class="btn sm primary" data-restart>Relancer CycloSim</button>' : ''}</div></div>`).join('') : ''}
    ${held()}
    ${machine && machine.plateforme === 'win32' ? '<div class="perf-who" id="pfWho"></div>' : ''}`);
  links(el);
  drawWho(root);
}

// What keeps it busy at this moment: on demand (Windows needs a few seconds).
function drawWho(root) {
  const el = $('#pfWho', root);
  if (!el) return;
  const list = who && who.programmes ? together(who.programmes).filter((p) => p.part >= 0.5 || p.mo >= 200).slice(0, 12) : [], others = list.reduce((s, p) => s + p.part, 0);
  put(el, `
    <div class="row gap wrap"><button class="btn sm" id="pfAsk"${asking ? ' disabled' : ''}>${icon('chart')} ${asking ? 'Mesure en cours…' : who ? 'Mesurer de nouveau' : 'Voir ce qui occupe l’ordinateur'}</button>
    <span class="muted small">${asking ? 'Windows met de quelques secondes à une minute pour répondre.' : who ? '' : 'Les programmes qui prennent le processeur et la mémoire en ce moment.'}</span></div>
    ${!who ? '' : who.raison ? `<p class="muted">Windows n’a pas répondu : ${esc(who.raison)}</p>` : `
    <p>Processeur occupé à <b>${fmtNum(who.charge)} %</b>, <b>${fmtNum(who.libre_mo / 1024, 1)} Go</b> de mémoire libre sur ${fmtNum(who.memoire_mo / 1024, 1)}. ${others >= 25 ? 'Fermez les programmes dont vous n’avez pas besoin avant de rouler.' : 'Les autres programmes laissent de la place à la 3D.'}</p>
    ${list.length ? `<table class="rec-table"><thead><tr><th>Programme</th><th class="num">Processeur</th><th class="num">Mémoire</th></tr></thead><tbody>${list.map((p) => `<tr title="${esc([...new Set(p.vrais)].join(', '))}"><td>${esc(p.nom)}</td><td class="num">${fmtNum(p.part, p.part < 10 ? 1 : 0)} %</td><td class="num">${p.mo ? `${fmtNum(p.mo)} Mo` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="muted small">CycloSim n’est pas compté. Cette liste est jointe au rapport que vous enregistrez.</p>`}`);
  $('#pfAsk', el).onclick = async () => {
    const me = visit;
    asking = true;
    drawWho(root);
    try {
      who = await api.perf.programs();
    } catch (e) {
      who = { raison: e.message };
    }
    asking = false;
    if (machine) machine.programmes = who;
    if (me === visit) drawWho(root);
  };
}

// ------------------------------------------ the screens of the application ---
function drawDays(root) {
  $('#pfGrid', root).insertAdjacentHTML('afterend', '<section class="card pad" id="pfScreens"></section>');
  drawScreens($('#pfScreens', root), days, {
    on: watched(),
    clear: async () => {
      if (!(await confirmDialog('Effacer les temps de tous les écrans ? Vos sorties et leurs mesures ne sont pas touchées.', { ok: 'Effacer', danger: true }))) return;
      await clearScreens();
      app.navigate('perf');
    },
  });
}

// What the graphics card did not hold (world/losses.js).
function held() {
  const all = [...refused()], out = all.filter((n) => n !== PACKED), light = lightSince();
  if (all.length && !out.length && !light) return `<div class="notice">${icon('info')}<div><b>Les images ne sont plus compressées</b>
    <p>Votre carte graphique a arrêté la 3D avec elles. Rien ne change à l’écran, mais le décor occupe plus de mémoire.</p>
    <button class="btn sm" data-whole>Réessayer</button></div></div>`;
  if (!out.length && !light) return '';
  return `<div class="notice">${icon('info')}<div><b>${out.length ? 'Une partie du décor est laissée de côté' : 'La 3D est allégée'}</b>
    <p>${out.length ? `Votre carte graphique a arrêté la 3D en dessinant : ${esc(out.join(', '))}. CycloSim dessine le reste.` : 'Votre carte graphique a arrêté la 3D : elle est dessinée en qualité basse.'}</p>
    <p>Envoyez le rapport : il dit ce qu’il faut corriger.</p>
    <button class="btn sm" data-whole>${out.length ? 'Réessayer avec tout le décor' : 'Revenir à la qualité choisie'}</button></div></div>`;
}

function links(el) {
  $$('[data-go]', el).forEach((b) => (b.onclick = () => app.navigate(b.dataset.go)));
  $$('[data-restart]', el).forEach((b) => (b.onclick = () => api.app.restart()));
  $$('[data-whole]', el).forEach((b) => (b.onclick = () => {
    forgetLosses();
    app.navigate('perf');
  }));
}

// --------------------------------------------- report, list, freezes ---
function drawGrid(root) {
  const grid = $('#pfGrid', root);
  grid.innerHTML = `
    <section class="card pad perf-report" id="pfReport"></section>
    <section class="card pad perf-sessions" id="pfList"></section>
    <div class="perf-detail" id="pfDetail"></div>
    <section class="card pad perf-freezes" id="pfFreezes"></section>`;
  grid.classList.toggle('none', !metas.length);
  drawReport(root);
  drawList(root);
  drawFreezes(root);
}

function drawReport(root) {
  const el = $('#pfReport', root), one = metas.find((m) => m.id === picked), open = !!$('details[open]', el), [this1, , , chosen] = kindWords(one);
  if (!one) only = false;
  const inside = contents(only ? [one] : metas, { ecrans: days, journal, seule: only }), none = !metas.length && !inside.onglets && !inside.autres_ecrans;
  put(el, `
    <h3>${icon('upload')} Rapport à envoyer</h3>
    <p>${none ? 'Rien n’est mesuré pour l’instant : le fichier ne contiendrait que la description de votre ordinateur et les erreurs de l’application.' : 'Quelque chose ralentit ? Joignez ce fichier à votre message : il montre au développeur ce qu’il doit corriger.'}</p>
    <button class="btn big${none ? '' : ' primary'}" id="pfSave">${icon('download')} ${only ? `Enregistrer ${this1} seulement` : 'Enregistrer le rapport complet'}</button>
    <p class="perf-inside" id="pfInside">${esc(contentsText(inside))}</p>
    ${one ? `<div class="seg" id="pfRange" role="group" aria-label="Contenu du rapport"><button data-v="toutes" class="${only ? '' : 'on'}" aria-pressed="${!only}" title="Toutes les sorties, tous les replays et tous les onglets">Tout</button><button data-v="une" class="${only ? 'on' : ''}" aria-pressed="${only}" title="Rien d’autre : ni les autres sorties, ni les onglets">Seulement ${chosen}</button></div>` : ''}
    <button class="btn" id="pfCopy">${icon('copy')} Copier le résumé</button>
    <p class="muted small">Aucune donnée personnelle. L’application n’envoie jamais rien d’elle-même : c’est à vous de transmettre le fichier.</p>
    <details class="perf-more"${open ? ' open' : ''}><summary>Ce que contient le fichier</summary>
      <p><b>Il contient :</b> la description de votre ordinateur (carte graphique, processeur, mémoire, écran, version de Windows), les réglages de la 3D, les programmes qui occupaient le processeur, les erreurs de l’application.</p>
      <p><b>${only ? `Pour ${chosen}` : 'Pour chaque sortie et chaque replay'} :</b> la date, la durée, la distance, la fluidité seconde par seconde, chaque ralentissement avec sa cause et les fonctions du logiciel qui étaient en cours, ce que l’application a allégé d’elle-même.</p>
      ${only ? '' : '<p><b>Pour chaque onglet et chaque fenêtre du logiciel :</b> les temps d’ouverture, de réponse aux clics et de défilement, la mémoire, les fonctions qui ont pris le temps, et les blocages avec les fonctions en cours.</p>'}
      <p><b>Il ne contient jamais :</b> votre nom, le nom de vos parcours et de vos sorties, les lieux, vos appareils, votre poids, votre puissance, votre fréquence cardiaque, les dossiers de votre ordinateur.</p>
    </details>`);
  $$('#pfRange button', el).forEach((b) => (b.onclick = () => {
    only = b.dataset.v === 'une';
    drawReport(root);
    $('#pfRange .on', el).focus();
  }));
  $('#pfSave', el).onclick = (e) => saveReport(e.currentTarget);
  $('#pfCopy', el).onclick = copySummary;
}

function drawList(root) {
  const el = $('#pfList', root);
  if (!metas.length) {
    put(el, `
      <div class="perf-none">${icon('gauge', 34)}
        <h2>Aucune sortie mesurée pour l’instant</h2>
        <p class="muted">Roulez en 3D ou regardez un replay : la fluidité de l’image et la cause de chaque ralentissement s’inscriront ici toutes seules.</p>
        <button class="btn primary" data-go="routes">${icon('bike')} Choisir un parcours</button>
      </div>`);
    links(el);
    return;
  }
  // (the chosen one stays in sight)
  const at = metas.findIndex((m) => m.id === picked), shown = allRows || at >= LIST ? metas : metas.slice(0, LIST);
  put(el, `
    <h3>${icon('clock')} Sorties et replays</h3>
    <div class="perf-rows">${shown.map((m) => {
      const b = m.bilan;
      return `<button class="perf-row${m.id === picked ? ' on' : ''}" data-id="${esc(m.id)}" aria-pressed="${m.id === picked}">
        <span class="perf-kind">${icon({ replay: 'film', apercu: 'eye' }[m.genre] || 'bike')}</span>
        <b>${kindName(m)} du ${near(m.debut)} à ${hour(m.debut)}</b>${badge(m)}
        <span class="muted small perf-dots">${dots([fmtLong(b.actif), `${fmtNum(b.moyenne)} images/s`, many(b.ralentissements, 'ralentissement')])}</span>
      </button>`;
    }).join('')}</div>
    <div class="row gap">${shown.length < metas.length ? `<button class="btn sm" id="pfAll">Voir ${metas.length - shown.length > 1 ? `les ${metas.length - shown.length} autres` : 'l’autre'}</button>` : ''}<button class="btn sm ghost" id="pfClear">Tout effacer</button></div>
    <p class="muted small">Seules les 20 dernières mesures sont gardées.</p>`);
  $$('.perf-row', el).forEach((r) => (r.onclick = () => pick(root, r.dataset.id)));
  const all = $('#pfAll', el);
  if (all) all.onclick = () => {
    allRows = true;
    drawList(root);
  };
  $('#pfClear', el).onclick = async () => {
    if (!(await confirmDialog(`Effacer toutes les mesures de fluidité et le relevé des blocages\u00a0? Vos sorties ne sont pas touchées.`, { ok: 'Tout effacer', danger: true }))) return;
    for (const m of metas) await api.perf.remove(m.id);
    await api.perf.clearJournal();
    app.navigate('perf');
  };
}

function drawFreezes(root) {
  const el = $('#pfFreezes', root), by = {};
  for (const g of journal.gels) {
    const o = (by[g.ecran] = by[g.ecran] || { n: 0, worst: 0 });
    o.n++;
    o.worst = Math.max(o.worst, g.ms);
  }
  const rows = Object.entries(by).sort((a, b) => b[1].worst - a[1].worst).slice(0, 6), errors = journal.erreurs.length;
  el.hidden = !rows.length && !errors;
  if (el.hidden) return;
  put(el, `
    <h3>${icon('info')} En dehors de la 3D</h3>
    ${rows.length ? `<p class="muted small">Les écrans restés bloqués plus de 0,2 seconde :</p>
    <table class="rec-table"><thead><tr><th>Écran</th><th class="num">Blocages</th><th class="num">Le plus long</th></tr></thead>
    <tbody>${rows.map(([k, o]) => `<tr><td>${esc(SCREENS[k] || k)}</td><td class="num">${o.n}</td><td class="num">${fmtMs(o.worst)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${errors ? `<p class="muted small">${errors > 1 ? `${errors} erreurs de l’application ont été notées : elles sont` : 'Une erreur de l’application a été notée : elle est'} dans le rapport.</p>` : ''}`);
}

// ------------------------------------------------- one session ----------
async function pick(root, id) {
  picked = id;
  doc = null;
  allWorst = allCauses = false;
  if (!id) return;
  const me = visit;
  $$('.perf-row', root).forEach((r) => {
    r.classList.toggle('on', r.dataset.id === id);
    r.setAttribute('aria-pressed', String(r.dataset.id === id));
  });
  drawReport(root); // (« la sortie choisie », « le replay choisi »)
  const d = await api.perf.get(id).catch(() => null);
  if (me !== visit || picked !== id) return;
  doc = d;
  drawDetail(root);
}

// What the verdict means here.
function verdictText(m) {
  const b = m.bilan, n = b.ralentissements, v = verdict(b), min = b.actif / 60, long = Math.max(b.plus_long || 0, b.pire);
  if (v === 'court') return 'Il faut au moins 15 secondes de 3D pour donner un avis.';
  if (v === 'fluide') {
    // (one of 0.9 s can be told here, when it is made of many small ones)
    const light = long < 400;
    return n ? `La 3D a suivi du début à la fin. ${n > 1 ? `Les ${n} ralentissements sont trop rares${light ? ' et trop légers' : ''} pour gêner` : `Un seul ralentissement${light ? ', très léger' : ''}`} : rien à changer.` : 'La 3D a suivi du début à la fin, sans un seul ralentissement : rien à changer.';
  }
  if (v === 'acoups') {
    // (the same figure as in the box « Le plus long ». Under a tenth of a second
    // the image stumbles; it freezes when one picture made nearly all of it)
    const t = troubles(b), why = [];
    if (n) why.push(long < 100 ? `elle a eu ${many(n, 'petit à-coup', 'petits à-coups')} (${fmtMs(long)} au plus)` : `elle ${b.pire >= long * 0.8 ? 's’est figée' : 'a ralenti'} ${times(n)}, ${n > 1 ? 'jusqu’à' : 'pendant'} ${fmtMs(long)}`);
    if (t.lent) why.push(`elle est passée sous ${b.seuil_lent} images par seconde pendant ${fmtLong(b.lent)}`);
    if (t.irregulier) why.push(`son rythme n’était pas régulier : une image sur ${Math.round(1 / t.irregulier)} est arrivée à contretemps`);
    return why.map((x, i) => (i ? x.charAt(0).toUpperCase() + x.slice(1) : `L’image était fluide, mais ${x}`) + '.').join(' ');
  }
  if (v === 'saccade') {
    const rate = n / min >= 1.5 ? Math.round(n / min) : 0, what = b.pire < 100 ? 'L’image a ralenti' : 'L’image s’est figée';
    return rate ? `${what} souvent : ${times(n)} en ${fmtLong(b.actif)}${min >= 2 ? `, soit ${rate} fois par minute` : ''}.` : `${what} ${times(n)}, mais longtemps : ${frozen(b.perdu)} en tout.`;
  }
  const why = isSoftware(m.carte)
    ? 'La carte graphique n’était pas utilisée : le processeur faisait tout.'
    : { 'carte graphique': 'C’est la carte graphique qui limite.', processeur: 'C’est le processeur qui limite.', 'autres programmes': 'D’autres programmes occupaient le processeur.' }[holdsBack(b)] || '';
  // (the pace itself is on the dial)
  return `Votre ordinateur n’a pas suivi${b.moyenne < b.seuil_lent ? '' : ` pendant ${share(b.lent / b.actif)} du temps`} : il faut au moins ${b.seuil_lent} images par seconde pour une image fluide. ${why}`;
}

// The first thing to do about it: { lead, note, text, act }, or nothing.
function whatToDo(m) {
  const b = m.bilan, v = verdict(b), was = m.reglages.qualite, now = state.settings.graphics.quality;
  if (v === 'fluide' || v === 'court') return null;
  // what is wrong with the computer comes before any setting
  const top = machine && warnings(machine, card, state.settings).some((w) => w.level === 'warn');
  if (top) return { lead: 'Commencez par le conseil en haut de cette page', text: 'La carte graphique compte plus que tous les autres réglages.' };
  if (isSoftware(m.carte)) return { lead: 'Depuis, votre carte graphique est bien utilisée', text: 'Votre prochaine sortie sera sans doute bien plus fluide.' };
  // (one freeze in an hour is no reason to lose the landscape)
  const t = troubles(b), few = b.ralentissements / (b.actif / 60) < 0.4 && b.perdu / (b.actif * 1000) < 0.002;
  // the pace itself, more than the slowdowns
  if (v === 'lent' || (few && (t.lent || t.irregulier))) {
    if (m.batterie) return { lead: 'Branchez le chargeur avant de rouler', text: `Votre ordinateur était sur batterie : pour économiser l’énergie, la carte graphique et le processeur vont bien moins vite.${was === 'low' ? '' : ' Si cela ne suffit pas, baissez la qualité 3D d’un cran.'}` };
    if (holdsBack(b) === 'autres programmes' || (v !== 'lent' && b.occupe_part >= Math.max(0.05, t.lent / 2))) return { lead: 'Fermez les autres programmes avant de rouler', text: 'Navigateur, téléchargements, analyse antivirus… Tant qu’ils tournent, baisser la qualité 3D n’y changera presque rien.' };
    if (was === 'low') return { lead: 'La qualité 3D était déjà au plus bas', text: 'Réduisez la fenêtre et fermez les autres programmes.' + CHARGER };
    const { act } = advice('rendu', was, now), had = `Elle était sur « ${QUALITES[was] || was} »`;
    return act
      ? { lead: v === 'lent' ? 'Baissez la qualité 3D' : 'Si cela vous gêne, baissez la qualité 3D', text: `${had} : choisissez le cran en dessous dans les Réglages, partie Graphismes. Le changement s’applique à la sortie suivante.`, act }
      : { lead: 'Vous avez déjà baissé la qualité 3D', text: `${had}, elle est maintenant sur « ${QUALITES[now] || now} » : votre prochaine sortie dira si cela suffit.` };
  }
  const [c] = causesByLoss(b.causes, b.perdu);
  if (!c) return null;
  const a = advice(c.cause, was, now), rare = few && a.act;
  let text = rare ? `C’est rare, vous pouvez garder vos réglages. Si cela vous gêne, ${lower(a.text)}` : a.text;
  if (m.batterie) text = text.replace(CHARGER, '') + ' Votre ordinateur était sur batterie, ce qui le ralentit : branchez aussi le chargeur.';
  return { lead: `Cause principale : ${lower(causeName(c.cause))}`, note: `${share(c.part)} du temps figé`, text, act: a.act && !rare };
}

// The pace on a dial, full when the eye cannot ask for more (60 a second, or
// what the screen can show), with a mark where the image is no longer smooth.
function dial(m) {
  const b = m.bilan, hz = (m.ecran && m.ecran.hz) || 60, full = Math.min(60, hz > 20 ? hz : 60), part = Math.min(1, b.moyenne / full);
  const a = Math.PI * (1 - Math.min(1, b.seuil_lent / full)), at = (r) => `${(60 + r * Math.cos(a)).toFixed(1)} ${(60 - r * Math.sin(a)).toFixed(1)}`;
  const text = fmtNum(b.moyenne, b.moyenne < 10 ? 1 : 0);
  return `<svg class="perf-dial" viewBox="0 0 120 80" role="img" aria-label="${text} images par seconde en moyenne">
    <title>${text} images par seconde en moyenne. Au-dessous de ${b.seuil_lent}, l’image n’est plus fluide.</title>
    <path d="M12 60a48 48 0 0 1 96 0" pathLength="100"/><path class="on" d="M12 60a48 48 0 0 1 96 0" pathLength="100" stroke-dasharray="${(part * 100).toFixed(1)} 200"/>
    <path class="mark" d="M${at(40)}L${at(56)}"/><text x="60" y="58">${text}</text><text class="u" x="60" y="75">images/s</text></svg>`;
}

function drawDetail(root) {
  const el = $('#pfDetail', root);
  if (chart) chart.dispose();
  chart = null;
  if (!el) return;
  if (!doc) {
    put(el, '<section class="card pad perf-lost"><p class="muted">Ces mesures ne peuvent pas être lues : le fichier est abîmé.</p><button class="btn sm" id="pfDel">Supprimer</button></section>');
    $('#pfDel', el).onclick = async () => {
      await api.perf.remove(picked);
      app.navigate('perf');
    };
    return;
  }
  const m = doc.meta, b = m.bilan, v = VERDICTS[verdict(b)], causes = causesByLoss(b.causes, b.perdu), n = b.ralentissements, every = b.actif / 60 / n;
  const longest = doc.ralentis.find((e) => e.ms === b.plus_long);
  const tiles = [
    ['Ralentissements', String(n), n < 2 ? '' : every >= 1.5 ? `un toutes les ${Math.round(every)} min` : `${fmtNum(1 / every)} par minute`],
    ['Le plus long', n ? fmtMs(b.plus_long) : '—', longest && b.distance ? `au km ${fmtNum(longest.m / 1000, 1).replace(',0', '')}` : ''],
    verdict(b) === 'lent' ? ['Trop lent pendant', fmtLong(b.lent), `sur ${fmtLong(b.actif)}`] : ['Image figée', n ? frozen(b.perdu) : '—', n ? 'en tout' : ''],
    ['Qualité 3D', QUALITES[m.reglages.qualite] || m.reglages.qualite, isSoftware(m.carte) || m.reglages.rendu_logiciel ? 'sans carte graphique' : m.image ? `${m.image.pixels[0]} × ${m.image.pixels[1]}` : '', m.image && m.image.taille < 0.97 ? `réduite à ${Math.round(m.image.taille * 100)} %` : ''],
  ];
  put(el, `
    <section class="card pad perf-main ${v.cls}">
      <div class="perf-hero">
        ${dial(m)}
        <div><p class="muted perf-dots">${dots([`${kindName(m)} du ${day(m.debut)} à ${hour(m.debut)}`, fmtLong(b.actif), b.distance >= 100 ? kms(b.distance) : '', m.interrompue ? (m.genre !== 'sortie' ? 'interrompu' : 'interrompue') : ''])}</p><h2>${v.nom}</h2><p class="perf-verdict">${esc(verdictText(m))}</p></div>
        <button class="icon-btn" id="pfDel" title="Supprimer ces mesures" aria-label="Supprimer ces mesures">${icon('trash')}</button>
      </div>
      <div id="pfAdvice"></div>
      ${busyText(m.occupation) ? `<div class="notice">${icon('chart')}<div><p>${esc(busyText(m.occupation))}. Fermez ceux dont vous n’avez pas besoin avant de rouler.</p></div></div>` : ''}
      ${m.interrompue ? '<p class="muted small perf-cut">L’application s’est arrêtée avant la fin : les dernières secondes manquent.</p>' : ''}
      <div class="stat-tiles perf-tiles">${tiles.map(([l, x, ...more]) => `<div class="stat"><label>${l}</label><b>${esc(x)}</b>${more.filter(Boolean).map((t) => `<span class="muted small">${esc(t)}</span>`).join('')}</div>`).join('')}</div>
      <div class="row between gap perf-over"><div><h3>Au fil ${kindWords(m)[2]}</h3><p class="muted small">Passez la souris sur la courbe pour voir le détail de chaque instant.</p></div>
        <div class="seg" id="pfAxis"><button data-v="temps" class="${axis === 'temps' ? 'on' : ''}">Temps</button><button data-v="distance" class="${axis === 'distance' ? 'on' : ''}">Distance</button></div></div>
      <div id="pfChart"></div>
      <details class="perf-more perf-km"><summary>Les chiffres, kilomètre par kilomètre</summary><div class="perf-scroll" id="pfKm"></div></details>
      ${b.fonctions ? `<details class="perf-more perf-fns"><summary>Fonctions les plus longues</summary>${functionsHtml(b.fonctions)}</details>` : ''}
    </section>
    ${causes.length ? '<section class="card pad perf-why" id="pfWhy"></section><section class="card pad perf-list" id="pfWorst"></section>' : ''}`);
  drawAdvice(root);
  chart = new PaceChart($('#pfChart', el));
  chart.setData(doc, axis);
  $$('#pfAxis button', el).forEach((x) => (x.onclick = () => {
    axis = x.dataset.v;
    $$('#pfAxis button', el).forEach((y) => y.classList.toggle('on', y === x));
    chart.setData(doc, axis);
  }));
  $('.perf-km', el).ontoggle = (e) => {
    if (e.target.open) put($('#pfKm', el), kmHtml(doc));
  };
  $('#pfDel', el).onclick = async () => {
    if (!(await confirmDialog(`Supprimer les mesures de fluidité de ${kindWords(m)[0]}\u00a0? La sortie elle-même n’est pas touchée.`, { ok: 'Supprimer', danger: true }))) return;
    await api.perf.remove(m.id);
    app.navigate('perf');
  };
  if (!causes.length) return;
  drawCauses(el);
  drawWorst(el);
}

function drawAdvice(root) {
  const el = $('#pfAdvice', root), a = el && doc ? whatToDo(doc.meta) : null;
  if (!el) return;
  put(el, a ? `<div class="notice">${icon('target')}<div><b>${esc(a.lead)}</b>${a.note ? ` <span class="muted small">${esc(a.note)}</span>` : ''}<p>${esc(a.text)}</p>${a.act ? '<button class="btn sm" data-go="settings">Ouvrir les Réglages</button>' : ''}</div></div>` : '');
  links(el);
}

// Those that count, then the small ones on demand.
function drawCauses(el) {
  const box = $('#pfWhy', el), m = doc.meta, v = verdict(m.bilan), calm = v === 'fluide' || v === 'court', was = m.reglages.qualite, now = state.settings.graphics.quality;
  const all = causesByLoss(m.bilan.causes, m.bilan.perdu), main = all.filter((c, i) => !i || (i < 4 && c.part >= 0.1)), list = allCauses || all.length - main.length < 2 ? all : main;
  put(box, `
    <h3>${v === 'lent' ? 'Les ralentissements, en plus de la lenteur' : 'Ce qui a ralenti la 3D'}</h3>
    <p class="muted small">Part de chaque cause dans le temps où l’image est restée figée.${v === 'fluide' ? ' C’est trop peu pour gêner : aucun réglage à changer.' : ''}</p>
    <div class="perf-causes">${list.map((c) => causeHtml(c, calm ? '' : advice(c.cause, was, now, true).text)).join('')}</div>
    ${list.length < all.length ? `<button class="btn sm ghost" id="pfWhyAll">Voir les ${all.length - list.length} autres causes</button>` : ''}`);
  const more = $('#pfWhyAll', box);
  if (more) more.onclick = () => {
    allCauses = true;
    drawCauses(el);
  };
}

function causeHtml(c, tip) {
  const k = CAUSES[c.cause] || CAUSES.inconnue, pc = Math.round(c.part * 100);
  return `<div class="perf-cause">
    <div class="perf-cause-head"><b>${k.nom}</b><span class="perf-bar"><i style="width:${Math.max(1, pc)}%"></i></span><b class="num">${pc < 1 ? '< 1' : pc} %</b><span class="muted small num">${frozen(c.perdu)} en ${times(c.n)}</span></div>
    <p>${k.quoi}</p>${tip ? `<p class="perf-tip"><b>Conseil :</b> ${esc(tip)}</p>` : ''}
  </div>`;
}

function kmHtml(d) {
  const rows = stretches(d);
  return `<table class="rec-table perf-road"><thead><tr><th>Km</th><th class="num">Images/s</th><th class="num">Ralentissements</th><th class="num">Image figée</th><th>Cause principale</th></tr></thead>
    <tbody>${rows.map((r) => {
      const top = Object.entries(r.causes || {}).sort((a, b) => b[1] - a[1])[0];
      return `<tr><td>${r.km} à ${r.km + 1}</td><td class="num">${r.secondes ? r.images_s : '—'}</td><td class="num">${r.ralentissements || 0}</td><td class="num">${r.perdu_ms ? fmtMs(r.perdu_ms) : '—'}</td><td>${top ? esc(causeName(top[0])) : ''}</td></tr>`;
    }).join('')}</tbody></table>`;
}

// Where the time of the application goes, function by function.
function functionsHtml(f) {
  const pc = (v) => (v ? `${fmtNum(v, 1)}\u00a0%` : '—');
  const table = (title, x, n) => `<table class="rec-table"><thead><tr><th>${title}</th><th class="num">Seule</th><th class="num">En tout</th></tr></thead>
    <tbody>${x.propre.slice(0, n).map(([name, own, all]) => `<tr><td>${esc(name)}</td><td class="num">${pc(own)}</td><td class="num">${pc(all)}</td></tr>`).join('')}</tbody></table>`;
  return `<p class="muted small">Le travail de l’application, en part du temps : chaque fonction seule, puis avec celles qu’elle fait travailler. Pendant ${pc(f.hors_script)} du temps, aucune n’était en cours : l’image suivante, la carte graphique ou Windows étaient attendus.</p>
    ${table('Pendant la 3D', f, 12)}${f.chargement ? table('Pendant la préparation', f.chargement, 6) : ''}`;
}

function drawWorst(el) {
  const box = $('#pfWorst', el), ride = doc.meta.genre === 'sortie';
  const all = doc.ralentis.slice().sort((a, b) => b.perdu - a.perdu), list = allWorst ? all : all.slice(0, WORST);
  put(box, `
    <h3>Les plus longs ralentissements</h3>
    <div class="${allWorst ? 'perf-scroll' : ''}"><table class="rec-table perf-worst"><thead><tr><th>Moment</th><th class="num">Km</th><th class="num">Durée</th><th>Cause et détail</th></tr></thead>
    <tbody>${list.map((e) => `<tr>
      <td class="mono">${fmtTime(ride ? e.temps : e.t)}</td><td class="num">${fmtNum(e.m / 1000, 1)}</td><td class="num"><b>${fmtMs(e.ms)}</b></td>
      <td>${esc(causeName(e.cause))}${!e.sur && e.cause !== 'inconnue' ? ' <span class="muted">(probable)</span>' : ''}${e.pourquoi ? `<span class="muted small">${esc(e.pourquoi)}</span>` : ''}${stackHtml(e)}</td></tr>`).join('')}</tbody></table></div>
    ${list.length < all.length ? `<button class="btn sm ghost" id="pfMore">Voir ${all.length - list.length > 1 ? `les ${all.length - list.length} autres` : 'l’autre'}</button>` : ''}`);
  const more = $('#pfMore', box);
  if (more) more.onclick = () => {
    allWorst = true;
    drawWorst(el);
  };
}

// ------------------------------------------------------ the file to send ---
// The names that must not be in the file, wherever they come from.
async function secrets() {
  const S = state.settings, quiet = (p) => p.catch(() => []);
  const [words, strava, tree, ...lists] = await Promise.all([
    quiet(api.perf.words()), quiet(api.strava.status()), api.folders ? quiet(api.folders.get()) : null,
    ...['routes', 'rides', 'segments', 'workouts'].map((k) => quiet(api[k].list())),
  ]);
  const a = strava.athlete || {}, own = S.profile.name !== DEFAULT_SETTINGS.profile.name; // (« Cycliste » is nobody's name)
  return secretWords({
    people: [own ? S.profile.name : '', a.firstname, a.lastname, ...words],
    names: [
      ...lists.flat().flatMap((x) => [x.name, x.routeName, ...(x.sections || []).map((p) => p.name)]), ...((tree && tree.folders) || []).map((f) => f.name), a.id,
      ...Object.values(app.devices.slots).map((s) => s.name), ...Object.values(S.devices),
      ...(S.music.playlist || []).filter((t) => t.file).flatMap((t) => [t.name, t.title, t.file]),
    ],
  });
}

async function collect() {
  const seule = only, list = seule ? metas.filter((m) => m.id === picked) : metas; // (as it was when the button was pressed)
  if (!machine) machine = await api.perf.machine();
  if (!card) card = cardOf(machine);
  // (a report made now has the freezes and the errors of now)
  journal = await api.perf.journal().catch(() => journal);
  return { list, opts: { machine, card, settings: state.settings, journal, seule, ecrans: (days = await screenDays()), words: await secrets(), version: machine.version } };
}

async function saveReport(button) {
  button.disabled = true;
  try {
    const { list, opts } = await collect(), docs = [];
    for (const m of list) {
      const d = m.id === picked && doc ? doc : await api.perf.get(m.id).catch(() => null);
      if (d) docs.push(d);
    }
    // (without it, the report only lacks these pieces of code)
    opts.code = await api.perf.code(places(docs, opts.seule ? { erreurs: journal.erreurs } : journal, opts.version, opts.seule ? [] : days)).catch(() => null);
    const r = buildReport(docs, opts), inside = contentsText(contents(docs.map((d) => d.meta), opts));
    const p = await api.files.save({ title: opts.seule ? `Enregistrer ${kindWords(list[0])[0]}` : 'Enregistrer le rapport complet', defaultName: r.name, filters: [{ name: 'Rapport CycloSim 3D', extensions: ['json'] }] }, r.text);
    if (p) toast(`Rapport enregistré (${inside}) : joignez ce fichier à votre message`, 'ok', 8000);
  } catch (e) {
    toast('Le rapport n’a pas pu être enregistré : ' + (e.message || e), 'error');
  } finally {
    button.disabled = false;
  }
}

async function copySummary() {
  try {
    const { list, opts } = await collect();
    await navigator.clipboard.writeText(summaryLines(list, opts).join('\n'));
    toast(opts.seule ? `Résumé copié (${kindWords(list[0])[3]} seulement) : collez-le dans votre message` : 'Résumé complet copié : collez-le dans votre message', 'ok');
  } catch (e) {
    toast('Le résumé n’a pas pu être copié : ' + (e.message || e), 'error');
  }
}
