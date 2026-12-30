// "Réglages" screen: rider profile, simulation, graphics, Strava account.
import { filmBox } from '../ui/filmlib.js';
import { intro } from '../ui/intro.js';
import { calm } from '../ui/loadfilm.js';
import { api } from '../api.js';
import { backupBox } from './backup.js';
import { secondBox } from './secondbox.js';
import { countBox } from '../ui/counted.js';
import { RATES, fuelSettings } from '../ride/fuel.js';
import { openNews } from './finder.js';
import { forgetLight } from '../world/losses.js';
import { state } from '../state.js';
import { app } from '../ctx.js';
import { CDA_PRESETS } from '../ride/session.js';
import { CAMERA_MODES } from '../world/world.js';
import { esc, toast, confirmDialog } from '../ui/dom.js';
import { renderFxCard } from '../ui/effects.js';
import { soundPicker } from '../ui/soundpick.js';
import { CREDITS } from '../world/geodata.js';
import { dayPicker } from '../ui/daypick.js';
import { choice } from '../ride/daylight.js';
import { fmtMB } from './reliefui.js';
import { icon } from '../ui/icons.js';
import { onUpdate, statusText, checkForUpdates, downloadUpdate, installUpdate } from '../ui/updates.js';
import { batteryOf } from '../stats/battery.js';
import { loadRideMetas } from '../stats/records.js';
import { fmtNum } from '../ui/format.js';
import { renderMusicCard, disposeMusicCard } from './musicsettings.js';

let unsubscribe = null;
let visit = 0; // what is still awaited is for nobody when the screen changes
export function dispose() {
  visit++;
  if (unsubscribe) unsubscribe();
  unsubscribe = null;
  disposeMusicCard();
}

