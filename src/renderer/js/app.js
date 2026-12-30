// CycloSim 3D — application shell and navigation.
import { api } from './api.js';
import { app } from './ctx.js';
import { setMine } from './route/cols.js';
import { state } from './state.js';
import { weeklyBackup } from './screens/backup.js';
import { offerNews, openFinder } from './screens/finder.js';
import { DeviceManager, ROLES } from './ble/devices.js';
import { icon } from './ui/icons.js';
import { esc, toast } from './ui/dom.js';
import * as home from './screens/home.js';
import { openWelcome } from './screens/planwish.js';
import { offerCount } from './ui/counted.js';
import { intro, unseen } from './ui/intro.js';
import * as routes from './screens/routes.js';
import { giveBack } from './screens/runup.js';
import { cutRide } from './ride/journal.js';
import * as workouts from './screens/workouts.js';
import * as plan from './screens/plan.js';
import * as devicesScreen from './screens/devices.js';
import * as history from './screens/history.js';
import * as settings from './screens/settings.js';
import * as stats from './screens/stats.js';
import * as progress from './screens/progress.js';
import * as gpxmap from './screens/gpxmap.js';
import * as segments from './screens/segments.js';
import * as friends from './screens/friends.js';
import * as group from './cloud/group.js';
import * as profile from './screens/profile.js';
import * as perfScreen from './screens/perf.js';
import { openRide } from './screens/ride.js';
import { openReplay } from './screens/replay.js';
import { openPreview } from './screens/preview.js';
import { openWatch } from './screens/watch.js';
import { initUpdates } from './ui/updates.js';
import * as palmares from './screens/palmares.js';
import * as mymap from './screens/mymap.js';
import * as tiles3d from './screens/tiles3d.js';
import * as roadsigns from './screens/roadsigns.js';
import { phoneAgain } from './ui/phonebox.js';
import { screensStart } from './ui/screens.js';
import { keepCut, offerResume } from './ui/resume.js';
import { offerWeek } from './screens/weekbox.js';
import { loadRideMetas } from './stats/records.js';
import { completeSent } from './stats/sentpower.js';
import { softwareTrial } from './ui/software.js';
import { perf } from './perf/perf.js';
import { startWatch } from './perf/watch.js';
import { viewsRest } from './views/manager.js';
import { planPrograms, programsAway } from './world/programs.js';
import * as tabCounts from './ui/tabcounts.js';
import * as inbox from './cloud/inbox.js';

const TABS = [
  { id: 'home', label: 'Accueil', icon: 'home', mod: home },
  { id: 'routes', label: 'Parcours', icon: 'map', mod: routes },
  { id: 'gpxmap', label: 'Carte GPX', icon: 'satellite', mod: gpxmap },
  { id: 'signs', label: 'Feux et stops', icon: 'lights', mod: roadsigns },
  { id: 'tiles', label: 'Tuiles 3D', icon: 'layers', mod: tiles3d },
  { id: 'workouts', label: 'Séances', icon: 'chart', mod: workouts },
  { id: 'plan', label: 'Mon plan', icon: 'target', mod: plan },
  { id: 'devices', label: 'Appareils', icon: 'bt', mod: devicesScreen },
  { id: 'history', label: 'Historique', icon: 'clock', mod: history },
  { id: 'stats', label: 'Statistiques', icon: 'trophy', mod: stats },
  { id: 'progress', label: 'Progression', icon: 'trend', mod: progress },
  { id: 'palmares', label: 'Palmarès', icon: 'medal', mod: palmares },
  { id: 'mymap', label: 'Ma carte', icon: 'pin', mod: mymap },
  { id: 'segments', label: 'Segments', icon: 'flag', mod: segments },
  { id: 'friends', label: 'Clans', icon: 'users', mod: friends },
  { id: 'profile', label: 'Profil', icon: 'user', mod: profile },
  { id: 'perf', label: perfScreen.TAB, icon: 'gauge', mod: perfScreen },
  { id: 'settings', label: 'Réglages', icon: 'gear', mod: settings },
];

let current = null;
let ready = false, first = ''; // (a click on the menu while the application starts waits until it is ready)

