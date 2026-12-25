// « Sur ma montre »: a route as a course file for a Garmin watch, copied on it
// when it is plugged in, or sent through the phone.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { CDA_PRESETS } from '../ride/session.js';
import { portionsOf } from '../route/portions.js';
import { paceRoute, timeAt } from '../stats/pacing.js';
import { encodeCourse } from '../io/course.js';
import { toGpx } from '../route/gpx.js';

const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function courseOf(doc, route) {
  const S = state.settings, P = S.profile, climbs = portionsOf(route, doc).list.filter((q) => q.kind === 'climb' && q.gain >= 40);
  const pace = paceRoute(route, { ftp: P.ftp || 200, kg: P.weightKg || 75, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr, effort: 1 });
  return encodeCourse({ name: doc.name, points: doc.points, length: route.length, climbs, timeAt: (s) => timeAt(pace, Math.min(s, route.length)) });
}

export function openToWatch(doc, route) {
  const bytes = courseOf(doc, route), base = plain(doc.name).replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'parcours', file = base + '.fit';
  let timer = 0, sent = false, busy = false;
  const m = modal({
    title: 'Sur ma montre Garmin',
    onClose: () => clearTimeout(timer),
    content: `
      <p>Le tracé, l’altitude et les montées de <b>${esc(doc.name)}</b>, pour le suivre dehors.</p>
      <div class="tw-usb" id="twUsb" role="status"></div>
      <h4>Sans câble, par Bluetooth</h4>
      <p class="muted">Une montre Garmin ne reçoit ses parcours en Bluetooth que de l’appli Garmin Connect de votre téléphone.</p>
      <button class="btn" id="twAir">${icon('bt', 15)} Envoyer par Garmin Connect</button>
      <ol class="tw-steps" style="margin-top:10px"><li>Le bouton range la trace dans vos téléchargements et ouvre vos parcours sur le site Garmin Connect.</li><li>Sur le site : « Importer », puis choisissez ce fichier, enregistrez le parcours et envoyez-le à l’appareil.</li><li>Ouvrez Garmin Connect sur le téléphone, près de la montre : elle le reçoit en Bluetooth.</li></ol>
      <details><summary>Enregistrer un fichier</summary>
      <p class="muted small">Pour le glisser vous-même dans « Ce PC », votre montre, « GARMIN », « NewFiles ». Enregistrez-le d’abord sur ce PC : Windows ne sait pas l’enregistrer directement dans la montre.</p>
      <div class="row gap wrap"><button class="btn sm" id="twSave">${icon('download', 14)} Parcours Garmin (.fit)</button><button class="btn sm" id="twGpx">${icon('download', 14)} Trace GPX</button></div></details>
      <p class="muted small" style="margin-top:14px">Sur la montre, le parcours se trouve dans la navigation d’une activité vélo. Les modèles les plus simples, comme la Forerunner 55, ne savent pas suivre un parcours.</p>`,
  });
  const usb = m.body.querySelector('#twUsb');
  const look = async () => {
    const list = await api.watch.find().catch(() => []);
    if (!usb.isConnected || sent) return;
    if (busy) return void (timer = setTimeout(look, 2500));
    const html = list.length
      ? list.map((w, i) => `<button class="btn primary" data-w="${i}">${icon('upload', 15)} Copier sur ${esc(w.name)}</button>`).join('')
      : '<span class="muted">Branchez la montre avec son câble USB et allumez-la : un bouton « Copier » s’affiche ici en quelques secondes.</span>';
    if (usb._was !== html) {
      usb._was = usb.innerHTML = html;
      usb.querySelectorAll('[data-w]').forEach((b) => (b.onclick = async () => {
        busy = b.disabled = true;
        const was = b.innerHTML;
        b.textContent = 'Copie en cours… ne débranchez pas';
        try {
          await api.watch.put(list[+b.dataset.w].root, file, bytes);
          sent = true;
          usb.innerHTML = `<b>${icon('check', 16)} Copié.</b> Débranchez la montre : elle range le parcours toute seule.`;
        } catch (e) {
          b.disabled = false;
          b.innerHTML = was;
          toast(e.message, 'error', 8000);
        } finally {
          busy = false;
        }
      }));
    }
    timer = setTimeout(look, 2500);
  };
  void look();
  const keep = async (name, kind, ext, data) => {
    try {
      const p = await api.files.save({ title: 'Enregistrer pour la montre', defaultName: name, filters: [{ name: kind, extensions: [ext] }] }, data);
      if (p) await api.shell.reveal(p);
    } catch (e) {
      toast('Échec de l’enregistrement : ' + (e.message || e), 'error');
    }
  };
  m.body.querySelector('#twAir').onclick = async () => {
    try {
      const p = await api.watch.keep(base + '.gpx', toGpx(doc.name, doc.points));
      await api.shell.open('https://connect.garmin.com/modern/courses');
      toast(`« ${p.name} » est dans vos téléchargements : importez-le sur la page qui s’ouvre.`, 'ok', 15000, { label: 'Voir le fichier', run: () => api.shell.reveal(p.path) });
    } catch (e) {
      toast('Échec de l’enregistrement : ' + (e.message || e), 'error');
    }
  };
  m.body.querySelector('#twSave').onclick = () => keep(file, 'Parcours Garmin', 'fit', bytes);
  m.body.querySelector('#twGpx').onclick = () => keep(base + '.gpx', 'Trace GPX', 'gpx', toGpx(doc.name, doc.points));
}