export async function render(root) {
  dispose();
  const S = state.settings, mine = visit;
  const [info, st] = await Promise.all([api.app.info(), api.strava.status()]);
  if (mine !== visit) return;
  root.innerHTML = `
    <header class="page-head"><div><h1>Réglages</h1><p class="muted">Les modifications sont enregistrées automatiquement. Poids, FTP et couleurs : onglet <a href="#" id="toProfile">Profil</a>.</p></div></header>
    <div class="settings">
      <section class="card pad">
        <h3>${icon('mountain')} Simulation</h3>
        <div class="form">
          <label>Ressenti des montées (%)<input class="input" type="number" min="0" max="100" step="5" data-p="sim.difficulty"></label>
          <label>Descentes, en plus (%)<input class="input" type="number" min="0" max="100" step="5" data-p="sim.descentFactor"></label>
          <label>Position sur le vélo<select class="input" data-p="sim.position">${Object.entries(CDA_PRESETS).map(([k, v]) => `<option value="${k}">${esc(v.label)} (CdA ${String(v.cda).replace('.', ',')})</option>`).join('')}</select></label>
          <label>Revêtement<select class="input" data-p="sim.crr" data-num="1">
            <option value="0.003">Route lisse (Crr 0,003)</option><option value="0.004">Route normale (Crr 0,004)</option>
            <option value="0.006">Route granuleuse (Crr 0,006)</option><option value="0.01">Pavés / chemin (Crr 0,010)</option></select></label>
        </div>
        <p class="muted small">La vitesse virtuelle est calculée à partir de vos watts, de votre poids + vélo, de la pente réelle, de l’aérodynamisme et de l’altitude.</p>
        <p class="muted small">Le ressenti règle seulement ce que le home trainer reçoit, jamais la vitesse. À 50 %, une montée à 8 % se pédale comme du 4 %, et une descente à −8 % comme du −2 % (encore la moitié). 100 % et 100 % = les vraies pentes, en montée comme en descente.</p>
        <div class="row gap wrap fuel-set" id="fuelBox"><span>Rappels pour manger et boire</span><select class="input" id="fuelRate"><option value="auto">Automatique (dès 1 h 15 de sortie)</option>${RATES.map((g) => `<option value="${g}">${g} g de glucides par heure</option>`).join('')}<option value="off">Jamais</option></select><span>Une portion =</span><select class="input" id="fuelPart">${[15, 20, 25, 30, 40].map((g) => `<option value="${g}">${g} g</option>`).join('')}</select></div>
        <p class="muted small">25 g : un gel, une banane ou une petite barre. Pendant la sortie : boutons « Mangé » et « Bu », touches G et B, téléphone, ou « cyclo, j’ai mangé ».</p>
      </section>
      <section class="card pad">
        <h3>${icon('camera')} Graphismes</h3>
        <div class="form">
          <label>Qualité 3D<select class="input" data-p="graphics.quality"><option value="low">Basse (PC portable)</option><option value="medium">Moyenne</option><option value="high">Haute (carte graphique dédiée)</option></select></label>
          <label>Caméra par défaut<select class="input" data-p="graphics.camera">${CAMERA_MODES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}</select></label>
        </div>
        <div class="set-day"><b>Heure, météo et saison des sorties</b> <small class="muted">aussi avant chaque départ, et en roulant avec la touche J</small><div id="setDay"></div></div>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="showFps"${S.graphics.fps !== false ? ' checked' : ''}> Afficher les images par seconde (FPS) pendant la sortie (touche F)</label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="homeOn"${S.home !== false ? ' checked' : ''}> Ouvrir le logiciel sur l’Accueil (sinon sur les parcours)</label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="townsOn"${S.towns !== false ? ' checked' : ''}> Annoncer les communes traversées pendant la sortie (en France, noms de l’IGN)</label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="placesOn"${S.places !== false ? ' checked' : ''}> Montrer les photos des lieux en passant devant (à télécharger dans la fiche du parcours)</label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="reserveOn"${S.reserve !== false ? ' checked' : ''}> <span>Afficher ma réserve d’énergie sous les watts <small class="muted" id="reserveT"></small></span></label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="twoSpeed"${S.graphics.twoSpeed !== false ? ' checked' : ''}> Image fluide : redessiner le décor une image sur deux</label>
        <p class="muted small">Le cycliste et la vue changent à chaque image, le décor est complété entre deux : beaucoup moins de travail pour l’ordinateur. À décocher si l’image vous paraît étrange.</p>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="animalsOn"${S.graphics.animals !== false ? ' checked' : ''}> Animaux : vaches, moutons et marmottes (à la prochaine 3D)</label>
        <label class="check"><input type="checkbox" id="signsOn"${S.graphics.signs !== false ? ' checked' : ''}> Feux rouges et stops au bord de la route, sur le profil et sur la petite carte (à la prochaine 3D)</label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="softGL"${S.graphics.softwareGL ? ' checked' : ''}> Dépannage : dessiner la 3D sans la carte graphique</label>
        <p class="muted small">À cocher seulement si la 3D ne s’affiche pas du tout : le jeu devient beaucoup plus lent.</p>
      </section>
      <section class="card pad">
        <h3>${icon('film')} Films des chargements</h3>
        <label class="check"><input type="checkbox" id="loadFilm"${S.graphics.film !== false && !calm() ? ' checked' : ''}> Film pendant le chargement</label>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="filmMusic"${S.graphics.filmMusic !== false ? ' checked' : ''}> <span>Avec sa musique <small class="muted">au volume de la musique des sorties</small></span></label>
        <button class="btn sm" id="seeIntro" style="margin-top:10px">Revoir la présentation</button>
        <div id="filmBox"></div>
      </section>
      <section class="card pad">
        <h3>${icon('eye')} Effets d’image</h3>
        <div id="fxBox"></div>
      </section>
      <section class="card pad">
        <h3>${icon('mountain')} Relief réel et photos aériennes</h3>
        <label class="check"><input type="checkbox" id="terOffer"${S.terrain.offerOnImport !== false ? ' checked' : ''}> Proposer le téléchargement du relief à l’import d’un GPX</label>
        <div class="form"><label style="grid-column:1/-1">Photos du sol<select class="input" data-p="terrain.imagery"><option value="auto">Automatique : IGN en France, Sentinel-2 ailleurs</option><option value="ign">Photos aériennes IGN (France)</option><option value="s2">Sentinel-2 cloudless (monde)</option></select></label></div>
        <label class="ter-url">Ou une autre source : modèle d’adresse de tuiles avec {z}, {x} et {y}
          <input class="input" id="terUrl" value="${esc(S.terrain.imageryUrl || '')}" placeholder="Laisser vide pour utiliser le choix ci-dessus"></label>
        <div class="row gap wrap"><button class="btn sm" id="terUrlSave">Enregistrer la source</button><button class="btn sm ghost" id="terUrlReset">Source par défaut</button></div>
        <div class="row between wrap gap" style="margin-top:10px"><span class="muted small" id="terCache">Cache des cartes : …</span><button class="btn sm" id="terClear">${icon('trash', 14)} Vider le cache</button></div>
        <p class="muted tiny">${esc(CREDITS.dem)}.<br>${esc(CREDITS.img)}.<br>${esc(CREDITS.vec)}.</p>
      </section>
      <section class="card pad music-card">
        <h3>${icon('music')} Musique</h3>
        <div id="musicBox"></div>
      </section>
      <section class="card pad">
        <h3>${icon('bird')} Sons du décor</h3>
        <div id="soundBox"></div>
        <p class="muted small">Ils baissent quand quelqu’un vous parle ou que le coach parle, et se taisent en pause. Pendant la sortie : touche <b>S</b>, le bouton oiseau, ou « cyclo, coupe les sons du décor ». Sans effet sur la vitesse ni la résistance. Oiseaux et animaux : enregistrements libres de Wikimedia Commons.</p>
      </section>
      <section class="card pad">
        <h3>${icon('strava')} Strava</h3>
        <div id="stravaBox"></div>
      </section>
      <section class="card pad">
        <h3>${icon('download')} Mises à jour du logiciel</h3>
        <button class="btn" id="newsAll">${icon('starFill')} Tout ce que fait le logiciel</button>
        <div class="update-box" id="updBox"></div>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="updAuto"${S.updates.auto ? ' checked' : ''}> Rechercher et télécharger les mises à jour automatiquement (installation à la fermeture du logiciel, jamais pendant une sortie)</label>
      </section>
      <section class="card pad">
        <h3>${icon('folder')} Données</h3>
        <p class="muted small">Dossier : ${esc(info.dataDir)} · version ${esc(info.version)}</p>
        <button class="btn" id="openData">${icon('folder')} Ouvrir le dossier des données</button>
        <div id="backupBox"></div>
      </section>
      <section class="card pad" id="countBox" hidden></section>
      <section class="card pad" id="secondBox" hidden></section>
    </div>`;

  const get = (p) => p.split('.').reduce((o, k) => o[k], S);
  const set = (p, v) => {
    const ks = p.split('.');
    const last = ks.pop();
    ks.reduce((o, k) => o[k], S)[last] = v;
  };
  root.querySelectorAll('[data-p]').forEach((inp) => {
    inp.value = String(get(inp.dataset.p));
    inp.onchange = () => {
      let v = inp.value;
      if (inp.type === 'number' || inp.dataset.num) {
        v = parseFloat(v);
        if (!Number.isFinite(v)) return;
        if (inp.min !== '' && v < +inp.min) v = +inp.min;
        if (inp.max !== '' && v > +inp.max) v = +inp.max;
        inp.value = v;
      }
      set(inp.dataset.p, v);
      if (inp.dataset.p === 'graphics.quality') forgetLight(); // (see world/losses.js)
      state.save();
    };
  });
  root.querySelector('#newsAll').onclick = () => openNews();
  root.querySelector('#openData').onclick = () => api.app.openDataDir();
  backupBox(root.querySelector('#backupBox'));
  countBox(root.querySelector('#countBox')).catch((e) => console.warn('count', e));
  secondBox(root.querySelector('#secondBox')).catch((e) => console.warn('second', e));
  root.querySelector('#toProfile').onclick = (e) => {
    e.preventDefault();
    app.navigate('profile');
  };
  // relief / imagery
  const terCache = async () => {
    try {
      const c = await api.tiles.cacheInfo();
      root.querySelector('#terCache').innerHTML = `Cache des cartes : ${fmtMB(c.bytes)} (${c.files} tuiles). <a href="#">Voir par parcours et par zone</a>`;
      root.querySelector('#terCache a').onclick = (e) => {
        e.preventDefault();
        app.navigate('tiles');
      };
    } catch {}
  };
  terCache();
  root.querySelector('#terOffer').onchange = async (e) => {
    S.terrain.offerOnImport = e.target.checked;
    await state.save();
  };
  root.querySelector('#terUrlSave').onclick = async () => {
    const u = root.querySelector('#terUrl').value.trim();
    if (u && !(/^https:\/\//.test(u) && /\{z\}/.test(u) && /\{x\}/.test(u) && /\{y\}/.test(u))) return toast('L’adresse doit commencer par https:// et contenir {z}, {x} et {y}', 'warn', 6000);
    S.terrain.imageryUrl = u;
    await state.save();
    toast(u ? 'Source des photos enregistrée : relancez « Mettre à jour » dans la fiche d’un parcours' : 'Source par défaut rétablie', 'ok', 6000);
  };
  root.querySelector('#terUrlReset').onclick = async () => {
    root.querySelector('#terUrl').value = '';
    S.terrain.imageryUrl = '';
    await state.save();
    toast('Source par défaut rétablie', 'ok');
  };
  root.querySelector('#terClear').onclick = async () => {
    if (!(await confirmDialog('Supprimer le relief et les photos téléchargés ? Les parcours reprennent un décor généré jusqu’au prochain téléchargement.', { ok: 'Vider le cache', danger: true }))) return;
    await api.tiles.clearCache();
    terCache();
    toast('Cache des cartes vidé', 'ok');
  };
  dayPicker(root.querySelector('#setDay'), S.graphics.day, (c) => ((S.graphics.day = choice(c)), state.save()));
  root.querySelector('#showFps').onchange = async (e) => {
    S.graphics.fps = e.target.checked;
    await state.save();
  };
  const eats = fuelSettings(S), rate = root.querySelector('#fuelRate'), part = root.querySelector('#fuelPart');
  rate.value = String(eats.rate);
  part.value = String(eats.portion);
  rate.onchange = part.onchange = () => ((S.fuel = { rate: rate.value, portion: +part.value }), state.save());
  root.querySelector('#homeOn').onchange = (e) => ((S.home = e.target.checked), state.save());
  root.querySelector('#reserveOn').onchange = (e) => ((S.reserve = e.target.checked), state.save());
  loadRideMetas().then((l) => {
    const b = batteryOf(S.profile.ftp, S.profile.weightKg, l), el = root.querySelector('#reserveT');
    if (el) el.textContent = `(${fmtNum(b.w / 1000, 1)} kJ au-dessus de ${b.cp} W, ${b.own ? 'd’après vos meilleurs efforts des trois derniers mois' : 'estimée d’après votre FTP et votre poids'})`;
  }).catch(() => {});
  root.querySelector('#townsOn').onchange = async (e) => {
    S.towns = e.target.checked;
    await state.save();
  };
  root.querySelector('#placesOn').onchange = (e) => ((S.places = e.target.checked), state.save());
  root.querySelector('#twoSpeed').onchange = async (e) => {
    S.graphics.twoSpeed = e.target.checked; // (the next 3D takes it)
    await state.save();
  };
  root.querySelector('#filmMusic').onchange = (e) => ((S.graphics.filmMusic = e.target.checked), state.save());
  filmBox(root.querySelector('#filmBox'));
  root.querySelector('#seeIntro').onclick = () => void intro(true);
  root.querySelector('#loadFilm').onchange = (e) => ((S.graphics.film = e.target.checked), state.save());
  root.querySelector('#signsOn').onchange = (e) => ((S.graphics.signs = e.target.checked), state.save());
  root.querySelector('#animalsOn').onchange = (e) => ((S.graphics.animals = e.target.checked), state.save());
  root.querySelector('#softGL').onchange = async (e) => {
    const on = e.target.checked;
    if (on && !(await confirmDialog('Sans la carte graphique, la 3D devient beaucoup plus lente. À utiliser seulement si elle ne s’affiche pas du tout. L’application va redémarrer.', { ok: 'Activer et redémarrer' }))) {
      e.target.checked = false;
      return;
    }
    S.graphics.softwareGL = on;
    delete S.graphics.softwareOk; // (see ui/software.js)
    await state.save();
    api.app.setSoftwareRendering(on);
  };
  root.querySelector('#updAuto').onchange = async (e) => {
    S.updates.auto = e.target.checked;
    await state.save();
  };
  const ub = root.querySelector('#updBox');
  unsubscribe = onUpdate((u) => renderUpdate(ub, u, info.version));
  if (!ub.innerHTML) renderUpdate(ub, null, info.version);
  renderFxCard(root.querySelector('#fxBox'));
  soundPicker(root.querySelector('#soundBox'));
  renderMusicCard(root.querySelector('#musicBox'));
  renderStrava(root.querySelector('#stravaBox'), st);
}

function renderUpdate(box, u, current) {
  const when = u?.checkedAt ? new Date(u.checkedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : null;
  const busy = u && ['checking', 'downloading'].includes(u.status);
  const tone = !u ? '' : u.status === 'error' ? 'warn' : u.status === 'ready' || u.status === 'none' ? 'ok' : '';
  box.innerHTML = `
    <div class="update-line"><span class="muted">Version installée</span><b>${esc(current)}</b></div>
    <p class="update-status ${tone}" id="updStatus" aria-live="polite">${esc(u ? statusText(u) : 'Pas encore vérifié depuis le démarrage.')}</p>
    ${u?.status === 'downloading' ? `<div class="ub-bar big"><i style="width:${u.percent || 0}%"></i></div>` : ''}
    ${u?.notes && ['available', 'downloading', 'ready'].includes(u.status) ? `<details class="update-notes" open><summary>Nouveautés de la version ${esc(u.version)}</summary><div>${esc(u.notes)}</div></details>` : ''}
    ${when ? `<p class="muted small">Dernière vérification : ${esc(when)}</p>` : ''}
    <div class="row gap" style="margin-top:8px">
      ${u?.status === 'ready'
        ? `<button class="btn primary" id="updInstall">${icon('repeat')} Redémarrer et installer</button>`
        : u?.status === 'available'
          ? `<button class="btn primary" id="updDl">${icon('download')} Télécharger la version ${esc(u.version)}</button>`
          : `<button class="btn" id="updCheck"${!u?.supported || busy ? ' disabled' : ''}>${icon('search')} Rechercher les mises à jour</button>`}
    </div>`;
  const b = (id) => box.querySelector(id);
  if (b('#updCheck')) b('#updCheck').onclick = async (e) => {
    e.target.disabled = true;
    const s = await checkForUpdates();
    if (s.status === 'none') toast('CycloSim est à jour.', 'ok');
  };
  if (b('#updDl')) b('#updDl').onclick = () => downloadUpdate();
  if (b('#updInstall')) b('#updInstall').onclick = () => installUpdate();
}

function renderStrava(box, st) {
  const S = state.settings;
  if (st.connected) {
    const a = st.athlete || {};
    box.innerHTML = `
      <div class="row gap center">${a.profile ? `<img class="avatar" src="${esc(a.profile)}" alt="">` : ''}<div><b>Connecté : ${esc((a.firstname || '') + ' ' + (a.lastname || ''))}</b><div class="muted small">Envoi des sorties et import des itinéraires activés.</div></div></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="auto"> Envoyer automatiquement chaque sortie terminée sur Strava</label>
      <div class="row gap" style="margin-top:10px"><button class="btn" id="disc">Déconnecter</button></div>`;
    box.querySelector('#auto').checked = S.strava.autoUpload;
    box.querySelector('#auto').onchange = (e) => {
      S.strava.autoUpload = e.target.checked;
      state.save();
    };
    box.querySelector('#disc').onclick = async () => renderStrava(box, await api.strava.disconnect());
    return;
  }
  box.innerHTML = `
    <ol class="howto">
      <li>Ouvrez <a href="#" id="apiLink">strava.com/settings/api</a> et créez une application (gratuit) :
        nom libre, site web <code>http://localhost</code>, <b>Authorization Callback Domain : <code>localhost</code></b>.</li>
      <li>Copiez ici le <b>Client ID</b> et le <b>Client Secret</b>, puis cliquez sur « Connecter ».</li>
    </ol>
    <div class="form">
      <label>Client ID<input class="input" id="cid" value="${esc(st.clientId || '')}"></label>
      <label>Client Secret<input class="input" id="csec" type="password" placeholder="${st.configured ? '•••••••• (enregistré)' : ''}"></label>
    </div>
    <div class="row gap" style="margin-top:10px"><button class="btn primary" id="conn">${icon('strava')} Connecter mon compte Strava</button></div>`;
  box.querySelector('#apiLink').onclick = (e) => {
    e.preventDefault();
    api.shell.open('https://www.strava.com/settings/api');
  };
  box.querySelector('#conn').onclick = async () => {
    const clientId = box.querySelector('#cid').value.trim();
    const clientSecret = box.querySelector('#csec').value.trim();
    if (!clientId) return toast('Renseignez le Client ID', 'warn');
    if (!clientSecret && !st.configured) return toast('Renseignez le Client Secret', 'warn');
    try {
      await api.strava.setCredentials({ clientId, clientSecret });
      const ns = await api.strava.connect();
      toast('Compte Strava connecté ✓', 'ok');
      renderStrava(box, ns);
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
  };
}
