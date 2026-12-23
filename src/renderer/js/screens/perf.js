// "Performances logiciel" screen: how smooth the 3D was, ride by ride, what
// slowed it down, what the rider can do about it, and the file to send so that
// the rest gets corrected.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { esc, $, $$, toast, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum, fmtTime, fmtDuration } from '../ui/format.js';
import { CAUSES, VERDICTS, causeName, causesByLoss, verdict } from '../perf/causes.js';
import { busyText, together } from '../perf/programs.js';
import { describe, warnings, QUALITES } from '../perf/machine.js';
import { PaceChart } from '../perf/chart.js';
import { buildReport, summaryLines, stretches, fmtMs, kindName } from '../perf/report.js';
import { secretWords } from '../perf/clean.js';
import { cardString } from '../perf/gpu.js';

const SCREENS = {
  demarrage: 'Ouverture de l’application', routes: 'Parcours', workouts: 'Séances', devices: 'Appareils', history: 'Historique', stats: 'Statistiques',
  progress: 'Progression', segments: 'Segments', profile: 'Profil', perf: 'Performances logiciel', settings: 'Réglages', sortie: 'Préparation d’une sortie', replay: 'Préparation d’un replay',
};
const LIST = 5, WORST = 8; // lines shown before « Voir les autres »

let metas = [], journal = { gels: [], erreurs: [] }, machine = null, card = '';
let picked = null, doc = null, axis = 'temps', range = 'une', allRows = false, allWorst = false;
let chart = null, visit = 0;
let who = null, asking = false; // what keeps the computer busy (perf.programs())

const many = (n, one, more = one + 's') => `${n} ${n > 1 ? more : one}`;
const day = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const near = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const hour = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const lasted = (s) => (s < 90 ? `${Math.round(s)} s` : fmtDuration(s));
const badge = (m) => {
  const v = VERDICTS[verdict(m.bilan)];
  return `<span class="badge score ${v.cls}${v.nom.length > 20 ? ' long' : ''}">${v.nom}</span>`;
};
const times = (n) => (n > 1 ? `${n} fois` : 'une fois');

export function dispose() {
  visit++;
  if (chart) chart.dispose();
  chart = null;
}