function shell() {
  document.body.innerHTML = `
    <div id="shell">
      <aside class="sidebar">
        <div class="brand"><img src="assets/icon.png" alt=""><div>CycloSim <b>3D</b><small>Simulateur vélo</small></div><button class="icon-btn" id="finder" title="Rechercher (Ctrl + K)" aria-label="Rechercher">${icon('search', 17)}</button></div>
        <nav>${TABS.map((t) => `<button data-tab="${t.id}">${icon(t.icon, 20)}<span>${t.label}</span><b class="nav-n" hidden></b></button>`).join('')}</nav>
        <div class="update-banner" id="resumeBanner" hidden></div>
        <div class="update-banner" id="updateBanner" hidden aria-live="polite"></div>
        <div class="side-devices" id="sideDevices"></div>
        <div class="side-prep" id="sidePrep" title="En arrière-plan, pour que la prochaine sortie s’ouvre vite. Elle peut démarrer sans attendre." hidden><span></span><div class="ub-bar"><i></i></div></div>
        <div class="side-foot" id="sideFoot"></div>
      </aside>
      <main id="main"></main>
    </div>
    <div id="full"></div>`;
  document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => (ready ? navigate(b.dataset.tab) : mark((first = b.dataset.tab)))));
}

const mark = (id) => document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === id) && b.scrollIntoView({ block: 'nearest' }));

let turn = 0;
async function navigate(tab) {
  const t = TABS.find((x) => x.id === tab) || TABS[0], mine = ++turn;
  if (current && current.mod.dispose) current.mod.dispose();
  current = t;
  const ticket = perf.screen(t.id);
  mark(t.id);
  const main = document.getElementById('main');
  main.scrollTop = 0;
  try {
    await t.mod.render(main);
  } catch (e) {
    console.error(e);
    if (mine === turn) main.innerHTML = `<div class="notice warn">Erreur : ${esc(e.message)}</div>`;
  }
  perf.ready(t.id, ticket);
  tabCounts.opened(t.id);
  planPrograms();
}

function refreshSidebar() {
  const d = app.devices;
  const el = document.getElementById('sideDevices');
  if (!el) return;
  el.innerHTML = Object.entries(ROLES)
    .map(([role, r]) => {
      const s = d.slots[role];
      return `<div class="chip ${s.status}" title="${esc(r.label)}"><span class="dot"></span>${esc(s.status === 'connected' ? s.name : r.label)}</div>`;
    })
    .join('');
}

function showFull(on) {
  viewsRest(on); // (nothing is downloaded during a ride)
  if (on) setTimeout(profile.release);
  programsAway(on);
  document.getElementById('shell').style.display = on ? 'none' : '';
  document.getElementById('full').style.display = on ? '' : 'none';
}

