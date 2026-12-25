// The backup of all the data, in the settings: made by hand or every week, put back.
import { api } from '../api.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDate, fmtNum } from '../ui/format.js';

const KINDS = { rides: ['sortie', 'sorties'], routes: ['parcours', 'parcours'], workouts: ['séance', 'séances'], segments: ['segment', 'segments'], tracks: ['tracé envoyé au plan', 'tracés envoyés au plan'] };
export const listed = (c) => Object.entries(KINDS).filter(([k]) => c[k]).map(([k, n]) => `${fmtNum(c[k])} ${n[c[k] > 1 ? 1 : 0]}`).join(', ');
const mo = (b) => (b < 1e5 ? '< 0,1 Mo' : `${fmtNum(b / 1e6, 1)} Mo`), say = (e) => String(e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export async function backupBox(el) {
  const c = await api.backup.conf();
  if (!el.isConnected) return;
  el.innerHTML = `<h4 style="margin:18px 0 4px">Sauvegarde</h4>
    <p class="muted small">Sorties, parcours, séances, segments, plan, profil et réglages dans un seul fichier, à garder sur une clé USB ou un autre disque. Vos connexions (Strava, clans), vos photos, vos vidéos et vos musiques n’y sont pas.</p>
    <div class="row gap wrap"><button class="btn primary" id="bkMake">${icon('download')} Sauvegarder maintenant</button><button class="btn" id="bkBack">${icon('undo')} Restaurer…</button></div>
    <label class="check" style="margin-top:12px"><input type="checkbox" id="bkAuto" ${c.auto && c.dir ? 'checked' : ''}> Sauvegarder toute seule une fois par semaine</label>
    ${c.dir ? `<p class="muted small">Dans ${esc(c.dir)} · les quatre dernières sont gardées${c.last ? ` · la dernière : ${fmtDate(new Date(c.last).toISOString())}` : ''} <button class="btn sm" id="bkDir">Changer de dossier</button></p>` : ''}
    <p class="muted small" id="bkSay" aria-live="polite"></p>`;
  const $ = (s) => el.querySelector(s), again = () => backupBox(el);
  const work = async (word, fn) => {
    const off = api.backup.onProgress((v) => ($('#bkSay').textContent = `${word} ${Math.round(v * 100)} %`));
    el.querySelectorAll('button, input').forEach((b) => (b.disabled = true));
    try {
      return await fn();
    } catch (e) {
      toast(esc(say(e)), 'error', 9000);
      return null;
    } finally {
      off();
      again();
    }
  };
  $('#bkMake').onclick = () => work('Sauvegarde…', async () => {
    const r = await api.backup.make();
    if (r) toast(`Sauvegarde faite : ${listed(r.counts) || 'réglages'} (${mo(r.bytes)}).`, 'ok', 9000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(r.file) });
  });
  $('#bkBack').onclick = async () => {
    try {
      const q = await api.backup.choose();
      if (q) ask(q, work);
    } catch (e) {
      toast(esc(say(e)), 'error', 9000);
    }
  };
  const folder = async () => {
    const r = await api.backup.folder();
    if (r) await work('Sauvegarde…', weeklyBackup);
    else again();
  };
  $('#bkAuto').onchange = async (e) => {
    if (e.target.checked && !c.dir) return folder();
    await api.backup.set({ auto: e.target.checked });
    if (e.target.checked) await work('Sauvegarde…', weeklyBackup);
    else again();
  };
  if ($('#bkDir')) $('#bkDir').onclick = folder;
}

function ask(q, work) {
  const more = listed(q.fresh);
  const m = modal({
    title: 'Restaurer une sauvegarde',
    content: `<p>Sauvegarde du <b>${fmtDate(q.date)}</b> : ${listed(q.counts) || 'aucune sortie ni parcours'}.</p>
      <p>${more ? `À ajouter ici : <b>${more}</b>.` : 'Tout ce qu’elle contient est déjà ici.'} Ce que vous avez déjà n’est ni modifié ni supprimé.</p>
      ${q.settings ? `<label class="check"><input type="checkbox" id="bkSet"> Reprendre aussi le profil, le plan et les réglages de cette sauvegarde</label><p class="muted small">Ils remplacent ceux d’aujourd’hui (poids, FTP, plan, garage…). À cocher sur un nouvel ordinateur ; à laisser vide pour seulement retrouver des sorties.</p>` : ''}
      <div class="row gap wrap end" style="margin-top:16px"><button class="btn" id="bkNo">Annuler</button><button class="btn primary" id="bkYes">Restaurer</button></div>`,
  });
  const box = m.body.querySelector('#bkSet'), yes = m.body.querySelector('#bkYes'), ready = () => (yes.disabled = !more && !(box && box.checked));
  if (box) box.onchange = ready;
  ready();
  m.body.querySelector('#bkNo').onclick = () => m.close();
  yes.onclick = () => {
    const settings = !!(box && box.checked);
    m.close();
    work('Restauration…', async () => {
      const r = await api.backup.restore(q.file, { settings });
      const word = `${listed(r.added) ? `Retrouvé : ${listed(r.added)}.` : ''}${r.bad ? ` ${r.bad} élément${r.bad > 1 ? 's' : ''} illisible${r.bad > 1 ? 's' : ''} laissé${r.bad > 1 ? 's' : ''} de côté.` : ''}`;
      if (!r.settings) return toast(word || 'Rien à ajouter.', r.bad ? 'warn' : 'ok', 9000);
      // (the settings in memory are the old ones: they must not be written over the new)
      toast(`${word} L’application redémarre avec les réglages retrouvés…`, 'ok', 9000);
      setTimeout(() => api.app.restart(), 1500);
    });
  };
}

// At the start of the application, and when the choice has just been made
export async function weeklyBackup() {
  const r = await api.backup.weekly();
  if (r && r.missing) toast(`Sauvegarde de la semaine non faite : le dossier ${esc(r.missing)} est introuvable (clé USB débranchée ?).`, 'warn', 9000);
  else if (r) toast(`Sauvegarde de la semaine faite (${mo(r.bytes)}).`, 'ok', 5000);
}
