// « Sur ma montre »: a route as a course file for a Garmin watch, copied on it
// when it is plugged in as a disk, or saved with what to do next.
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
  let timer = 0, sent = false;
  const m = modal({
    title: 'Sur ma montre Garmin',
    onClose: () => clearTimeout(timer),
    content: `
      <p>Le tracé, l’altitude et les montées de <b>${esc(doc.name)}</b>, pour le suivre dehors.</p>
      <div class="tw-usb" id="twUsb" role="status"></div>
      <h4>Par câble, à la main</h4>
      <ol class="tw-steps"><li>Enregistrez le fichier : son dossier s’ouvre.</li><li>Dans l’Explorateur, ouvrez « Ce PC », votre montre, puis « GARMIN » et « NewFiles ».</li><li>Glissez-y le fichier, puis débranchez la montre.</li></ol>
      <button class="btn" id="twSave">${icon('download', 15)} Enregistrer le fichier</button>
      <h4>Sans câble</h4>
      <p class="muted">Enregistrez la trace GPX, puis importez-la sur le site Garmin Connect, dans vos parcours (pas dans vos activités). De là, envoyez-la à la montre : elle la reçoit par votre téléphone.</p>
      <button class="btn" id="twGpx">${icon('download', 15)} Enregistrer en GPX</button>
      <p class="muted small" style="margin-top:14px">Sur la montre, le parcours se trouve dans la navigation d’une activité vélo. Les modèles les plus simples, comme la Forerunner 55, ne savent pas suivre un parcours.</p>`,
  });
  const usb = m.body.querySelector('#twUsb');
  const look = async () => {
    const list = await api.watch.find().catch(() => []);
    if (!usb.isConnected || sent) return;
    const html = list.length
      ? list.map((w, i) => `<button class="btn primary" data-w="${i}">${icon('upload', 15)} Copier sur ${esc(w.name)}</button>`).join('')
      : '<span class="muted">Branchez la montre avec son câble USB. Si elle apparaît comme un disque, un bouton « Copier » s’affiche ici.</span>';
    if (usb._was !== html) {
      usb._was = usb.innerHTML = html;
      usb.querySelectorAll('[data-w]').forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try {
          await api.watch.put(list[+b.dataset.w].root, file, bytes);
          sent = true;
          usb.innerHTML = `<b>${icon('check', 16)} Copié.</b> Éjectez la montre, débranchez-la : elle range le parcours toute seule.`;
        } catch (e) {
          b.disabled = false;
          toast(e.message, 'error', 8000);
        }
      }));
    }
    timer = setTimeout(look, 2500);
  };
  void look();
  const keep = async (name, kind, ext, data) => {
    try {
      const p = await api.files.save({ title: 'Enregistrer pour la montre', defaultName: name, filters: [{ name: kind, extensions: [ext] }] }, data);
      if (p) await api.app.reveal(p);
    } catch (e) {
      toast('Échec de l’enregistrement : ' + (e.message || e), 'error');
    }
  };
  m.body.querySelector('#twSave').onclick = () => keep(file, 'Parcours Garmin', 'fit', bytes);
  m.body.querySelector('#twGpx').onclick = () => keep(base + '.gpx', 'Trace GPX', 'gpx', toGpx(doc.name, doc.points));
}