async function main() {
  shell();
  const about = api.app.info(); // (asked for with the settings, not after them)
  about.catch(() => {});
  await state.load();
  setMine(state.settings.myCols);
  void phoneAgain();
  void screensStart();
  app.devices = new DeviceManager();
  app.navigate = navigate;
  app.refreshSidebar = refreshSidebar;
  app.devices.addEventListener('status', refreshSidebar);
  refreshSidebar();
  const info = await about;
  app.quiet = !!info.quiet; // (under test)
  app.version = info.version;
  document.getElementById('sideFoot').textContent = `v${info.version}`;
  initUpdates();
  softwareTrial(info);

  app.openRide = async (opts) => {
    if (!opts.resume) await keepCut();
    showFull(true);
    openRide(document.getElementById('full'), opts, () => {
      showFull(false);
      navigate('history');
    });
  };
  app.openReplay = (rideId, { back = null, ...opts } = {}) => {
    const page = document.getElementById('main'), top = page.scrollTop;
    showFull(true);
    openReplay(document.getElementById('full'), rideId, () => {
      showFull(false);
      if (!back) return navigate('history');
      // (the screen behind is as it was left)
      page.scrollTop = top;
      perf.ready(current.id, perf.screen(current.id));
      back();
    }, opts);
  };
  app.openPreview = (routeId, back, opts) => {
    const page = document.getElementById('main'), top = page.scrollTop;
    showFull(true);
    openPreview(document.getElementById('full'), routeId, (then) => {
      showFull(false);
      page.scrollTop = top;
      perf.ready(current.id, perf.screen(current.id));
      if (back) back();
      if (then) then();
    }, opts);
  };

  app.openWatch = (member) => {
    showFull(true);
    openWatch(document.getElementById('full'), member, () => {
      showFull(false);
      navigate('friends');
    });
  };

  const newcomer = state.settings.firstRun && !info.quiet && !info.softwareTrial;
  // (its film and a few words, once; what is asked at the opening waits for the end)
  const opened = unseen() && !info.quiet && !info.softwareTrial && !info.second ? intro() : Promise.resolve();
  if (state.settings.firstRun) {
    try {
      if (!(await api.routes.list()).length) await routes.seedDemoRoutes();
    } catch (e) {
      console.error(e);
    }
    state.settings.firstRun = false;
    state.settings.newsSeen = info.version; // (everything is new: nothing to announce)
    await state.save();
  }
  // the great classic climbs, added once (new installs and updates)
  if (!state.settings.classicsAdded) {
    try {
      const n = await routes.seedClassicRoutes();
      state.settings.classicsAdded = 1;
      await state.save();
      if (n && !newcomer) toast(`${n} cols ajoutés à vos parcours (Alpe d’Huez, Ventoux, Galibier…). Tous les autres : filtre « Cols » dans Parcours.`, 'ok', 9000);
    } catch (e) {
      console.error(e);
    }
  }
  showFull(false);
  if (info.second) {
    document.title = 'CycloSim 3D (compte de test)';
    document.querySelector('.brand small').textContent = 'Compte de test';
    document.getElementById('shell').classList.add('second');
  }
  document.getElementById('finder').onclick = () => openFinder(TABS);
  document.addEventListener('keydown', (e) => {
    // (never during a ride, a replay or over another window)
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k' || document.getElementById('shell').style.display === 'none') return;
    e.preventDefault();
    if (!document.querySelector('.modal-back')) void openFinder(TABS);
  });
  startWatch();
  // (the kilometre before a segment was written in its route: taken out, once)
  if ((await api.routes.all().catch(() => [])).some((r) => r.lead && !r.runFor)) {
    const cut = await cutRide(), names = await giveBack(cut && cut.head.routeId).catch((e) => (console.warn('road before a segment', e), []));
    if (names.length) toast(names.length > 1 ? `${names.length} parcours ont retrouvé leur vrai tracé, sans le kilomètre d’élan : ${names.map((n) => `« ${n} »`).join(', ')}.` : `« ${names[0]} » a retrouvé son vrai tracé, sans le kilomètre d’élan.`, 'ok', 10000);
  }
  ready = true;
  navigate(first || (await home.opening()));
  void opened.then(() => {
    if (newcomer) openWelcome(() => navigate('plan'));
    setTimeout(() => offerNews().catch((e) => console.warn('news', e)), 1500);
    setTimeout(() => offerWeek().catch((e) => console.warn('week', e)), 4000);
    setTimeout(() => offerCount().catch((e) => console.warn('count', e)), 9000); // (after what is asked above)
    offerResume().catch((e) => console.warn('resume', e)); // (a ride cut by a failure)
  });
  setTimeout(() => weeklyBackup().catch((e) => console.warn('backup', e)), 45000);
  // (records of the rides saved by an older version: brought up to date once)
  group.onSync((v) => v.over && v.sent && toast(`${v.sent > 1 ? `${v.sent} passages envoyés` : 'Un passage envoyé'} aux classements${v.doubts ? `, dont ${v.doubts} à vérifier (vous seul les voyez, et la personne qui gère)` : ''}.`, 'ok', 6000));
  group.soon(20000);
  tabCounts.start();
  inbox.start();
  // (then the rides of the plan sent before their best powers were kept)
  setTimeout(() => void loadRideMetas().then(() => completeSent()).then((n) => n && toast(n > 1 ? `Les records de ${n} sorties du plan comptent maintenant dans vos statistiques.` : 'Les records d’une sortie du plan comptent maintenant dans vos statistiques.', 'ok', 8000)).catch((e) => console.warn('records', e)), 4000);
  window.addEventListener('unhandledrejection', (e) => {
    const msg = e.reason && e.reason.message;
    if (msg && !/User cancelled|cancelled the requestDevice/i.test(msg)) toast(msg, 'error', 6000);
  });
}

main();
