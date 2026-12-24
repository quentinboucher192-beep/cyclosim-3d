// « Story »: a picture, or ten seconds of film, upright, with a title and the
// figures of the ride. Opened over the replay, which gives the pictures of the 3D.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtTime } from '../ui/format.js';
import { drawStory, storyFigures, STORY } from '../ui/storyart.js';
import { moments } from '../stats/moments.js';
import { photoTitle } from '../ride/photos.js';
import { openPhone } from '../ui/phonebox.js';

const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const SECONDS = 10, USUAL = ['distance', 'ascent', 'time', 'power', 'wkg', 'speed'];
const HOW = 'Instagram ne laisse pas un logiciel de PC publier dans la story d’un compte personnel : envoyez le fichier sur votre téléphone, puis ajoutez-le à votre story.';

/**
 * @param {{ doc, at: number, cameras: object[], camera: string,
 *   pose: (t, camera) => Promise<HTMLCanvasElement|null>, stateAt: (t) => object,
 *   film: (job) => void }} opts
 *   at: where the replay is (s); pose: the 3D upright at that time; film: leaves the
 *   dialog and makes the film { name, from, to, camera, write, after }
 */
export async function openStory({ doc, at, cameras, camera, pose, stateAt, film, onClose = null }) {
  const S = state.settings, all = storyFigures(doc), kg = (doc.profile && doc.profile.weightKg) || S.profile.weightKg;
  const kept = (S.story && S.story.figures) || USUAL, on = new Set(all.filter((f) => kept.includes(f.id)).map((f) => f.id));
  const list = await moments(doc, SECONDS), had = doc.photos ? await api.photos.read(doc.photos).catch(() => []) : [];
  const end = doc.samples.t[doc.samples.t.length - 1] || 0, here = { id: 'here', from: Math.max(0, Math.min(at, end - SECONDS)), label: `Là où « Revoir » est arrêté : ${fmtTime(at)}` };
  const spots = [...list, here], sub = `${DAY.format(new Date(doc.createdAt || doc.startedAt))} · CycloSim 3D`;
  let kind = 'photo', spot = at > 1 ? here : spots[0], picture = null, turn = 0, urls = [];
  const m = modal({
    title: 'Story pour Instagram',
    wide: true,
    onClose: () => {
      turn = -1;
      urls.forEach((u) => URL.revokeObjectURL(u));
      if (onClose) onClose();
    },
    content: `<div class="story"><div class="story-view"><canvas id="stView" width="${STORY[0]}" height="${STORY[1]}"></canvas><div class="story-wait" id="stWait">Préparation de l’image…</div></div>
      <div class="story-side">
        <div class="seg" id="stKind"><button data-v="photo" class="on">Photo</button><button data-v="film">Mini vidéo (${SECONDS} s)</button></div>
        <label>Titre<input class="input" id="stTitle" maxlength="80"></label>
        <label><span id="stSpotL">Moment de la sortie</span><select class="input" id="stSpot">${spots.map((s) => `<option value="${s.id}"${s === spot ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
        <label>Caméra<select class="input" id="stCam">${cameras.map((c) => `<option value="${c.id}"${c.id === camera ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
        <div id="stOwn"><span class="muted small">Ou une photo à vous, ou de la sortie</span><div class="story-photos"><label class="btn sm">${icon('upload', 14)} Choisir une photo<input type="file" id="stFile" accept="image/*" hidden></label></div></div>
        <div><span class="muted small">Statistiques, six au plus</span><div class="story-figs">${all.map((f) => `<label class="check"><input type="checkbox" data-id="${f.id}"${on.has(f.id) ? ' checked' : ''}> ${f.label}</label>`).join('')}</div></div>
        <p class="muted small" id="stSay">${HOW}</p>
        <button class="btn primary" id="stGo"></button>
        <button class="btn" id="stPhone" hidden>${icon('phone', 16)} La prendre sur mon téléphone</button>
      </div></div>`,
  });
  const $ = (s) => m.body.querySelector(s), view = $('#stView'), pen = view.getContext('2d');
  $('#stTitle').value = doc.name || doc.routeName || '';
  const words = () => ({ title: $('#stTitle').value.trim(), sub, figures: all.filter((f) => on.has(f.id)) });
  const live = (st) => ({ power: st.power, kg, speed: st.speed, grade: st.grade || 0 });
  const time = () => (kind === 'film' ? spot.from + SECONDS / 2 : spot === here ? at : spot.from + SECONDS / 2);
  const draw = () => {
    pen.fillStyle = '#0a0e1a';
    pen.fillRect(0, 0, view.width, view.height);
    drawStory(pen, view.width, view.height, { ...words(), image: picture, live: kind === 'film' ? live(stateAt(time())) : null });
  };
  // the 3D of the chosen moment
  const shoot = async () => {
    const mine = ++turn;
    $('#stGo').disabled = true;
    $('#stWait').hidden = false;
    const c = await pose(time(), $('#stCam').value).catch((e) => (console.warn('story', e), null));
    if (mine !== turn) return;
    $('#stWait').hidden = true;
    $('#stGo').disabled = false;
    if (!c) toast('L’image n’a pas pu être préparée.', 'error');
    picture = c;
    draw();
  };
  const own = async (blob) => {
    const mine = ++turn;
    try {
      const b = await createImageBitmap(blob);
      if (mine !== turn) return;
      picture = b;
      $('#stWait').hidden = true;
      $('#stGo').disabled = false;
      draw();
    } catch {
      toast('Cette image ne peut pas être lue.', 'error');
    }
  };
  for (const b of had) {
    const blob = new Blob([b], { type: 'image/jpeg' }), img = document.createElement('img');
    urls.push((img.src = URL.createObjectURL(blob)));
    img.alt = 'Photo de la sortie';
    img.onclick = () => own(blob);
    $('.story-photos').append(img);
  }
  $('#stFile').onchange = (e) => e.target.files[0] && own(e.target.files[0]);
  const show = () => {
    const f = kind === 'film';
    $('#stOwn').hidden = f;
    $('#stSpotL').textContent = f ? 'Passage filmé' : 'Moment de la sortie';
    $('#stGo').innerHTML = f ? `${icon('film')} Créer la mini vidéo` : `${icon('download')} Enregistrer la photo`;
  };
  m.body.querySelectorAll('#stKind button').forEach((b) => (b.onclick = () => {
    if (kind === b.dataset.v) return;
    kind = b.dataset.v;
    m.body.querySelectorAll('#stKind button').forEach((x) => x.classList.toggle('on', x === b));
    if (kind === 'film' && spots.length > 1) {
      spot = spots[0];
      $('#stSpot').value = spot.id;
    }
    show();
    void shoot();
  }));
  $('#stTitle').oninput = draw;
  $('#stSpot').onchange = (e) => {
    spot = spots.find((s) => s.id === e.target.value);
    void shoot();
  };
  $('#stCam').onchange = () => void shoot();
  m.body.querySelectorAll('[data-id]').forEach((c) => (c.onchange = () => {
    if (c.checked && on.size >= 6) {
      c.checked = false;
      return void toast('Six statistiques au plus : décochez-en une.', 'info');
    }
    if (c.checked) on.add(c.dataset.id);
    else on.delete(c.dataset.id);
    S.story = { figures: [...on] };
    state.save();
    draw();
  }));
  $('#stGo').onclick = async () => {
    if (kind === 'film') {
      const said = words();
      m.close();
      film({
        name: `Story ${photoTitle(doc).replace(/[\\/:*?"<>|]/g, ' ').slice(0, 70)}.mp4`,
        from: spot.from,
        to: spot.from + SECONDS,
        camera: $('#stCam').value,
        write: (ctx, w, h, st) => drawStory(ctx, w, h, { ...said, live: live(st) }),
        note: HOW,
      });
      return;
    }
    $('#stGo').disabled = true;
    try {
      draw();
      const blob = await new Promise((ok) => view.toBlob(ok, 'image/jpeg', 0.94));
      const file = await api.photos.story(photoTitle(doc), new Uint8Array(await blob.arrayBuffer()));
      $('#stSay').innerHTML = `<b>Story enregistrée</b> dans votre dossier Images.`;
      $('#stPhone').hidden = false;
      $('#stPhone').onclick = () => openPhone(file);
      toast('Story enregistrée ✓', 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(file) });
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
    $('#stGo').disabled = false;
  };
  show();
  draw();
  void shoot();
}
