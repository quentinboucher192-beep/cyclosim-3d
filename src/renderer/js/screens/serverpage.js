// What a server open to everybody needs: its rules, the rescue code, the reports, and
// the page of the person who manages it.
import { api } from '../api.js';
import { confirmDialog, esc, modal, promptDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum } from '../ui/format.js';
import * as group from '../cloud/group.js';
import { act, lineDialog, plural } from './clanpage.js';
import { installsCard } from './installs.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const again = (f) => (f ? f() : undefined);

export function legalDialog(parts) {
  modal({ title: 'Règles et données personnelles', wide: true, content: `<div class="cl-legal">${(parts || []).map((p) => `<h4>${esc(p.title)}</h4><ul>${p.text.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`).join('') || '<p>Ce serveur est privé : on n’y entre que sur invitation, et la personne qui le gère n’a pas encore écrit de règles.</p>'}</div>` });
}

// The line that gives the account back on a new computer: shown once
export function rescueDialog(url, code) {
  const line = `${url}#secours-${code}`;
  const m = modal({ title: 'Votre code de secours', content: `<p>Si ce PC tombe en panne ou change, cette ligne vous rend votre compte. <b>Elle n’est affichée qu’une fois</b> : gardez-la hors de ce PC, et ne la donnez à personne.</p>
    <input class="input" id="rsLine" style="width:100%" readonly value="${esc(line)}"><div class="row end gap" style="margin-top:14px"><button class="btn" id="rsCopy">${icon('copy', 15)} Copier</button><button class="btn primary" id="rsSave">${icon('download', 15)} Enregistrer dans un fichier</button></div>` });
  const $ = (s) => m.body.querySelector(s);
  $('#rsLine').onfocus = () => $('#rsLine').select();
  act($('#rsCopy'), async () => {
    await navigator.clipboard.writeText(line);
    toast('Ligne copiée.', 'ok');
  });
  act($('#rsSave'), async () => {
    const text = `CycloSim 3D : code de secours de votre compte\r\n\r\nSur un nouveau PC, ouvrez « Clans » et collez cette ligne :\r\n${line}\r\n\r\nNe la donnez à personne : elle ouvre votre compte.\r\n`;
    if (await api.files.save({ title: 'Code de secours', defaultName: 'cyclosim-code-de-secours.txt', filters: [{ name: 'Texte', extensions: ['txt'] }] }, text)) toast('Fichier enregistré. Copiez-le hors de ce PC.', 'ok');
  });
}

export async function reportDialog(way, what) {
  const reason = await promptDialog(`Signaler ${what} : pourquoi ? La personne qui gère le lira.`, '');
  if (!reason) return;
  await group.call('POST', `${way}/report`, { reason });
  toast('Signalement envoyé. Vous verrez ici ce qui a été décidé.', 'ok');
}

// ---------------------------------------------------------------- reports --
const KIND = { route: 'Parcours', clan: 'Clan', rider: 'Personne' };
export const reportsHtml = (list) => (list.length ? `<section class="card gr-part"><h3>${icon('flag', 18)} ${plural(list.length, 'signalement')}</h3><div class="list">${list.map((r) => `<div class="list-row"><div><span class="badge dim">${KIND[r.kind] || KIND.route}</span> <b>${esc(r.routeName)}</b> <span class="muted small">signalé par ${esc(r.by)} le ${day(r.created)}</span><div class="small">« ${esc(r.reason)} »</div></div>
  <div class="row gap"><button class="btn sm" data-keep="${esc(r.id)}">Rien à retirer</button>${r.kind === 'clan' || r.kind === 'rider' ? `<button class="btn sm" data-neutral="${esc(r.id)}">Remplacer le nom</button>` : ''}<button class="btn sm danger" data-drop="${esc(r.id)}">${r.kind === 'clan' ? 'Dissoudre' : r.kind === 'rider' ? 'Suspendre' : 'Retirer'}</button></div></div>`).join('')}</div></section>` : '');

const reasonOf = (title) => promptDialog(title, 'ne respecte pas les règles.');
export function wireReports(box, list, done) {
  const each = (key, run) => box.querySelectorAll(`[data-${key}]`).forEach((b) => act(b, () => run(list.find((r) => r.id === b.dataset[key]))));
  each('keep', async (r) => {
    await group.call('DELETE', `reports/${r.id}`);
    again(done);
  });
  each('neutral', async (r) => {
    const why = await reasonOf(`Remplacer « ${r.routeName} » par un nom neutre. Raison, que la personne lira :`);
    if (!why) return;
    await group.call('POST', `${r.kind === 'clan' ? 'clans' : 'riders'}/${r.route}/neutral`, { why });
    await group.call('DELETE', `reports/${r.id}?done=1`);
    again(done);
  });
  each('drop', async (r) => {
    if (r.kind === 'clan') {
      if (!(await confirmDialog(`Dissoudre le clan « ${r.routeName} » ? Ses membres gardent leur compte.`, { ok: 'Dissoudre', danger: true }))) return;
      await group.call('DELETE', `reports/${r.id}?done=1`);
      await group.call('DELETE', `clans/${r.route}`);
    } else {
      const why = await reasonOf(r.kind === 'rider' ? `Suspendre « ${r.routeName} ». Raison, que la personne lira :` : `Retirer « ${r.routeName} », avec ses classements. Raison, que son auteur lira :`);
      if (!why) return;
      if (r.kind === 'rider') {
        await group.call('PATCH', `riders/${r.route}`, { off: true, why });
        await group.call('DELETE', `reports/${r.id}?done=1`);
      } else await group.call('DELETE', `routes/${r.route}?why=${encodeURIComponent(why)}`);
    }
    again(done);
  });
}

// ------------------------------------------------- who manages the server --
export async function serverPage(box, { link, live, again: redo }) {
  box.innerHTML = '<div class="spinner"></div>';
  const [a, { reports }] = await Promise.all([group.call('GET', 'admin'), group.call('GET', 'reports')]);
  if (!live()) return;
  box.innerHTML = `
    <div class="gr-cols">
      <section class="card gr-part">
        <h3>${icon('users', 18)} Ce serveur</h3>
        <p>${[plural(a.members, 'compte'), plural(a.clans, 'clan'), `${fmtNum(a.routes)} parcours`, plural(a.efforts, 'passage')].join(' · ')}</p>
        <p class="muted small">${plural(a.today, 'inscription libre', 'inscriptions libres')} aujourd’hui${a.off ? ` · ${plural(a.off, 'compte suspendu', 'comptes suspendus')}` : ''}</p>
        <label class="check"><input type="checkbox" id="svOpen" ${a.open ? 'checked' : ''}><span><b>Ouvert à tous</b><small>Coché : toute personne qui a l’adresse du serveur crée un compte sans invitation. Décoché : il faut une invitation. Les comptes existants restent.</small></span></label>
        <div class="row gap"><button class="btn sm" id="svLine">${icon('copy', 14)} Adresse à donner</button></div>
      </section>
      <section class="card gr-part">
        <h3>${icon('info', 18)} Ce que la loi demande d’afficher</h3>
        <div class="form cl-one">
          <label>Adresse e-mail de contact, visible par tous<input class="input" id="svMail" maxlength="120" value="${esc(a.contact)}" placeholder="contact@…"></label>
          <label>Votre nom ou celui de votre société (vide : anonyme)<input class="input" id="svWho" maxlength="120" value="${esc(a.who)}"></label>
          <label>Inscriptions libres par jour, au plus<input class="input" id="svMost" type="number" min="1" max="5000" value="${a.most}"></label>
        </div>
        <p class="muted small">Prenez une adresse faite pour cela, pas la vôtre. L’anonymat est réservé aux particuliers sans activité commerciale, et l’hébergeur (Cloudflare) doit avoir votre identité. Faites relire ces textes avant d’ouvrir.</p>
        <div class="row gap"><button class="btn ghost" id="svRead">Lire les textes</button><button class="btn primary" id="svSave">Enregistrer</button></div>
      </section>
    </div>
    ${reportsHtml(reports)}
    <section class="card gr-part" id="svPcs"><div class="spinner"></div></section>
    <section class="card gr-part"><h3>${icon('user', 18)} Les comptes</h3><label class="search">${icon('search', 16)}<input class="input" id="svQ" placeholder="Chercher un nom"></label><div class="list" id="svList"></div></section>`;
  const $ = (s) => box.querySelector(s);
  wireReports(box, reports, redo);
  installsCard($('#svPcs')).catch((e) => ($('#svPcs').innerHTML = `<h3>${icon('pin', 18)} Installations</h3><p class="muted">${esc(e.message)}</p>`));
  const save = (more = {}) => group.call('PATCH', 'admin', { who: $('#svWho').value, contact: $('#svMail').value, most: +$('#svMost').value || 300, ...more });
  act($('#svSave'), async () => {
    await save();
    toast('Enregistré.', 'ok');
  });
  act($('#svRead'), async () => {
    await save();
    const { parts } = await group.call('GET', 'legal');
    if (parts) legalDialog(parts);
    else toast('Écrivez d’abord une adresse de contact.', 'warn');
  });
  act($('#svLine'), () => lineDialog('Adresse du serveur', link.url, a.open ? 'À coller dans l’onglet « Clans » pour créer un compte. La même adresse, dans un navigateur, montre les règles.' : 'Le serveur n’est pas ouvert à tous : avec cette adresse seule, on ne peut pas encore créer de compte.'));
  $('#svOpen').onchange = async (e) => {
    const on = e.target.checked;
    try {
      if (on && !(await confirmDialog('Ouvrir le serveur à tous ? Toute personne qui a l’adresse pourra créer un compte. L’adresse de contact et le nom écrits ici seront publics.', { ok: 'Ouvrir à tous' }))) return void (e.target.checked = false);
      await save({ open: on });
      toast(on ? 'Le serveur est ouvert à tous.' : 'Il faut de nouveau une invitation.', 'ok', 6000);
    } catch (x) {
      e.target.checked = !on;
      toast(x.message, 'error', 8000);
    }
  };
  let run = 0, wait = 0;
  const list = async () => {
    const mine = ++run, { riders } = await group.call('GET', `riders?q=${encodeURIComponent($('#svQ').value.trim())}`);
    if (mine !== run || !live()) return;
    $('#svList').innerHTML = riders.map((r) => `<div class="list-row"><div><b>${esc(r.name)}</b>${r.off ? ' <span class="badge">Suspendu</span>' : ''} <span class="muted small">${r.clan ? `${esc(r.clan)} · ` : ''}inscrit le ${day(r.created)}</span>${r.off ? `<div class="small">${esc(r.off)}</div>` : ''}</div>${r.id === link.me.id ? '<span class="muted small">vous</span>' : `<div class="row gap"><button class="btn sm" data-name="${esc(r.id)}">Remplacer le nom</button><button class="btn sm" data-off="${esc(r.id)}">${r.off ? 'Rendre le compte' : 'Suspendre'}</button><button class="btn sm danger" data-del="${esc(r.id)}">Supprimer</button></div>`}</div>`).join('') || '<div class="empty">Personne.</div>';
    const each = (key, go) => box.querySelectorAll(`[data-${key}]`).forEach((b) => act(b, async () => {
      if ((await go(riders.find((r) => r.id === b.dataset[key]))) !== false) await list();
    }));
    each('name', async (r) => {
      const why = await reasonOf(`Remplacer « ${r.name} » par un nom neutre. Raison, que la personne lira :`);
      return why ? group.call('POST', `riders/${r.id}/neutral`, { why }) : false;
    });
    each('off', async (r) => {
      if (r.off) return group.call('PATCH', `riders/${r.id}`, { off: false });
      const why = await reasonOf(`Suspendre « ${r.name} » : ses parcours et ses temps ne se voient plus. Raison, que la personne lira :`);
      return why ? group.call('PATCH', `riders/${r.id}`, { off: true, why }) : false;
    });
    each('del', async (r) => ((await confirmDialog(`Supprimer le compte « ${r.name} », ses parcours et ses temps, pour toujours ?`, { ok: 'Supprimer', danger: true })) ? group.call('DELETE', `riders/${r.id}`) : false));
  };
  $('#svQ').oninput = () => {
    clearTimeout(wait);
    wait = setTimeout(() => list().catch((e) => toast(e.message, 'error')), 300);
  };
  await list();
}
