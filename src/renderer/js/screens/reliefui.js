// "Relief réel et photos aériennes" of a route: size announced before the
// download, progress bar, then (optionally) the track altitude taken from the
// downloaded relief. Also the way back to the GPX altitude.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route, routeMeta, miniProfile } from '../route/route.js';
import { routeTiles, loadGeoData, demProfile, CREDITS, IMAGERY, imagerySource } from '../world/geodata.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { placesAlong } from '../route/sections.js';
import { addTiles, holdDownloads, viewFromDisk, viewMeta, viewTiles } from '../views/manager.js';

export function fmtMB(bytes) {
  const mb = bytes / 1048576;
  return `${fmtNum(mb, mb < 10 ? 1 : 0)} Mo`;
}

const dayFr = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

// Saves the route document with its meta kept in step (badges, profile).
export async function saveRoute(doc, route) {
  const metas = await api.routes.list();
  const old = metas.find((m) => m.id === doc.id) || {};
  const meta = { ...old, ...routeMeta(route), name: doc.name, prof: miniProfile(route), terrain: doc.terrain || null, reliefFromDem: !!doc.gpxEle };
  // the rider's portions as they are now: a download takes minutes
  const now = await api.routes.get(doc.id);
  if (now) doc.portions = now.portions;
  await api.routes.save(doc, meta);
  return meta;
}

// What was downloaded, put in the document of the route (nothing is saved here).
// -> { route, lines: what there is to say, eleChanged }
export function installRelief(doc, route, geo, { source, imagery, ele: withEle, st }) {
  const before = route.stats;
  const lines = [];
  // place names along the route (section names), kept in the route
  const plist = placesAlong(route, geo.places);
  if (plist.length) doc.places = { at: new Date().toISOString(), list: plist };
  const nb = geo.nBuildings;
  const nw = geo.water ? geo.water.length : 0;
  geo.dispose();
  doc.terrain = { at: new Date().toISOString(), imagery: geo.hasImg, source: geo.hasImg ? source : null };
  lines.push(`${icon('check', 16)} Relief réel installé${geo.hasImg ? `, photos du sol : ${esc(IMAGERY[source].name)}` : ''}${st.bytes ? ` · ${fmtMB(st.bytes)} téléchargés` : ''}.`);
  const facts = [nb && `${fmtNum(nb)} bâtiments en 3D`, nw && 'rivières et lacs animés', plist.length && `${plist.length} noms de lieux pour nommer les portions`].filter(Boolean);
  if (facts.length) lines.push(facts.join(' · ') + '.');
  if (imagery && !geo.hasImg) lines.push(`<span class="err">Les photos n’ont pas pu être téléchargées (${st.failedBy?.[source] || 0} tuiles en échec) : le sol garde ses couleurs générées. Réessayez plus tard ou changez de source dans Réglages.</span>`);
  let eleChanged = false;
  if (withEle) {
    const ele = demProfile(doc.points, geo);
    if (!ele) lines.push('<span class="err">Le relief ne couvre pas tout le tracé : altitude du GPX conservée.</span>');
    else {
      if (!doc.gpxEle) doc.gpxEle = doc.points.map((p) => (Number.isFinite(p[2]) ? p[2] : null));
      doc.points = doc.points.map((p, i) => [p[0], p[1], ele[i], ...p.slice(3)]);
      doc.relief = { at: doc.terrain.at, source: 'dem' };
      route = new Route(doc);
      eleChanged = true;
      const after = route.stats;
      lines.push(`Altitude du tracé recalée sur le relief : dénivelé ${fmtNum(before.ascent)} m → <b>${fmtNum(after.ascent)} m</b>, pente max ${fmtNum(before.maxGrade, 1)} % → <b>${fmtNum(after.maxGrade, 1)} %</b>.`);
    }
  }
  return { route, lines, eleChanged };
}