export async function render(root) {
  dispose();
  const me = visit;
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Performances logiciel</h1><p class="muted">La fluidité de la 3D pendant vos sorties, et ce qui l’a ralentie. Rien à voir avec vos performances à vélo.</p></div>
      <label class="check"><input type="checkbox" id="pfWatch"> Surveiller la fluidité pendant les sorties</label>
    </header>
    <div id="pfOff"></div>
    <section class="card pad" id="pfMachine"></section>
    <div class="pf-grid" id="pfGrid"><div class="spinner"></div></div>`;
  const box = $('#pfWatch', root);
  box.checked = watched();
  box.onchange = async () => {
    state.settings.perf = { ...state.settings.perf, watch: box.checked };
    drawOff(root);
    await state.save();
  };
  drawOff(root);
  drawMachine(root);
  [metas, journal] = await Promise.all([api.perf.list(), api.perf.journal()]);
  if (me !== visit) return;
  if (!metas.some((m) => m.id === picked)) picked = metas.length ? metas[0].id : null;
  drawGrid(root);
  await pick(root, picked);
  // (the first answer of the graphics driver can take a few seconds)
  if (!machine) machine = await api.perf.machine();
  else machine = { ...(await api.perf.machine()), programmes: machine.programmes };
  if (!card) card = readCard();
  if (me === visit) drawMachine(root);
}

const watched = () => !state.settings.perf || state.settings.perf.watch !== false;

// The graphics card as the 3D world gets it.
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
  $('#pfOff', root).innerHTML = watched() ? '' : `<div class="notice">${icon('info')}<div>La surveillance est arrêtée : vos prochaines sorties n’apparaîtront pas ici.</div></div>`;
}

// ------------------------------------------------------- the computer ---
function drawMachine(root) {
  const el = $('#pfMachine', root);
  if (!machine) {
    el.innerHTML = `<h3>${icon('gear')} Votre ordinateur</h3><div class="pf-machine">${['Carte graphique', 'Processeur', 'Mémoire', 'Écran', 'Qualité 3D', 'Version'].map((l) => `<div><label>${l}</label><b class="muted">…</b></div>`).join('')}</div>`;
    return;
  }
  const S = state.settings;
  el.innerHTML = `
    <h3>${icon('gear')} Votre ordinateur</h3>
    <div class="pf-machine">${describe(machine, card, S).map((d) => `<div><label>${d.label}</label><b title="${esc(d.value)}">${esc(d.value)}</b>${d.more ? `<span class="muted small">${esc(d.more)}</span>` : ''}</div>`).join('')}</div>
    ${warnings(machine, card, S).map((w) => `
      <div class="notice ${w.level === 'warn' ? 'warn' : ''}">${icon('info')}<div><b>${esc(w.title)}</b><p>${esc(w.text)}</p><p>${esc(w.todo)}</p>${w.act === 'settings' ? '<button class="btn sm" data-go="settings">Ouvrir les Réglages</button>' : ''}</div></div>`).join('')}
    ${machine.plateforme === 'win32' ? '<div class="pf-who" id="pfWho"></div>' : ''}`;
  links(el);
  drawWho(root);
}

// What keeps it busy at this moment: on demand (Windows needs a few seconds).
function drawWho(root) {
  const el = $('#pfWho', root);
  if (!el) return;
  const list = who && who.programmes ? together(who.programmes).filter((p) => p.part >= 0.5 || p.mo >= 200).slice(0, 12) : [], others = list.reduce((s, p) => s + p.part, 0);
  el.innerHTML = `
    <div class="row gap wrap"><button class="btn sm" id="pfAsk"${asking ? ' disabled' : ''}>${icon('chart')} ${asking ? 'Mesure en cours…' : who ? 'Mesurer de nouveau' : 'Voir ce qui occupe l’ordinateur'}</button>
    <span class="muted small">${asking ? 'Windows met de quelques secondes à une minute pour répondre.' : who ? '' : 'Les programmes qui prennent le processeur et la mémoire en ce moment.'}</span></div>
    ${!who ? '' : who.raison ? `<p class="muted">Windows n’a pas répondu : ${esc(who.raison)}</p>` : `
    <p>Processeur occupé à <b>${fmtNum(who.charge)} %</b>, <b>${fmtNum(who.libre_mo / 1024, 1)} Go</b> de mémoire libre sur ${fmtNum(who.memoire_mo / 1024, 1)}. ${others >= 25 ? 'Fermez les programmes dont vous n’avez pas besoin avant de rouler.' : 'Les autres programmes laissent de la place à la 3D.'}</p>
    ${list.length ? `<table class="rec-table"><thead><tr><th>Programme</th><th class="num">Processeur</th><th class="num">Mémoire</th></tr></thead><tbody>${list.map((p) => `<tr title="${esc([...new Set(p.vrais)].join(', '))}"><td>${esc(p.nom)}</td><td class="num">${fmtNum(p.part, p.part < 10 ? 1 : 0)} %</td><td class="num">${p.mo ? `${fmtNum(p.mo)} Mo` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="muted small">CycloSim n’est pas compté. Cette liste est jointe au rapport que vous enregistrez.</p>`}`;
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

function links(el) {
  $$('[data-go]', el).forEach((b) => (b.onclick = () => app.navigate(b.dataset.go)));
}

// --------------------------------------------- list, report, freezes ---
function drawGrid(root) {
  const grid = $('#pfGrid', root);
  grid.innerHTML = `
    <section class="card pad pf-report" id="pfReport"></section>
    <section class="card pad pf-sessions" id="pfList"></section>
    <div class="pf-detail" id="pfDetail"></div>
    <section class="card pad pf-freezes" id="pfFreezes"></section>`;
  grid.classList.toggle('none', !metas.length);
  drawReport(root);
  drawList(root);
  drawFreezes(root);
}

function drawReport(root) {
  const el = $('#pfReport', root);
  if (metas.length < 2) range = 'une';
  el.innerHTML = `
    <h3>${icon('upload')} Rapport à envoyer</h3>
    <p>Un fichier à joindre à votre message : il montre au développeur ce qui a ralenti la 3D, sans qu’il voie votre ordinateur.</p>
    ${metas.length > 1 ? `<div class="seg" id="pfRange"><button data-v="une" class="${range === 'une' ? 'on' : ''}">La sortie choisie</button><button data-v="toutes" class="${range === 'toutes' ? 'on' : ''}">Toutes (${metas.length})</button></div>` : ''}
    <div class="row gap wrap">
      <button class="btn primary" id="pfSave">${icon('download')} Enregistrer le rapport</button>
      <button class="btn" id="pfCopy">${icon('copy')} Copier le résumé</button>
    </div>
    <p class="muted small">Il contient votre matériel, les réglages de la 3D, le détail des ralentissements et les erreurs de l’application. Il ne contient ni nom, ni parcours, ni lieu, ni poids, ni puissance, ni fréquence cardiaque. L’application n’envoie jamais rien d’elle-même : vous seul décidez de le transmettre.</p>`;
  $$('#pfRange button', el).forEach((b) => (b.onclick = () => {
    range = b.dataset.v;
    drawReport(root);
  }));
  $('#pfSave', el).onclick = (e) => saveReport(e.currentTarget);
  $('#pfCopy', el).onclick = copySummary;
}

function drawList(root) {
  const el = $('#pfList', root);
  if (!metas.length) {
    el.innerHTML = `
      <div class="pf-none">${icon('gauge', 34)}
        <h2>Aucune sortie enregistrée pour l’instant</h2>
        <p class="muted">Roulez en 3D ou regardez un replay : la fluidité de l’image sera notée ici, avec ce qui l’a ralentie. Vous n’avez rien à faire, et la sortie n’en est pas ralentie.</p>
        <button class="btn primary" data-go="routes">${icon('bike')} Choisir un parcours</button>
      </div>`;
    links(el);
    return;
  }
  // (the chosen one stays in sight)
  const at = metas.findIndex((m) => m.id === picked), shown = allRows || at >= LIST ? metas : metas.slice(0, LIST);
  el.innerHTML = `
    <div class="row between gap"><h3>${icon('clock')} Sorties et replays</h3><button class="btn sm ghost" id="pfClear">Tout effacer</button></div>
    <div class="pf-rows">${shown.map((m) => {
      const b = m.bilan;
      return `<button class="pf-row${m.id === picked ? ' on' : ''}" data-id="${esc(m.id)}" aria-pressed="${m.id === picked}">
        <span class="pf-kind">${icon(m.genre === 'replay' ? 'film' : 'bike')}</span>
        <b>${kindName(m)} du ${near(m.debut)} à ${hour(m.debut)}</b>${badge(m)}
        <span class="muted small">${lasted(b.actif)} · ${fmtNum(b.moyenne)} images/s · ${many(b.ralentissements, 'ralentissement')}</span>
      </button>`;
    }).join('')}</div>
    ${shown.length < metas.length ? `<button class="btn sm ghost" id="pfAll">Voir les ${metas.length - shown.length} autres</button>` : ''}
    <p class="muted small">Les 20 dernières sont gardées.</p>`;
  $$('.pf-row', el).forEach((r) => (r.onclick = () => pick(root, r.dataset.id)));
  const all = $('#pfAll', el);
  if (all) all.onclick = () => {
    allRows = true;
    drawList(root);
  };
  $('#pfClear', el).onclick = async () => {
    if (!(await confirmDialog(`Effacer les ${metas.length > 1 ? `${metas.length} enregistrements` : 'mesures'} et le relevé des blocages ? Vos sorties ne sont pas touchées.`, { ok: 'Tout effacer', danger: true }))) return;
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
  el.innerHTML = `
    <h3>${icon('info')} En dehors de la 3D</h3>
    ${rows.length ? `<p class="muted small">Les écrans restés bloqués plus de 0,2 seconde :</p>
    <table class="rec-table"><thead><tr><th>Écran</th><th class="num">Blocages</th><th class="num">Le plus long</th></tr></thead>
    <tbody>${rows.map(([k, o]) => `<tr><td>${esc(SCREENS[k] || k)}</td><td class="num">${o.n}</td><td class="num">${fmtMs(o.worst)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${errors ? `<p class="muted small">${errors > 1 ? `${errors} erreurs de l’application ont été notées : elles sont` : 'Une erreur de l’application a été notée : elle est'} dans le rapport.</p>` : ''}`;
}

// ------------------------------------------------- one session ----------
async function pick(root, id) {
  picked = id;
  doc = null;
  allWorst = false;
  if (!id) return;
  const me = visit;
  $$('.pf-row', root).forEach((r) => {
    r.classList.toggle('on', r.dataset.id === id);
    r.setAttribute('aria-pressed', String(r.dataset.id === id));
  });
  const d = await api.perf.get(id).catch(() => null);
  if (me !== visit || picked !== id) return;
  doc = d;
  drawDetail(root);
}

// What the verdict means here, and what to do about the low pace.
function verdictText(m) {
  const b = m.bilan, n = b.ralentissements, v = verdict(b), min = b.actif / 60;
  if (v === 'court') return { text: 'Moins de 15 secondes de 3D : c’est trop court pour juger.' };
  if (v === 'fluide') return { text: n ? `La 3D a suivi du début à la fin : seulement ${many(n, 'petit ralentissement', 'petits ralentissements')}.` : 'La 3D a suivi du début à la fin, sans un seul ralentissement.' };
  if (v === 'acoups') return { text: `L’image était fluide, mais elle s’est figée ${times(n)}, ${n > 1 ? 'jusqu’à' : 'pendant'} ${fmtMs(b.plus_long)}.` };
  if (v === 'saccade') return { text: `L’image s’est figée souvent : ${times(n)} en ${lasted(b.actif)}${min >= 2 && n / min >= 1.5 ? `, soit ${Math.round(n / min)} fois par minute` : ''}.` };
  const q = m.reglages.qualite;
  return {
    text: `Votre ordinateur n’a pas suivi : autour de ${many(b.mediane, 'image')} par seconde, alors qu’il en faut au moins ${b.seuil_lent} pour une image fluide.`,
    advice: q !== 'low'
      ? `La qualité 3D était « ${QUALITES[q] || q} » : baissez-la d’un cran dans les Réglages, partie Graphismes. Le changement s’applique à la prochaine sortie.`
      : 'La qualité 3D est déjà au plus bas : réduisez la fenêtre, fermez les autres programmes et, sur un portable, branchez le secteur.',
    act: q !== 'low',
  };
}

function drawDetail(root) {
  const el = $('#pfDetail', root);
  if (chart) chart.dispose();
  chart = null;
  if (!el) return;
  if (!doc) {
    el.innerHTML = '<section class="card pad"><p class="muted">Cet enregistrement ne peut pas être lu.</p></section>';
    return;
  }
  const m = doc.meta, b = m.bilan, v = verdictText(m), causes = causesByLoss(b.causes, b.perdu);
  const tiles = [
    ['Images/s', fmtNum(b.moyenne, b.moyenne < 20 ? 1 : 0), 'en moyenne'],
    ['Ralentissements', String(b.ralentissements), b.ralentissements ? `${fmtMs(b.perdu)} perdues` : ''],
    ['Le plus long', b.plus_long ? fmtMs(b.plus_long) : '—', ''],
    ['Durée', lasted(b.actif), b.distance ? `${fmtNum(b.distance / 1000, 1)} km` : ''],
    ['Qualité 3D', QUALITES[m.reglages.qualite] || m.reglages.qualite, m.reglages.rendu_logiciel ? 'rendu logiciel' : m.image ? `${m.image.pixels[0]} × ${m.image.pixels[1]}` : ''],
  ];
  el.innerHTML = `
    <section class="card pad">
      <div class="row between gap pf-title">
        <h2>${kindName(m)} du ${day(m.debut)} à ${hour(m.debut)}</h2>
        <span class="row gap">${m.interrompue ? '<span class="badge dim">Interrompue</span>' : ''}${badge(m)}<button class="icon-btn" id="pfDel" title="Supprimer cet enregistrement" aria-label="Supprimer cet enregistrement">${icon('trash')}</button></span>
      </div>
      <p class="pf-verdict">${esc(v.text)}</p>
      ${v.advice ? `<div class="notice">${icon('info')}<div><p>${esc(v.advice)}</p>${v.act ? '<button class="btn sm" data-go="settings">Ouvrir les Réglages</button>' : ''}</div></div>` : ''}
      ${busyText(m.occupation) ? `<div class="notice">${icon('info')}<div><p>${esc(busyText(m.occupation))}. Fermez ceux dont vous n’avez pas besoin avant de rouler.</p></div></div>` : ''}
      ${m.interrompue ? '<p class="muted small">L’application s’est arrêtée avant la fin : les dernières secondes manquent.</p>' : ''}
      <div class="stat-tiles pf-tiles">${tiles.map(([l, x, s]) => `<div class="stat"><label>${l}</label><b>${esc(x)}</b>${s ? `<span class="muted small">${esc(s)}</span>` : ''}</div>`).join('')}</div>
      <div class="row between gap pf-over"><h3>Au fil de ${m.genre === 'replay' ? 'l’enregistrement' : 'la sortie'}</h3>
        <div class="seg" id="pfAxis"><button data-v="temps" class="${axis === 'temps' ? 'on' : ''}">Temps</button><button data-v="distance" class="${axis === 'distance' ? 'on' : ''}">Distance</button></div></div>
      <div id="pfChart"></div>
      <details class="pf-km"><summary>Les chiffres, kilomètre par kilomètre</summary><div class="pf-scroll" id="pfKm"></div></details>
    </section>
    ${causes.length ? `
    <section class="card pad">
      <h3>Ce qui a ralenti la 3D</h3>
      <p class="muted small">Part de chaque cause dans le temps perdu, c’est-à-dire le temps passé à attendre l’image suivante.</p>
      <div class="pf-causes">${causes.map(causeHtml).join('')}</div>
    </section>
    <section class="card pad" id="pfWorst"></section>` : ''}`;
  links(el);
  chart = new PaceChart($('#pfChart', el));
  chart.setData(doc, axis);
  $$('#pfAxis button', el).forEach((x) => (x.onclick = () => {
    axis = x.dataset.v;
    $$('#pfAxis button', el).forEach((y) => y.classList.toggle('on', y === x));
    chart.setData(doc, axis);
  }));
  $('.pf-km', el).ontoggle = (e) => {
    if (e.target.open) $('#pfKm', el).innerHTML = kmHtml(doc);
  };
  $('#pfDel', el).onclick = async () => {
    if (!(await confirmDialog('Supprimer les mesures de fluidité de cette sortie ? La sortie elle-même n’est pas touchée.', { ok: 'Supprimer', danger: true }))) return;
    await api.perf.remove(m.id);
    app.navigate('perf');
  };
  if (causes.length) drawWorst(el);
}

function causeHtml(c) {
  const k = CAUSES[c.cause] || CAUSES.inconnue, pc = Math.round(c.part * 100);
  return `<div class="pf-cause">
    <div class="pf-cause-head"><b>${k.nom}</b><span class="pf-bar"><i style="width:${Math.max(1, pc)}%"></i></span><b class="num">${pc < 1 ? '< 1' : pc} %</b><span class="muted small num">${fmtMs(c.perdu)} en ${times(c.n)}</span></div>
    <p>${k.quoi}</p>${k.conseil ? `<p class="pf-tip">${icon('check', 14)}<span>${k.conseil}</span></p>` : ''}
  </div>`;
}

function kmHtml(d) {
  const rows = stretches(d);
  return `<table class="rec-table"><thead><tr><th>Km</th><th class="num">Images/s</th><th class="num">Image la plus longue</th><th class="num">Ralentissements</th><th class="num">Temps perdu</th><th>Cause principale</th></tr></thead>
    <tbody>${rows.map((r) => {
      const top = Object.entries(r.causes || {}).sort((a, b) => b[1] - a[1])[0];
      return `<tr><td>${r.km} à ${r.km + 1}</td><td class="num">${r.secondes ? r.images_s : '—'}</td><td class="num">${r.pire_ms ? fmtMs(r.pire_ms) : '—'}</td><td class="num">${r.ralentissements || 0}</td><td class="num">${r.perdu_ms ? fmtMs(r.perdu_ms) : '—'}</td><td>${top ? esc(causeName(top[0])) : ''}</td></tr>`;
    }).join('')}</tbody></table>`;
}

function drawWorst(el) {
  const box = $('#pfWorst', el), ride = doc.meta.genre !== 'replay';
  const all = doc.ralentis.slice().sort((a, b) => b.perdu - a.perdu), list = allWorst ? all : all.slice(0, WORST);
  box.innerHTML = `
    <h3>Les plus longs ralentissements</h3>
    <div class="${allWorst ? 'pf-scroll' : ''}"><table class="rec-table pf-worst"><thead><tr><th>Moment</th><th class="num">Km</th><th class="num">Durée</th><th>Cause</th><th>Détail</th></tr></thead>
    <tbody>${list.map((e) => `<tr>
      <td class="mono">${fmtTime(ride ? e.temps : e.t)}</td><td class="num">${fmtNum(e.m / 1000, 1)}</td><td class="num"><b>${fmtMs(e.ms)}</b></td>
      <td>${esc(causeName(e.cause))}${!e.sur && e.cause !== 'inconnue' ? ' <span class="muted small">probable</span>' : ''}</td>
      <td class="muted">${esc(e.pourquoi) || '—'}</td></tr>`).join('')}</tbody></table></div>
    ${list.length < all.length ? `<button class="btn sm ghost" id="pfMore">Voir les ${all.length - list.length} autres</button>` : ''}`;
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
  const [words, strava, ...lists] = await Promise.all([
    quiet(api.perf.words()), quiet(api.strava.status()),
    ...['routes', 'rides', 'segments', 'workouts'].map((k) => quiet(api[k].list())),
  ]);
  const a = strava.athlete || {};
  return secretWords({
    people: [S.profile.name, a.firstname, a.lastname, ...words],
    names: [
      ...lists.flat().flatMap((x) => [x.name, x.routeName]),
      ...Object.values(app.devices.slots).map((s) => s.name), ...Object.values(S.devices),
      ...(S.music.playlist || []).filter((t) => t.file).flatMap((t) => [t.name, t.title, t.file]),
    ],
  });
}

async function collect() {
  if (!machine) machine = await api.perf.machine();
  if (!card) card = readCard();
  const list = range === 'toutes' ? metas : metas.filter((m) => m.id === picked);
  return { list, opts: { machine, card, settings: state.settings, journal, words: await secrets(), version: machine.version } };
}

async function saveReport(button) {
  button.disabled = true;
  try {
    const { list, opts } = await collect(), docs = [];
    for (const m of list) {
      const d = m.id === picked && doc ? doc : await api.perf.get(m.id).catch(() => null);
      if (d) docs.push(d);
    }
    const r = buildReport(docs, opts);
    const p = await api.files.save({ title: 'Enregistrer le rapport', defaultName: r.name, filters: [{ name: 'Rapport CycloSim 3D', extensions: ['json'] }] }, r.text);
    if (p) toast('Rapport enregistré : joignez ce fichier à votre message', 'ok', 6000);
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
    toast('Résumé copié : collez-le dans votre message', 'ok');
  } catch (e) {
    toast('Le résumé n’a pas pu être copié : ' + (e.message || e), 'error');
  }
}
