// From a replay to its MP4. The 3D of the replay has gone (two landscapes do not
// fit in the memory of every computer): the one of the film is made here, the
// finest there is, whatever the quality of the game, behind a dialog that says
// how far it is and can stop everything at any time.
import { exportVideo } from './video.js';
import { openFilm, LANDS } from '../world/film.js';
import { api } from '../api.js';
import { modal } from '../ui/dom.js';
import { batteryLine } from '../ui/battery.js';
import { nameOf } from '../ui/quality.js';
import { noteError } from '../perf/watch.js';
import { fellInFilm } from '../world/losses.js';

// « 45 s », « 12 min », « 1 h 05 »
export function longFor(s) {
  if (s < 90) return `${Math.max(5, Math.round(s / 5) * 5)} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
export const weight = (mb) => (mb < 995 ? `${Math.max(1, Math.round(mb))} Mo` : `${(mb / 1000).toFixed(1).replace('.', ',')} Go`);

// name: of the file; size: [w, h]; video: the settings (fps, speed, look);
// from, to: part of the ride (s); stateAt(t): where the rider is, how fast…;
// write(ctx, w, h, state, world): the figures over the picture; path(): a new one;
// quality: of the game; world: what the landscape needs (colours, relief,
// camera); still: the picture shown meanwhile; leave(): the replay gives its
// place; onStop(f): how to stop it from outside.
// Returns what exportVideo does, and `plain` when the finest one did not hold.
export async function makeFilm({ name, size: [w, h], video, from, to, stateAt, write, path, quality, world, still, leave, onStop }) {
  const ctl = new AbortController(), stopped = () => ctl.signal.aborted, quick = video.look === 'quick', express = video.look === 'express';
  const pm = modal({
    title: 'Export de la vidéo MP4',
    closable: false,
    wide: true,
    content: `<div style="position:relative;display:grid;place-items:center">
        <div class="film-box" style="position:absolute;left:0;top:0;width:640px;height:${Math.round((640 * h) / w)}px;visibility:hidden;overflow:hidden"></div>
        <canvas class="export-preview" style="position:relative;width:auto;max-width:100%;max-height:52vh"></canvas>
      </div>
      <div class="row" style="margin:10px 0 0"><span class="q-badge q0" id="eQual"><i></i><b>Film en qualité ${nameOf(express ? 'medium' : 'high').toLowerCase()}</b><span>${express ? 'export express' : 'complète'}</span></span></div>
      <div class="progress big"><div class="bar" id="eBar"></div></div>
      <div class="row between"><span id="eTxt">Choix du fichier…</span><button class="btn danger sm" id="eCancel">Annuler</button></div>
      <p class="muted small" id="eNote" style="margin:10px 0 0">${express ? 'Chaque image est dessinée une seule fois, comme en jeu. La préparation prend environ une minute.' : 'La vidéo est redessinée image par image, avec tous les détails du paysage, quelle que soit la qualité choisie pour rouler. La préparation prend une à deux minutes.'} Vous pouvez utiliser l’ordinateur pendant ce temps : laissez CycloSim ouvert.</p>
      <p class="muted small" id="eBattery" style="margin:6px 0 0" hidden></p>`,
  });
  const $ = (s) => pm.body.querySelector(s), view = $('.export-preview'), pen = view.getContext('2d');
  const offBattery = batteryLine($('#eBattery'));
  view.width = Math.round(960 * Math.min(1, w / h));
  view.height = Math.round((view.width * h) / w);
  if (still) pen.drawImage(still, 0, 0, view.width, view.height);
  const say = (k, text) => {
    if (stopped()) return;
    $('#eBar').style.width = (k * 100).toFixed(1) + '%';
    $('#eTxt').textContent = text;
  };
  const stop = () => {
    ctl.abort();
    $('#eTxt').textContent = 'Arrêt…';
    $('#eCancel').disabled = true;
  };
  $('#eCancel').onclick = stop;
  onStop(stop);

  const { fps, speed } = video, dt = Math.min(speed, 3) / fps, ride = speed / fps, at = (i) => stateAt(Math.max(0, from + (i / fps) * speed));
  const lands = Object.keys(LANDS);
  // (ms for the drawings of a picture: a whole ride in real time has 90 000 of
  // them, each one is drawn fewer times)
  const pace = Math.max(60, Math.min(600, 108e5 / Math.max(1, ((to - from) / speed) * fps)));
  let film = null, land = 0, soft = 0, fresh = true, shownAt = 0, left = false, next = 0, lostAt = -1e9;
  // The rider and the eye at picture i (the wind and the clouds too: the same
  // ones however often a picture is made).
  const go = (i, jump) => film.go(at(i), { dt, ride, jump, time: 20 + i * dt });
  const cranks = []; // (where the pedals were in each picture)
  // (not the one after the last, or the first of all: the two seconds before it
  // go by, not drawn, so that the camera is where a longer film would have it)
  const roll = async (i) => {
    for (let j = i - 2 * fps; j < i && !stopped(); j++) await go(j, j === i - 2 * fps);
    if (i in cranks) film.world.rider.crankAngle = cranks[i];
    fresh = true;
    next = i;
  };
  // The landscape around picture i. (Made again in the middle of a film, when the
  // graphics card lost everything.)
  const open = async (i) => {
    for (; ; land++) {
      if (land >= lands.length) throw new Error('la carte graphique n’a pas pu préparer le paysage.');
      const best = lands[land] !== 'game' && !express;
      let far = 0; // (its bar only moves forward, as before a ride: more may be asked for on the way)
      try {
        const q = $('#eQual');
        q.classList.toggle('q0', best);
        q.classList.toggle('q1', !best);
        q.children[1].textContent = `Film en qualité ${nameOf(best ? 'high' : express ? 'medium' : quality).toLowerCase()}`;
        q.children[2].textContent = lands[land] === 'light' ? 'ombres simplifiées' : best ? 'complète' : express ? 'export express' : 'celle de votre jeu';
        if (!best && !express) $('#eNote').textContent = `La carte graphique n’a pas tenu la qualité maximale : le film est fait avec la qualité choisie pour rouler.${w * h > 2073600 ? ' En Full HD 1080p, la qualité maximale a plus de chances de tenir.' : ''} Vous pouvez utiliser l’ordinateur pendant ce temps : laissez CycloSim ouvert.`;
        film = await openFilm($('.film-box'), path(), { ...world, land: lands[land], quality, first: at(i), w, h, quick, express, speed, pace, stopped, say: (k, what) => say((far = Math.max(far, k)), `${best ? 'Préparation de la qualité maximale' : 'Préparation du paysage'} · ${what}`) });
        break;
      } catch (e) {
        if (stopped()) return;
        console.warn('film', lands[land], e);
        noteError('3d', `Film, préparation du paysage ${lands[land]} : ${e.message}`, /lost/.test(e.message) ? fellInFilm() : '');
      }
    }
    window.__film = film; // (looked at by the automated tests)
    if (film.soften) film.soften(soft);
    await roll(i);
  };
  // the picture that is ready, in the dialog
  const glance = () => {
    const now = performance.now();
    if (now - shownAt < (express ? 1500 : 700)) return;
    shownAt = now;
    if (film.show) film.show();
    pen.drawImage(film.show ? film.world.canvas : film.sheet, 0, 0, view.width, view.height);
  };
  const close = async () => {
    const f = film;
    film = null;
    if (f) await f.close();
  };
  try {
    api.power.keepAwake(true);
    const res = await exportVideo({
      fileName: name,
      width: w,
      height: h,
      fps,
      speed,
      tStart: from,
      tEnd: to,
      look: express ? 'express' : quick ? 'quick' : 'best',
      ahead: express ? 2 : 1,
      signal: ctl.signal,
      prepare: async (file) => {
        say(0, quick || express ? 'Préparation…' : 'Préparation de la qualité maximale…');
        left = true;
        await leave();
        // (the finest landscape takes up to 1.8 GB in a town, with its pictures:
        // short of memory, Windows would put the other programs on the disk. The
        // computer gets that of the replay back a little later: up to 4 s)
        for (let k = 0; k < 5 && !stopped(); k++) {
          const { memory } = await api.video.room(file);
          land = memory !== null && memory < 1100 + (250 * w * h) / 2073600 ? 1 : 0;
          if (!land || express) break;
          await new Promise((r) => setTimeout(r, 1000));
        }
        await open(0);
      },
      picture: async (i) => {
        while (!stopped()) {
          if (!film || film.lost) {
            // (twice in a few pictures: too much for it)
            if (film) noteError('3d', `La carte graphique a lâché la 3D : film, image ${i}, paysage ${lands[land]}`, fellInFilm());
            if (film && i - lostAt < 300) land++;
            lostAt = i;
            await close();
            await open(i);
            continue;
          }
          const st = at(i);
          try {
            if (i !== next) await roll(i);
            cranks[i] = film.world.rider.crankAngle;
            await go(i); // (no jump: `roll` has just been there)
            // (the figures of an express film: ten times a second, they are read
            // as well, and the page draws them slower than the landscape)
            if (!express || !film.ahead || fresh || i % Math.max(1, Math.round(fps / 10)) === 0 || st.ghosts) film.write((ctx) => write(ctx, w, h, st, film.world));
            const drawn = await film.picture(fresh ? null : dt, stopped);
            if (drawn && film.ahead && !film.lost) {
              fresh = false;
              next = i + 1;
              const f = film, bytes = f.bytes().then((b) => (f.lost ? null : b), () => null);
              glance();
              return { bytes };
            }
            const bytes = drawn && (await film.bytes());
            if (!bytes || film.lost) continue;
            fresh = false;
            next = i + 1;
            glance();
            return bytes;
          } catch (e) {
            if (!film.lost) throw e;
          }
        }
        return null;
      },
      soften: (k) => {
        soft = k;
        if (film && film.soften) film.soften(k);
      },
      finish: close,
      onProgress: ({ frame, frames, each, megabytes }) => {
        const rest = each === null ? '' : ` · reste environ ${longFor((each * (frames - frame)) / 1000)}`;
        say(frame / frames, `Image ${frame} / ${frames}${rest}${megabytes === null ? '' : ` · fichier d’environ ${weight(megabytes)}`}`);
        if (each !== null && frame === Math.min(frames, express ? 150 : 20)) video.took = { ...video.took, [video.look]: { ms: Math.round(each), size: w * h } };
      },
    });
    return res && { ...res, plain: !express && lands[land] === 'game' };
  } finally {
    api.power.keepAwake(false);
    offBattery();
    pm.close();
    delete window.__film;
    onStop(null, left);
  }
}
