// The relief and the photos of several routes in one download: a tile that several of
// them need is asked for once, and only counted once in the weight.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { CREDITS, IMAGERY, imagerySource, loadGeoData, routeTiles } from '../world/geodata.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { holdDownloads, viewFromDisk, viewMeta, viewTiles } from '../views/manager.js';
import { fmtMB, installRelief, saveRoute } from './reliefui.js';

export const MOST = 60; // routes in one go
const key = (t) => `${t.s}/${t.z}/${t.x}/${t.y}`, s = (n) => (n > 1 ? 's' : '');

export async function openReliefMany(ids, { onDone, fromImport = false } = {}) {
  const rows = [];
  for (const id of ids.slice(0, MOST)) {
    const doc = await api.routes.get(id).catch(() => null);
    if (!doc || doc.source === 'demo') continue;
    try {
      const route = new Route(doc), view = viewMeta(doc, route);
      rows.push({ doc, route, view, seen: await viewTiles(view), source: imagerySource(route, state.settings) });
    } catch (e) {
      console.warn('relief of several routes', e);
    }
  }
  if (!rows.length) return toast('Aucun de ces parcours ne peut recevoir le relief réel.', 'warn');
  const letViewsGo = holdDownloads(), hasHd = rows.some((r) => IMAGERY[r.source].levels.some((L) => L.hd));
  let jobId = null, off = null, changed = false, closed = false, all = [], est = null, turn = 0;
  const m = modal({
    title: `Relief réel de ${rows.length} parcours`,
    onClose: () => {
      closed = true;
      if (jobId) api.tiles.cancel(jobId);
      if (off) off();
      letViewsGo();
      if (onDone) onDone(changed);
    },
    content: `<div class="relief">
      <p>${fromImport ? `${rows.length} parcours sont importés. ` : ''}Le <b>relief réel</b> et les <b>photos aériennes</b> se téléchargent pour tous en une fois. Là où ils passent au même endroit, les tuiles ne sont prises qu’<b>une seule fois</b>.</p>
      <label class="check"><input type="checkbox" id="rmImg" checked> Photos du sol, avec les bâtiments et les rivières en France</label>
      ${hasHd ? '<label class="check sub"><input type="checkbox" id="rmHd" checked> Haute définition le long des routes (recommandé)</label>' : ''}
      <div class="re-est" id="rmEst"></div>
      <div class="rm-list" id="rmList">${rows.map((r, i) => `<div data-i="${i}"><span>${esc(r.doc.name)}</span><small></small></div>`).join('')}</div>
      <div class="re-prog" id="rmProg" hidden><div class="progress big"><div class="bar"></div></div><div class="small"></div></div>
      <div class="re-result" id="rmRes" hidden></div>
      <div class="muted tiny re-credits">${esc(CREDITS.dem)}.<br>${esc(CREDITS.img)}.<br>${esc(CREDITS.vec)}.</div>
      <div class="row end gap" style="margin-top:14px"><button class="btn ghost" id="rmLater">${fromImport ? 'Plus tard' : 'Fermer'}</button><button class="btn primary" id="rmGo" disabled>${icon('download', 16)} Télécharger</button></div></div>`,
  });
  const $ = (q) => m.body.querySelector(q), say = (i, text) => (m.body.querySelector(`#rmList [data-i="${i}"] small`).textContent = text);

  const weigh = async () => {
    const mine = ++turn, imagery = $('#rmImg').checked, hd = imagery && !!($('#rmHd') && $('#rmHd').checked), had = new Map();
    $('#rmGo').disabled = true;
    $('#rmEst').innerHTML = `${icon('download', 16)} Calcul de la taille du téléchargement…`;
    all = [];
    // (route after route: the first ones are ready first)
    for (const r of rows) {
      r.list = [...routeTiles(r.route, { imagery, source: r.source, hd }), ...(imagery ? r.seen : [])];
      r.twice = [];
      for (const t of r.list) {
        const k = key(t);
        if (had.has(k)) had.get(k) !== r && r.twice.push(t);
        else had.set(k, r), all.push(t);
      }
      await new Promise((go) => setTimeout(go));
    }
    try {
      const got = await api.tiles.estimate(all), again = rows.flatMap((r) => r.twice), here = await api.tiles.has(again);
      if (closed || mine !== turn) return;
      est = got;
      // (what separate downloads side by side would have asked for again)
      let spared = 0;
      again.forEach((t, i) => {
        const q = est.sources[t.s];
        if (!here[i] && q && q.missing) spared += q.bytes / q.missing;
      });
      const off = Object.entries(est.sources).some(([k, q]) => k !== 'vec' && q.missing && q.reachable === false);
      $('#rmEst').innerHTML = `${icon('download', 16)} ${est.missing ? `<b>Environ ${fmtMB(est.bytes)} à télécharger</b> pour les ${rows.length} parcours${est.cached ? ` · ${fmtNum(est.cached)} tuiles déjà sur l’ordinateur` : ''}` : '<b>Tout est déjà sur l’ordinateur</b> : rien à télécharger.'}
        ${again.length ? `<div class="small muted">${fmtNum(again.length)} tuile${s(again.length)} commune${s(again.length)}, prise${s(again.length)} une seule fois${spared > 1e5 ? ` : ${fmtMB(spared)} évités` : ''}.</div>` : ''}${off ? '<div class="err small">Un des serveurs ne répond pas : vérifiez la connexion Internet.</div>' : ''}`;
      $('#rmGo').innerHTML = est.missing ? `${icon('download', 16)} Télécharger ${fmtMB(est.bytes)}` : `${icon('check', 16)} Appliquer`;
      $('#rmGo').disabled = false;
    } catch (e) {
      if (!closed && mine === turn) $('#rmEst').innerHTML = `<span class="err">Impossible d’estimer le téléchargement : ${esc(e.message || e)}</span>`;
    }
  };

  // Puts what has come in each route. whole: only those that have everything (stopped before the end)
  const install = async (st, whole) => {
    let ok = 0;
    for (const [i, r] of rows.entries()) {
      if (closed) return ok;
      if (whole && !(await api.tiles.has(r.list)).every(Boolean)) {
        say(i, 'à reprendre');
        continue;
      }
      say(i, 'préparation…');
      const geo = await loadGeoData(r.route, { settings: state.settings }), ele = !r.route.hasElevation || !!r.doc.gpxEle;
      if (!geo) {
        say(i, 'relief incomplet');
        continue;
      }
      const got = installRelief(r.doc, r.route, geo, { source: r.source, imagery: $('#rmImg').checked, ele, st });
      r.route = got.route;
      await saveRoute(r.doc, r.route);
      await viewFromDisk(r.view);
      changed = true;
      ok++;
      say(i, r.doc.terrain.imagery ? 'prêt' : 'prêt, sans les photos');
    }
    return ok;
  };

  const busy = (on) => {
    for (const q of ['#rmImg', '#rmHd', '#rmGo']) if ($(q)) $(q).disabled = on;
    $('#rmLater').textContent = on ? 'Arrêter' : 'Fermer';
  };
  $('#rmImg').onchange = () => {
    if ($('#rmHd')) $('#rmHd').disabled = !$('#rmImg').checked;
    void weigh();
  };
  if ($('#rmHd')) $('#rmHd').onchange = () => void weigh();
  $('#rmLater').onclick = () => (jobId ? void api.tiles.cancel(jobId) : m.close());
  $('#rmGo').onclick = async () => {
    busy(true);
    $('#rmProg').hidden = false;
    const id = (jobId = 'm' + Date.now().toString(36)), show = (st) => {
      if (st.jobId !== id || closed) return;
      $('#rmProg .bar').style.width = `${(100 * st.done) / Math.max(1, st.total)}%`;
      $('#rmProg .small').textContent = `${fmtNum(st.done)} / ${fmtNum(st.total)} tuiles · ${fmtMB(st.bytes)}${est.bytes ? ` / ~${fmtMB(est.bytes)}` : ''}${st.failed ? ` · ${st.failed} en échec` : ''}`;
    };
    off = api.tiles.onProgress(show);
    let st;
    try {
      show((st = await api.tiles.download(id, all)));
    } catch (e) {
      st = { failed: all.length, failedBy: {}, bytes: 0, error: e.message };
    }
    off();
    off = jobId = null;
    if (closed) return;
    $('#rmLater').disabled = true;
    const ok = await install(st, st.canceled);
    if (closed) return;
    busy(false);
    $('#rmLater').disabled = false;
    $('#rmRes').hidden = false;
    $('#rmRes').innerHTML = `<div>${icon(ok === rows.length ? 'check' : 'info', 16)} ${ok} parcours sur ${rows.length} ${ok > 1 ? 'ont' : 'a'} le relief réel${st.bytes ? ` · ${fmtMB(st.bytes)} téléchargés` : ''}.</div>${ok < rows.length ? `<div class="err">${st.canceled ? 'Téléchargement arrêté' : 'Certaines tuiles n’ont pas pu être téléchargées'} : ce qui est déjà là est gardé, vous pouvez reprendre.</div>` : ''}`;
    if (ok === rows.length) $('#rmGo').hidden = true;
    else $('#rmGo').innerHTML = `${icon('download', 16)} Reprendre`;
  };
  void weigh();
}