// onDone(changed) is called when the dialog closes. track: { id, name, points }, the road
// of a ride whose route is no longer the same: only its scenery is downloaded.
export async function openReliefDownload(routeId, { onDone, fromImport = false, track = null } = {}) {
  const doc = track ? { ...track } : await api.routes.get(routeId);
  if (!doc) return toast('Parcours introuvable', 'error');
  let route;
  try {
    route = new Route(doc);
  } catch (e) {
    return toast(e.message, 'error');
  }
  const rides = track ? [] : (await api.rides.list()).filter((r) => r.routeId === doc.id);
  const source = imagerySource(route, state.settings);
  const src = IMAGERY[source];
  const hasHd = src.levels.some((L) => L.hd);
  let changed = false, busy = false, jobId = null, offProgress = null;
  const noEle = !route.hasElevation;
  // the view from above of the route comes with the photos
  const view = viewMeta(doc, route), seen = track ? [] : await viewTiles(view), letViewsGo = holdDownloads();
  const m = modal({
    title: 'Relief réel et photos aériennes',
    onClose: () => {
      if (jobId) api.tiles.cancel(jobId);
      offProgress && offProgress();
      letViewsGo();
      onDone && onDone(changed);
    },
    content: `<div class="relief">
      <p>${fromImport ? `« ${esc(doc.name)} » est importé. ` : `Parcours « ${esc(doc.name)} ». `}Téléchargez le <b>relief réel</b> (montagnes et vallées autour du tracé) et les <b>photos aériennes</b> du sol (champs, forêts, villages) pour la 3D ; des arbres en 3D sont plantés là où la photo montre une forêt. Les données restent sur l’ordinateur et servent à tous les parcours de la région.</p>
      ${doc.terrain ? `<p class="muted small">Déjà téléchargé le ${esc(dayFr(doc.terrain.at))}${doc.terrain.imagery ? ' avec les photos' : ' (relief seul)'}${doc.terrain.gaps ? ', puis allégé dans « Tuiles 3D »' : ''} : seules les tuiles manquantes seront téléchargées.</p>` : ''}
      <label class="check"><input type="checkbox" id="reImg" checked><span>Photos du sol : <b>${esc(src.name)}</b> (champs, forêts, villages, rivières à leur vraie place)</span></label>
      ${hasHd ? `<label class="check sub"><input type="checkbox" id="reHd" checked> Haute définition le long de la route (${source === 'ign' ? '20 cm par pixel au bord de la route, 80 cm sur les pentes autour' : 'le plus de détails possible près de la route'} : net depuis la selle, recommandé)</label>` : ''}
      <div${track ? ' hidden' : ''}><label class="check"><input type="checkbox" id="reEle" ${!track && (noEle || doc.gpxEle) ? 'checked' : ''}> Recaler l’altitude du tracé sur le relief téléchargé</label>
      <div class="muted small re-help">${noEle ? 'Ce GPX n’a pas d’altitude : sans cette option, le parcours resterait plat.' : 'Utile quand l’altitude du GPX est bruitée (GPS sans altimètre). Le tracé garde sa forme ; seules l’altitude et les pentes changent. Vous pourrez revenir à l’altitude du GPX.'}</div></div>
      <div class="re-est" id="reEst">${icon('download', 16)} Calcul de la taille du téléchargement…</div>
      <div class="re-prog" id="reProg" hidden><div class="progress big"><div class="bar" id="reBar"></div></div><div class="small" id="reTxt"></div></div>
      <div class="re-result" id="reRes" hidden></div>
      <div class="muted tiny re-credits">${esc(CREDITS.dem)}.${src.credit ? `<br>${esc(src.credit)}.` : ''}${source === 'ign' ? `<br>${esc(CREDITS.vec)}.` : ''}</div>
      <div class="row end gap" style="margin-top:14px">
        <button class="btn ghost" id="reLater">${fromImport ? 'Plus tard' : 'Fermer'}</button>
        <button class="btn primary" id="reGo" disabled>${icon('download', 16)} Télécharger</button>
      </div>
    </div>`,
  });
  const B = m.body;
  const $ = (s) => B.querySelector(s);
  let est = null;

  const hd = () => !!($('#reHd') && $('#reHd').checked && $('#reImg').checked);
  const list = () => addTiles(routeTiles(route, { imagery: $('#reImg').checked, source, hd: hd() }), $('#reImg').checked ? seen : []);
  const estimate = async () => {
    $('#reGo').disabled = true;
    $('#reEst').innerHTML = `${icon('download', 16)} Calcul de la taille du téléchargement…`;
    try {
      const l = list();
      est = await api.tiles.estimate(l);
      const d = est.sources.dem || { total: 0, missing: 0 }, im = est.sources[source];
      const parts = [`relief ${d.total} tuiles`];
      if (im) parts.push(`photos ${im.total} tuiles`);
      const vc = est.sources.vec;
      if (vc) parts.push(`bâtiments 3D, rivières et noms des lieux ${vc.total} zones`);
      let txt;
      if (!est.missing) txt = `<b>Tout est déjà sur l’ordinateur</b> (${parts.join(', ')}) : rien à télécharger.`;
      else txt = `<b>Environ ${fmtMB(est.bytes)} à télécharger</b> · ${parts.join(', ')}${est.cached ? ` · ${est.cached} déjà sur l’ordinateur` : ''}`;
      const warn = [];
      if (d.missing && d.reachable === false) warn.push('Le serveur de relief ne répond pas : vérifiez la connexion Internet.');
      if (im && im.missing && im.reachable === false) warn.push('Le serveur de photos ne répond pas : le relief sera téléchargé seul (source modifiable dans Réglages).');
      $('#reEst').innerHTML = `${icon('download', 16)} ${txt}${warn.map((w) => `<div class="err small">${esc(w)}</div>`).join('')}`;
      $('#reGo').innerHTML = est.missing ? `${icon('download', 16)} Télécharger ${fmtMB(est.bytes)}` : `${icon('check', 16)} Appliquer`;
      $('#reGo').disabled = false;
    } catch (e) {
      $('#reEst').innerHTML = `<span class="err">Impossible d’estimer le téléchargement : ${esc(e.message || e)}</span>`;
    }
  };
  $('#reImg').onchange = () => {
    if ($('#reHd')) $('#reHd').disabled = !$('#reImg').checked;
    estimate();
  };
  if ($('#reHd')) $('#reHd').onchange = estimate;
  $('#reLater').onclick = () => {
    if (busy && jobId) {
      api.tiles.cancel(jobId);
      return;
    }
    m.close();
  };

  $('#reGo').onclick = async () => {
    if (busy) return;
    busy = true;
    const l = list();
    const total = est ? est.bytes : 0;
    $('#reGo').disabled = true;
    $('#reImg').disabled = $('#reEle').disabled = true;
    if ($('#reHd')) $('#reHd').disabled = true;
    $('#reLater').textContent = 'Arrêter';
    $('#reProg').hidden = false;
    jobId = 'j' + Date.now().toString(36);
    const show = (st) => {
      if (st.jobId !== jobId) return;
      $('#reBar').style.width = `${(st.done / Math.max(1, st.total)) * 100}%`;
      $('#reTxt').textContent = `${st.done} / ${st.total} tuiles · ${fmtMB(st.bytes)}${total ? ` / ~${fmtMB(total)}` : ''}${st.failed ? ` · ${st.failed} en échec` : ''}`;
    };
    offProgress = api.tiles.onProgress(show);
    let st;
    try {
      st = await api.tiles.download(jobId, l);
      show(st);
    } catch (e) {
      st = { failed: l.length, failedBy: { dem: 1 }, error: e.message };
    }
    offProgress && offProgress();
    offProgress = null;
    const id = jobId;
    jobId = null;
    busy = false;
    $('#reLater').textContent = 'Fermer';
    if (st.canceled) {
      $('#reTxt').textContent += ' · arrêté';
      $('#reGo').disabled = false;
      $('#reImg').disabled = $('#reEle').disabled = false;
      $('#reGo').innerHTML = `${icon('download', 16)} Reprendre`;
      return;
    }
    void id;
    // check what is really usable and apply it to the route
    $('#reTxt').textContent = 'Préparation du relief…';
    const geo = await loadGeoData(route, { settings: state.settings });
    if (!geo) {
      $('#reRes').hidden = false;
      $('#reRes').innerHTML = `<div class="err">${icon('info', 16)} Relief incomplet : ${st.failedBy?.dem || 0} tuile(s) n’ont pas pu être téléchargées${st.error ? ` (${esc(st.error)})` : ''}. Vérifiez la connexion Internet puis réessayez : ce qui est déjà téléchargé est conservé.</div>`;
      $('#reGo').disabled = false;
      $('#reImg').disabled = $('#reEle').disabled = false;
      $('#reGo').innerHTML = `${icon('download', 16)} Réessayer`;
      return;
    }
    const got = installRelief(doc, route, geo, { source, imagery: $('#reImg').checked, ele: $('#reEle').checked, st });
    const { lines, eleChanged } = got;
    route = got.route;
    if (!track) await saveRoute(doc, route);
    if (!track && (await viewFromDisk(view))) lines.push('Vue satellite ajoutée à la carte du parcours.');
    changed = true;
    if (eleChanged && rides.length) lines.push(`${rides.length} sortie${rides.length > 1 ? 's' : ''} sur ce parcours : dans l’Historique, « Détails » puis « Corriger poids / relief » la recalcule avec ce relief (la vidéo MP4 aussi).`);
    $('#reTxt').textContent = '';
    $('#reProg').hidden = true;
    $('#reRes').hidden = false;
    $('#reRes').innerHTML = lines.map((x) => `<div>${x}</div>`).join('');
    $('#reGo').hidden = true;
    toast(`Relief réel prêt pour « ${doc.name} »`, 'ok');
  };
  estimate();
}

// Back to the altitude of the GPX file.
export async function restoreGpxAltitude(routeId) {
  const doc = await api.routes.get(routeId);
  if (!doc || !doc.gpxEle) return false;
  doc.points = doc.points.map((p, i) => [p[0], p[1], doc.gpxEle[i], ...p.slice(3)]);
  delete doc.gpxEle;
  doc.relief = { at: new Date().toISOString(), source: 'gpx' };
  await saveRoute(doc, new Route(doc));
  return true;
}

export function offerReliefOnImport() {
  return state.settings.terrain?.offerOnImport !== false;
}
