// What the phone adds to the shell of the application: the bar at the bottom, the menu, the way
// back, the files opened from elsewhere, and the first words.
import { api } from 'src:api.js';
import { state } from 'src:state.js';
import { app } from 'src:ctx.js';
import { parseTrackFile } from 'src:route/gpx.js';
import { saveRouteFromPoints } from 'src:screens/routes.js';
import { modal, toast } from 'src:ui/dom.js';
import { icon } from 'src:ui/icons.js';
import { listed } from 'src:screens/backup.js';

const BAR = [['routes', 'Parcours', 'map'], ['gpxmap', 'Carte', 'satellite'], ['meteo', 'Météo', 'cloudsun'], ['plan', 'Mon plan', 'target'], ['menu', 'Menu', 'more']], T = window.__telephone;
const say = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export function begin(go) {
  const bar = document.createElement('div');
  bar.className = 'tel-bar';
  bar.innerHTML = BAR.map(([id, name, ic]) => `<button type="button" data-t="${id}">${icon(ic, 22)}<span>${name}</span></button>`).join('');
  document.body.append(bar);
  const menu = (on) => document.body.classList.toggle('tel-menu', on), past = [];
  let here = document.querySelector('nav button.active')?.dataset.tab || 'home', back = false;
  bar.querySelectorAll('button').forEach((b) => (b.onclick = () => (b.dataset.t === 'menu' ? menu() : go(b.dataset.t))));
  T.tab = (id) => {
    if (id !== here && !back) past.push(here);
    back = false;
    here = id;
    menu(false);
    document.getElementById('main').className = `tel-tab-${id}`;
    bar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === id));
  };
  T.tab(here);
  // the key « back » of the phone. -> true: something was closed
  T.retour = () => {
    const x = [...document.querySelectorAll('.modal-back .modal-x')].pop();
    if (x) return x.click(), true;
    if (document.querySelector('.modal-back')) return true;
    if (document.body.classList.contains('tel-menu')) return menu(false), true;
    const was = past.pop();
    if (!was) return false;
    back = true;
    go(was);
    return true;
  };
  app.meteo = (id) => {
    state.settings.phoneMeteo = id;
    void state.save();
    go('meteo');
  };

  // ---- files
  T.import = async (files) => {
    let last = null, n = 0;
    for (const f of files) {
      try {
        const p = parseTrackFile(f.text, f.name);
        last = (await saveRouteFromPoints(p.name, p.points)).doc;
        n++;
      } catch (e) {
        toast(`« ${f.name} » : ${say(e)}`, 'error', 8000);
      }
    }
    if (!last) return;
    toast(n > 1 ? `${n} parcours importés ✓` : `« ${last.name} » importé ✓`, 'ok');
    app.meteo(last.id);
  };
  T.gpx = async () => {
    try {
      const files = await api.files.open({ title: 'Importer', filters: [{ name: 'Traces', extensions: ['gpx', 'tcx'] }], multi: true });
      if (files && files.length) await T.import(files);
    } catch (e) {
      toast(say(e), 'error', 8000);
    }
  };
  const back2 = (q) => {
    const more = listed(q.fresh), m = modal({
      title: 'Reprendre ces données',
      content: `<p>Ce fichier contient : ${listed(q.counts) || 'des réglages'}.</p><p>${more ? `À ajouter sur ce téléphone : <b>${more}</b>.` : 'Tout est déjà sur ce téléphone.'} Rien n’est supprimé.</p>${q.settings ? '<label class="check"><input type="checkbox" id="tlSet" checked> Prendre aussi le profil et les réglages</label>' : ''}<div class="row gap end" style="margin-top:16px"><button class="btn primary" id="tlYes">Reprendre</button></div>`,
    });
    m.body.querySelector('#tlYes').onclick = async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Un instant…';
      try {
        const r = await api.backup.restore(q.file, { settings: !!m.body.querySelector('#tlSet')?.checked });
        toast(`${listed(r.added) ? `Retrouvé : ${listed(r.added)}.` : 'Tout était déjà là.'}`, 'ok', 6000);
        setTimeout(() => api.app.restart(), 1200);
      } catch (x) {
        m.close();
        toast(say(x), 'error', 9000);
      }
    };
  };
  const data = async () => {
    try {
      const q = await api.backup.choose();
      if (q) back2(q);
    } catch (e) {
      toast(say(e), 'error', 9000);
    }
  };
  T.recu = async () => {
    const files = JSON.parse(window.Pont.recu() || '[]'), gpx = [];
    for (const f of files) {
      if (/\.zip$/i.test(f.nom)) await api.phone.backupOf(f.fichier).then(back2, (e) => toast(say(e), 'error', 9000));
      else gpx.push({ name: f.nom, text: await api.phone.text(f.fichier) });
    }
    if (gpx.length) await T.import(gpx);
    return files.length;
  };
  // Leaves the application: where to? (hote.js)
  T.how = (name) => new Promise((done) => {
    const m = modal({
      title: 'Où l’envoyer ?',
      content: `<p class="muted small tel-file"></p><div class="tel-how"><button class="btn primary" data-v="save">${icon('download')} Enregistrer sur le téléphone</button><button class="btn" data-v="share">${icon('upload')} Partager…</button></div>`,
      onClose: (v) => done(v || null),
    });
    m.body.querySelector('.tel-file').textContent = name;
    m.body.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => m.close(b.dataset.v)));
  });

  // in the menu: the data of the computer
  const own = document.createElement('button');
  own.className = 'btn tel-data';
  own.innerHTML = `${icon('undo', 18)} Reprendre mes données`;
  own.onclick = data;
  document.querySelector('.sidebar nav').after(own);

  void T.recu().then((n) => {
    if (n || state.settings.phoneSeen) return;
    const m = modal({
      title: 'CycloSim 3D sur le téléphone',
      onClose: () => { // (not before: the page may open twice in a row)
        state.settings.phoneSeen = 1;
        void state.save();
      },
      content: `<p>Vos parcours, la carte GPX, la météo et votre plan. La 3D et le home trainer restent sur l’ordinateur.</p><div class="tel-how"><button class="btn primary" data-v="d">${icon('undo')} Reprendre mes données</button><button class="btn" data-v="g">${icon('upload')} Importer un GPX</button><button class="btn ghost" data-v="">Commencer sans rien</button></div>`,
    });
    m.body.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => {
      m.close();
      if (b.dataset.v === 'd') void data();
      if (b.dataset.v === 'g') void T.gpx();
    }));
  });
}

// The list of the map opens when one looks for something in it
document.addEventListener('focusin', (e) => e.target.id === 'gmFind' && e.target.closest('.gm-side').classList.add('open'));
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.gm-main') || e.target.closest('.gm-name')) setTimeout(() => {
    document.querySelector('.gm-side')?.classList.remove('open');
    if (document.activeElement?.id === 'gmFind') document.activeElement.blur();
  }, e.target.closest('.gm-name') ? 350 : 0);
});
