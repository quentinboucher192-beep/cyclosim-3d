// "Musique" card of the settings screen: options + editable playlist.
import { api } from '../api.js';
import { state, defaultPlaylist } from '../state.js';
import { esc, toast, confirmDialog, promptDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { getMusic, trackLabel } from '../audio/player.js';
import { STYLES } from '../audio/gen.js';

let cleanup = null;

export function disposeMusicCard() {
  if (cleanup) cleanup();
  cleanup = null;
}

function energyDots(e) {
  const n = Math.round(1 + e * 4);
  return `<span class="energy" title="Énergie ${n}/5">${'<i class="on"></i>'.repeat(n)}${'<i></i>'.repeat(5 - n)}</span>`;
}

export function renderMusicCard(box) {
  disposeMusicCard();
  const M = state.settings.music;
  const music = getMusic();
  const save = () => state.save();

  box.innerHTML = `
    <div class="music-opts">
      <label class="check"><input type="checkbox" id="mEnabled"${M.enabled ? ' checked' : ''}> Musique pendant les sorties</label>
      <label class="check" title="Ordre aléatoire, sans répéter les derniers morceaux"><input type="checkbox" id="mShuffle"${M.shuffle ? ' checked' : ''}> Lecture aléatoire</label>
      <label class="check" title="Choisit des ambiances plus calmes ou plus rythmées selon vos watts, et les fait évoluer avec l’effort"><input type="checkbox" id="mAdaptive"${M.adaptive ? ' checked' : ''}> S’adapte à l’effort</label>
      <label class="check"><input type="checkbox" id="mPause"${M.pauseWithRide ? ' checked' : ''}> Pause avec la sortie</label>
    </div>
    <div class="music-beat"><label>Rythme des ambiances<select class="input" id="mTempo"><option value="free">Libre</option><option value="legs">Suit mes jambes (capteur de cadence)</option><option value="hold">Me donne la cadence à tenir</option></select></label><label id="mHoldL">Cadence<span><input type="range" id="mHold" min="60" max="110" step="1" value="${M.hold || 90}"> <b id="mHoldV"></b></span></label><p class="muted small" id="mTempoT"></p></div>
    <div class="music-vol">${icon('volume')}<input type="range" min="0" max="100" step="1" id="mVol" value="${M.volume}"><b id="mVolV">${M.volume} %</b></div>
    <div class="row between wrap gap" style="margin:14px 0 8px">
      <h4 style="margin:0">${icon('music', 14)} Playlist <span class="muted" id="mCount"></span></h4>
      <div class="row gap wrap">
        <button class="btn sm" id="mImport">${icon('plus', 14)} Importer des morceaux</button>
        <button class="btn sm ghost" id="mRestore">${icon('wave', 14)} Restaurer les ambiances</button>
      </div>
    </div>
    <ol class="playlist" id="mList"></ol>
    <p class="muted small">Les ambiances générées sont des musiques originales créées par le logiciel pendant que vous roulez : jamais deux fois la même. Ajoutez vos propres fichiers (MP3, M4A, AAC, OGG, OPUS, WAV, FLAC) : ils sont copiés dans le dossier des données. Glissez les lignes pour changer l’ordre. Pendant la sortie : <b>M</b> lecture / pause, <b>K</b> morceau précédent, <b>L</b> morceau suivant, <b>O</b> / <b>P</b> volume − / +.</p>`;

  const $ = (s) => box.querySelector(s);
  const list = $('#mList');

  const beat = () => {
    M.tempo = $('#mTempo').value;
    M.hold = +$('#mHold').value;
    $('#mHoldL').hidden = M.tempo !== 'hold';
    $('#mHoldV').textContent = `${M.hold} tr/min`;
    $('#mTempoT').textContent = { free: 'Chaque ambiance garde son propre tempo.', legs: 'La musique accélère et ralentit avec vous : vos pieds tombent sur le temps. Sans capteur de cadence, le tempo reste libre.', hold: 'La musique bat à la cadence choisie : posez vos pieds dessus. Aucun capteur nécessaire.' }[M.tempo];
  };
  $('#mTempo').value = ['legs', 'hold'].includes(M.tempo) ? M.tempo : 'free';
  $('#mTempo').onchange = $('#mHold').oninput = () => {
    beat();
    save();
  };
  beat();

  const draw = () => {
    const pl = M.playlist;
    const now = music.nowPlaying;
    const on = pl.filter((t) => t.on !== false).length;
    $('#mCount').textContent = `· ${on} actif${on > 1 ? 's' : ''} sur ${pl.length}`;
    if (!pl.length) {
      list.innerHTML = `<li class="empty" style="padding:18px">Playlist vide : importez des morceaux ou restaurez les ambiances.</li>`;
      return;
    }
    list.innerHTML = pl
      .map((t, i) => {
        const playing = now.track && now.track.id === t.id && now.playing;
        const gen = t.kind === 'gen';
        return `<li class="pl-row${t.on === false ? ' off' : ''}${playing ? ' playing' : ''}" draggable="true" data-i="${i}">
          <span class="pl-grip" title="Glisser pour déplacer">${icon('grip', 16)}</span>
          <input type="checkbox" class="pl-on" title="Inclure dans la playlist"${t.on !== false ? ' checked' : ''}>
          <span class="pl-kind ${gen ? 'gen' : 'file'}">${icon(gen ? 'wave' : 'music', 15)}</span>
          <span class="pl-name"><b title="Renommer">${esc(t.name || trackLabel(t))}</b><small>${gen ? 'Ambiance générée · ' + energyDots(STYLES[t.style]?.energy ?? 0.5) : 'Mon morceau'}</small></span>
          <button class="icon-btn pl-play" title="${playing ? 'Arrêter' : 'Écouter un extrait'}">${icon(playing ? 'pause' : 'play', 16)}</button>
          <button class="icon-btn pl-up" title="Monter"${i === 0 ? ' disabled' : ''}>${icon('up', 16)}</button>
          <button class="icon-btn pl-down" title="Descendre"${i === pl.length - 1 ? ' disabled' : ''}>${icon('down', 16)}</button>
          <button class="icon-btn pl-del" title="Retirer de la playlist">${icon('trash', 16)}</button>
        </li>`;
      })
      .join('');
  };

  const move = (from, to) => {
    const pl = M.playlist;
    if (to < 0 || to >= pl.length || from === to) return;
    const [t] = pl.splice(from, 1);
    pl.splice(to, 0, t);
    save();
    draw();
  };

  list.onclick = async (e) => {
    const row = e.target.closest('.pl-row');
    if (!row) return;
    const i = +row.dataset.i;
    const t = M.playlist[i];
    if (!t) return;
    if (e.target.closest('.pl-play')) {
      const now = music.nowPlaying;
      if (now.track && now.track.id === t.id && now.playing) music.stop(0.4);
      else music.play(t, { preview: true });
    } else if (e.target.closest('.pl-up')) move(i, i - 1);
    else if (e.target.closest('.pl-down')) move(i, i + 1);
    else if (e.target.closest('.pl-del')) {
      const file = t.kind === 'file';
      if (file && !(await confirmDialog(`Retirer « ${t.name} » de la playlist ? Le fichier copié dans le dossier des données sera supprimé.`, { ok: 'Retirer', danger: true }))) return;
      if (music.nowPlaying.track?.id === t.id) music.stop(0.3);
      M.playlist.splice(M.playlist.indexOf(t), 1);
      if (file) api.music.remove(t.file).catch(() => {});
      save();
      draw();
    } else if (e.target.closest('.pl-name b')) {
      const name = await promptDialog('Nom du morceau', t.name || trackLabel(t));
      if (name && name.trim()) {
        t.name = name.trim().slice(0, 120);
        save();
        draw();
      }
    }
  };
  list.onchange = (e) => {
    if (!e.target.classList.contains('pl-on')) return;
    const t = M.playlist[+e.target.closest('.pl-row').dataset.i];
    t.on = e.target.checked;
    save();
    draw();
  };

  // drag & drop reordering
  let dragFrom = -1;
  list.ondragstart = (e) => {
    const row = e.target.closest('.pl-row');
    if (!row) return;
    dragFrom = +row.dataset.i;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragFrom));
  };
  list.ondragover = (e) => {
    if (dragFrom < 0) return;
    e.preventDefault();
    const row = e.target.closest('.pl-row');
    list.querySelectorAll('.drop-before,.drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
    if (!row) return;
    const r = row.getBoundingClientRect();
    row.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
  };
  list.ondrop = (e) => {
    e.preventDefault();
    const row = e.target.closest('.pl-row');
    if (dragFrom < 0 || !row) return;
    const r = row.getBoundingClientRect();
    let to = +row.dataset.i + (e.clientY < r.top + r.height / 2 ? 0 : 1);
    if (to > dragFrom) to--;
    const from = dragFrom;
    dragFrom = -1;
    move(from, to);
  };
  list.ondragend = () => {
    dragFrom = -1;
    draw();
  };

  $('#mEnabled').onchange = (e) => {
    M.enabled = e.target.checked;
    save();
  };
  $('#mShuffle').onchange = (e) => {
    M.shuffle = e.target.checked;
    save();
  };
  $('#mAdaptive').onchange = (e) => {
    M.adaptive = e.target.checked;
    save();
  };
  $('#mPause').onchange = (e) => {
    M.pauseWithRide = e.target.checked;
    save();
  };
  $('#mVol').oninput = (e) => {
    music.setVolume(+e.target.value);
    $('#mVolV').textContent = M.volume + ' %';
  };
  $('#mVol').onchange = () => save();

  $('#mImport').onclick = async () => {
    try {
      const r = await api.music.import();
      if (r.tracks.length) {
        M.playlist.push(...r.tracks);
        await save();
        draw();
        toast(`${r.tracks.length} morceau${r.tracks.length > 1 ? 'x' : ''} ajouté${r.tracks.length > 1 ? 's' : ''} à la playlist`, 'ok');
      }
      if (r.errors.length) toast('Non importé : ' + r.errors.join(' · '), 'error', 9000);
    } catch (e) {
      toast('Import impossible : ' + e.message, 'error', 8000);
    }
  };
  $('#mRestore').onclick = () => {
    const have = new Set(M.playlist.map((t) => t.id));
    const missing = defaultPlaylist().filter((t) => !have.has(t.id));
    for (const t of M.playlist) if (t.kind === 'gen') t.on = true;
    M.playlist.push(...missing);
    save();
    draw();
    toast(missing.length ? `${missing.length} ambiance${missing.length > 1 ? 's' : ''} rajoutée${missing.length > 1 ? 's' : ''}` : 'Toutes les ambiances sont déjà dans la playlist (réactivées)', 'ok');
  };

  const onChange = () => draw();
  const onError = (e) => toast(e.detail, 'error', 6000);
  music.addEventListener('change', onChange);
  music.addEventListener('error', onError);
  cleanup = () => {
    music.removeEventListener('change', onChange);
    music.removeEventListener('error', onError);
    if (music.preview) music.stop(0.4);
  };
  draw();
}
