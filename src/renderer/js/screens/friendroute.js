// A shared route: its segments, their rankings, and the riders to ride against.
import { api } from '../api.js';
import { confirmDialog, esc, modal, promptDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { gradeColor } from '../ui/charts.js';
import { closeupHtml, overviewHtml, rangeEditor } from '../ui/rangeedit.js';
import { freeView } from '../views/cards.js';
import { crest } from '../ui/crest.js';
import { segmentFacts, SEGMENT_MIN } from '../stats/segments.js';
import { renameSegment } from '../stats/segmentlib.js';
import * as group from '../cloud/group.js';
import { suggestions } from './segmentedit.js';
import { mayStop, stopSharing } from './friendshare.js';
import { takeSegment } from './clansegs.js';
import { lookStrava, ownRow, ownStrava } from '../cloud/ownstrava.js';
import { saveRouteFromPoints } from './routes.js';
import { openSetup } from './setup.js';
import { findLead, noLead, putLead, sameStart, saveLead } from './runup.js';

const BY = [['time', 'Temps'], ['watts', 'Puissance'], ['wkg', 'W/kg']];
const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const none = '<span class="muted">—</span>';
let by = 'time', lastWho = 'all';

// What the picture of a card needs. (Mine or taken: the picture of my library)
export const viewOf = (r, local) => ({ id: local ? local.id : `grp-${r.id}`, name: r.name, source: 'friend', distance: r.distance, trk: r.trk, prof: r.prof });

// Puts a shared route in my library. -> the summary of the new one
export async function takeRoute(r) {
  const d = await group.detailOf(r.id, true);
  const { doc } = await saveRouteFromPoints(d.name, d.points, 'friend');
  const cloud = { id: r.id, by: d.owner };
  await api.routes.patchMeta(doc.id, { cloud });
  group.call('POST', `routes/${r.id}/taken`).catch(() => {});
  toast(`« ${d.name} » est dans vos parcours.`, 'ok', 5000);
  return { ...doc, cloud };
}

// The route to ride for this one: of a segment, with the kilometre that leads to it, so that one
// goes over its line at one's own speed. That one is made for the ride and is not shown: the
// route of the library stays as it is. own: my passage, when it is the one to beat.
export async function roadOf(r, { local = null, seg = null, own = null } = {}) {
  const all = await api.routes.all();
  // (it may have come into the library since the page was drawn)
  local ||= all.find((x) => !x.runFor && x.cloud && x.cloud.id === r.id) || null;
  if (r.kind !== 'segment') return local || takeRoute(r);
  const d = await group.detailOf(r.id), q = d.segments.find((s) => s.whole) || d.segments[0], had = all.find((x) => x.runFor === r.id), doc = had && (await api.routes.get(had.id));
  const good = doc && doc.lead && sameStart(doc.lead, d.points);
  if (good && !(own && ['route', 'map'].includes(doc.lead.from))) return had;
  const lead = await findLead(q, d.points, { own, seg });
  if (!lead) {
    if (good) return had;
    noLead();
    return local || takeRoute(r);
  }
  if (had) return await putLead(had.id, lead, d.points), had;
  return { id: await saveLead(d.name, lead, d.points, { runFor: r.id, relief: !!(local && local.terrain), source: 'friend', cloud: { id: r.id, by: d.owner } }) };
}

// From a card: against the first of the ranking, or against this member. seg: the same one in my « Segments »
export async function duelOn(r, { local, me, seg = null, member = null, own = null }) {
  const d = await group.detailOf(r.id, true), q = d.segments.find((s) => s.whole) || d.segments[0];
  let e = own && ownRow(own, q.id, me);
  if (!e) {
    const { rows, me: far } = await group.call('GET', `segments/${q.id}/ranking?by=time&who=${r.clan === null ? 'all' : 'clan'}`), mine = member ? null : ((await ownStrava(q, seg)) || {}).time;
    e = member ? rows.find((x) => x.member === member) || far : rows[0];
    if (mine && (!e || mine.ms < e.ms)) e = ownRow(mine, q.id, me);
  }
  if (!e) return void toast('Personne n’a encore de temps ici : roulez-le, vous serez le premier à battre.', 'info', 7000);
  await openSetup((await roadOf(r, { local, seg, own: e.own })).id, { rivals: [e.id], ...(e.own ? { own: e } : {}) });
}

export async function openShared(r, { local = null, me, onChange = null, at: first = null, link = null }) {
  let who = lastWho;
  let view = null, changed = false, at = null, detail = null, run = 0;
  // mine: my route. can: I may also put order there (the chief of the clan, a deputy)
  const mine = r.member === me.id, open = r.clan === null, can = mayStop(r, me), part = r.kind === 'segment';
  // (of a segment: the one of my « Segments »; `local` is its GPX in the library)
  let seg = part ? (await api.segments.list()).find((s) => s.cloud && s.cloud.id === r.id) || null : null;
  const strava = new Map(); // segment -> my best passages of Strava
  who = open ? who : 'clan';
  const m = modal({
    title: r.name,
    wide: true,
    onClose: () => {
      off();
      if (view) view.destroy();
      if (changed && onChange) onChange();
    },
    content: `
      <div class="gr-head">
        <div class="gr-view prof-wrap"></div>
        <div>
          <div class="summary-grid"><div><label>Distance</label><b>${fmtKm(r.distance, 1)}</b></div><div><label>Dénivelé +</label><b>${fmtNum(r.ascent)} m</b></div><div><label>Sommet</label><b>${fmtNum(r.maxEle)} m</b></div><div><label>Partagé par</label><b class="sm"><i class="gr-shirt" style="background:${/^#[0-9a-f]{6}$/i.test(r.shirt || '') ? r.shirt : '#9aa7c7'}"></i> ${esc(r.owner)}${mine ? ' (vous)' : ''}</b></div></div>
          <div class="row gap wrap gr-does">
            <button class="btn primary" id="frGo"></button>
            <button class="btn" id="frBeat" hidden></button>
            ${link && r.clan !== '-' ? `${part ? `<button class="btn" id="frMine"></button>` : `<button class="btn" id="frMeet">${icon('users', 15)} Rouler ensemble</button>`}` : ''}${can ? `<button class="btn" id="frName">${icon('edit', 15)} Renommer</button>${mine ? `<button class="btn" id="frTo">${icon('users', 15)} ${open ? 'Vu par tout le monde' : r.clan === '-' ? 'Vu par moi seulement' : 'Vu par mon clan'}</button>` : ''}<button class="btn danger" id="frDrop">${icon('trash', 15)} Ne plus partager</button>` : `<button class="btn ghost" id="frTell">${icon('info', 15)} Signaler</button>`}
          </div>
        </div>
      </div>
      <h4>${icon('flag', 16)} ${part ? 'Classement' : 'Classements'}</h4>
      <div class="sg-sug" id="frSegs"${part ? ' hidden' : ''}></div>
      <div class="toolbar gr-by"><span class="muted">Classer par</span><div class="seg" id="frBy">${BY.map(([v, t]) => `<button data-v="${v}" class="${v === by ? 'on' : ''}">${t}</button>`).join('')}</div>${open && me.clan ? `<span class="muted">Avec</span><div class="seg" id="frWho"><button data-v="all">Tout le monde</button><button data-v="clan">Mon clan</button></div>` : ''}<span class="grow"></span><span id="frSegActs"></span></div>
      <div id="frRank"><div class="spinner"></div></div>
      <p class="muted small" id="frLook" role="status"></p>`,
  });
  const $ = (s) => m.body.querySelector(s);
  // (my own times have just gone there)
  const off = group.onSync((v) => v.over && v.sent && detail && void rank());
  view = freeView($('.gr-head'), viewOf(r, local));
  const say = (e) => toast(e.message, 'error', 8000);
  const goText = () => ($('#frGo').innerHTML = local || part ? `${icon('play', 15)} Rouler` : `${icon('download', 15)} Ajouter à mes parcours`);
  goText();
  const mineText = () => $('#frMine') && Object.assign($('#frMine'), { innerHTML: seg ? `${icon('check', 15)} Dans vos segments` : `${icon('plus', 15)} Ajouter à mes segments`, disabled: !!seg });
  mineText();
  if ($('#frMine')) $('#frMine').onclick = async () => {
    try {
      $('#frMine').disabled = true;
      seg = await takeSegment(r);
      changed = true;
    } catch (e) {
      say(e);
    }
    mineText();
  };
  // (a duel needs the route in the library: it is put there on the way)
  const have = async (own = null) => {
    const road = await roadOf(r, { local, seg, own });
    if (part || local) return road;
    local = road;
    changed = true;
    goText();
    return road;
  };
  $('#frGo').onclick = async () => {
    try {
      const had = !!local || part, road = await have();
      if (had) {
        m.close();
        await openSetup(road.id);
      }
    } catch (e) {
      say(e);
    }
  };

  if ($('#frMeet')) $('#frMeet').onclick = async () => {
    m.close();
    await (await import('./meetspage.js')).proposeMeet({ link, route: r }).catch(say);
  };

  const segs = () => {
    $('#frSegs').innerHTML = detail.segments.map((s) => `<button class="btn sm ${s.id === at ? 'on' : ''}" data-id="${esc(s.id)}">${esc(s.name)}<small>${fmtKm(s.length, s.length < 10000 ? 1 : 0)}</small></button>`).join('') + (part || (open && !mine) ? '' : `<button class="btn sm ghost" id="frNew">${icon('plus', 13)} Nouveau segment</button>`);
    $('#frSegs').querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => {
      at = b.dataset.id;
      segs();
      void rank().then(fromStrava);
    }));
    if ($('#frNew')) $('#frNew').onclick = () => newSegment(detail, async (id) => {
      detail = await group.detailOf(r.id, true);
      at = id;
      changed = true;
      segs();
      await rank();
      group.soon(300);
    });
    const s = detail.segments.find((x) => x.id === at), acts = $('#frSegActs');
    acts.innerHTML = s && !s.whole && (s.member === me.id || can) ? `<button class="btn sm ghost" id="frSegDel">${icon('trash', 13)} Supprimer ce segment</button>` : '';
    if (acts.firstChild) acts.firstChild.onclick = async () => {
      if (!(await confirmDialog(`Supprimer le segment « ${s.name} » et son classement ?`, { ok: 'Supprimer', danger: true }))) return;
      try {
        await group.call('DELETE', `segments/${s.id}`);
        detail = await group.detailOf(r.id, true);
        at = detail.segments[0].id;
        changed = true;
        segs();
        await rank();
      } catch (e) {
        say(e);
      }
    };
  };

  // the first of the ranking, whatever it is sorted by
  let first1 = null;
  const beat = () => {
    const b = $('#frBeat');
    b.hidden = !first1;
    if (first1) b.innerHTML = `${icon('bike', 15)} Affronter ${first1.own || first1.member === me.id ? 'mon record' : esc(first1.name)} · ${fmtTime(first1.ms / 1000)}`;
  };
  // e: a line of the ranking, or one of my passages of Strava (made by ownRow)
  const duel = async (e, b) => {
    b.disabled = true;
    try {
      const road = await have(e.own);
      m.close();
      await openSetup(road.id, { rivals: [e.id], ...(e.own ? { own: e } : {}) });
    } catch (x) {
      b.disabled = false;
      say(x);
    }
  };
  $('#frBeat').onclick = () => void duel(first1, $('#frBeat'));

  async function rank() {
    const turn = ++run, s = detail.segments.find((x) => x.id === at), box = $('#frRank');
    try {
      const { rows, doubts, me: far } = await group.call('GET', `segments/${at}/ranking?by=${by}&who=${who}`);
      if (turn !== run || !m.body.isConnected) return;
      const acts = (e) => `${e.doubt ? '' : `<button class="btn sm" data-duel="${esc(e.id)}">${icon('bike', 14)} ${e.member === me.id ? 'Me défier' : 'Défier'}</button>`}${e.member === me.id || can && !mine || me.role === 'owner' ? `<button class="icon-btn" data-del="${esc(e.id)}" title="Retirer ce passage">${icon('trash', 14)}</button>` : ''}`;
      const about = (e, text) => (e.est ? `<span title="Watts estimés d’après la vitesse et la pente, comme dans vos segments">≈ ${text}</span>` : text);
      const line = (e, place, end = acts(e)) => `<tr class="${e.member === me.id ? 'mine' : ''}${e.own ? ' own' : ''}"><td class="num">${place}</td><td><i class="gr-shirt" style="background:${esc(e.shirt || '#9aa7c7')}"></i> ${esc(e.name)}${e.tag ? ` <span class="cl-tag">${esc(e.tag)}</span>` : ''}${e.own ? ' <span class="badge strava" title="Strava ne permet pas de montrer ses activités à d’autres personnes">Strava · vous seul</span>' : ''}${e.doubt ? ` <span class="badge dim" title="Écarté du classement">à vérifier : ${esc(e.doubt)}</span>` : ''}</td>
        <td class="num">${fmtTime(e.ms / 1000)}</td><td class="num">${fmtNum((s.length / e.ms) * 3600, 1)} km/h</td><td class="num">${e.watts == null ? none : about(e, `${fmtNum(e.watts)} W`)}</td><td class="num">${e.wkg == null ? none : about(e, fmtNum(e.wkg, 2))}</td><td>${day(e.day || e.date)}</td>
        <td class="end">${end}</td></tr>`;
      const held = (detail.held || {})[at];
      const consent = group.consent().records && (!open || group.consent().open);
      // (what comes from Strava is for the rider alone: added here, never sent)
      const e = (strava.get(at) || {})[by], ahead = (x) => (by === 'time' ? x.ms <= e.ms : x[by] != null && x[by] >= e[by]);
      const own = e && ![...rows.filter((x) => x.member === me.id), ...(far ? [far] : [])].some(ahead) ? { ...e, ...ownRow(e, at, me), member: me.id } : null, after = own ? rows.filter(ahead).length : -1;
      const lines = rows.map((x, i) => line(x, i + 1));
      if (own) lines.splice(after, 0, line(own, after < rows.length || rows.length < 50 ? `(${after + 1})` : '…', `<button class="btn sm" id="frOwn">${icon('bike', 14)} Me défier</button><button class="icon-btn" id="frWhy" title="Pourquoi moi seul ?">${icon('info', 14)}</button>`));
      first1 = after === 0 ? own : rows[0] || null;
      beat();
      box.innerHTML = (held ? `<div class="ss-held">${crest(held.look, 26)}<span>Tenu ce mois-ci par <b>${esc(held.name)}</b> en ${fmtTime(held.ms / 1000)}</span></div>` : '') + (lines.length || doubts.length
        ? `<table class="rec-table gr-rank"><thead><tr><th class="num">#</th><th>Cycliste</th><th class="num">Temps</th><th class="num">Vitesse</th><th class="num">Watts</th><th class="num">W/kg</th><th>Date</th><th></th></tr></thead><tbody>${lines.join('')}${far ? line(far, fmtNum(far.place)) : ''}${doubts.map((x) => line(x, '–')).join('')}</tbody></table>`
        : `<div class="empty">${by === 'time' ? 'Personne n’est encore classé ici.' : 'Personne n’a envoyé sa puissance sur ce segment.'}</div>`)
        + (consent ? '' : `<p class="muted small">Vos temps n’y sont pas : « Mon compte », puis « Envoyer mes temps ».</p>`);
      if (own) {
        $('#frOwn').onclick = () => void duel(own, $('#frOwn'));
        $('#frWhy').onclick = () => modal({ title: 'Ce temps vient de Strava', content: '<p>Strava interdit de montrer ses activités à quelqu’un d’autre que vous : ce temps s’affiche à sa place, mais seulement sur votre écran. Vous pouvez l’affronter comme les autres.</p><p>Pour qu’il compte pour tout le clan, donnez le fichier de votre montre : « Mon plan », « Envoyer une sortie », puis choisissez le FIT, GPX ou TCX. Dans « Mon compte », cochez « Compter aussi les fichiers de ma montre ».</p>' });
      }
      box.querySelectorAll('[data-duel]').forEach((b) => (b.onclick = () => void duel({ id: b.dataset.duel }, b)));
      box.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
        if (!(await confirmDialog('Retirer ce passage du classement ?', { ok: 'Retirer', danger: true }))) return;
        await group.call('DELETE', `efforts/${b.dataset.del}`).catch(say);
        void rank();
      }));
    } catch (e) {
      if (turn === run && m.body.isConnected) box.innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`;
    }
  }
  // My passages of Strava on the segment shown: those that are here already, then those of the account
  async function fromStrava() {
    const id = at, q = detail.segments.find((x) => x.id === id), gone = () => !m.body.isConnected || at !== id;
    if (strava.has(id)) return;
    const read = async () => {
      const found = await ownStrava(q, seg, gone);
      if (!found || gone()) return;
      strava.set(id, found);
      if (found.time) await rank();
    };
    try {
      await read();
      if (!gone() && (await lookStrava(detail, q, { say: (text) => !gone() && ($('#frLook').textContent = text), stop: gone })) && !gone()) await read();
    } catch (e) {
      console.warn('strava', e.message);
    }
    if (m.body.isConnected) $('#frLook').textContent = '';
  }
  m.body.querySelectorAll('#frBy button').forEach((b) => (b.onclick = () => {
    by = b.dataset.v;
    m.body.querySelectorAll('#frBy button').forEach((x) => x.classList.toggle('on', x === b));
    if (detail) void rank();
  }));

  const whoIs = () => m.body.querySelectorAll('#frWho button').forEach((x) => x.classList.toggle('on', x.dataset.v === who));
  whoIs();
  m.body.querySelectorAll('#frWho button').forEach((b) => (b.onclick = () => {
    lastWho = who = b.dataset.v;
    whoIs();
    if (detail) void rank();
  }));
  if (mine) $('#frTo').onclick = () => {
    const ways = [...(me.clan ? [['clan', 'Mon clan', 'Les membres de mon clan']] : []), ...(part ? [] : [['all', 'Tout le monde', 'Toutes les personnes qui ont un compte']]), ['me', 'Moi seulement', part ? 'Le segment et son classement sont gardés, mais cachés' : 'Le parcours et ses classements sont gardés, mais cachés']];
    const d = modal({ title: part ? 'Qui voit ce segment ?' : 'Qui voit ce parcours ?', content: `<div class="cl-does">${ways.map(([v, t, say]) => `<button class="btn" data-v="${v}">${t}</button><small>${say}</small>`).join('')}</div>` });
    d.body.querySelectorAll('button').forEach((b) => (b.onclick = async () => {
      try {
        await group.call('PATCH', `routes/${r.id}`, { to: b.dataset.v });
        d.close();
        changed = true;
        m.close();
        toast('C’est changé.', 'ok');
      } catch (e) {
        say(e);
      }
    }));
  };

  if (can) {
    $('#frName').onclick = async () => {
      const name = await promptDialog('Nom vu par les autres', r.name);
      if (!name || name.trim() === r.name) return;
      try {
        await group.call('PATCH', `routes/${r.id}`, { name: name.trim() });
        r.name = name.trim();
        if (seg && seg.cloud.mine) await renameSegment(seg, r.name);
        m.el.querySelector('.modal-head h2').textContent = r.name;
        changed = true;
      } catch (e) {
        say(e);
      }
    };
    $('#frDrop').onclick = async () => {
      try {
        if (!(await stopSharing(r, { local: part ? seg : local, me }))) return;
        changed = true;
        m.close();
      } catch (e) {
        say(e);
      }
    };
  } else
    $('#frTell').onclick = async () => {
      const reason = await promptDialog('Que faut-il savoir ? La personne qui gère le lira.', '');
      if (!reason) return;
      await group.call('POST', `routes/${r.id}/report`, { reason }).then(() => toast('Signalement envoyé.', 'ok'), say);
    };

  try {
    detail = await group.detailOf(r.id, true);
    if (!m.body.isConnected) return;
    at = (detail.segments.find((s) => s.id === first) || detail.segments[0]).id;
    segs();
    await rank();
    await fromStrava();
  } catch (e) {
    if (m.body.isConnected) $('#frRank').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`;
  }
}

// A part of the route with its own ranking, for everybody
function newSegment(detail, onDone) {
  const { route } = detail, k = detail.total / route.length, sug = suggestions(route, { points: detail.points });
  const m = modal({
    title: `Nouveau segment sur « ${detail.name} »`,
    wide: true,
    onClose: () => range.destroy(),
    content: `<div class="setup sg-edit">
      <label class="inline-label">Nom du segment<input class="input" id="sgName" maxlength="80"></label>
      ${overviewHtml}
      <div class="sg-sug" id="sgSug">${sug.slice(0, 24).map((o, i) => `<button class="btn sm" data-i="${i}"><i class="swatch" style="background:${gradeColor(o.avg)}"></i>${esc(o.name)}<small>${fmtKm(o.end - o.start, 1)}</small></button>`).join('')}</div>
      ${closeupHtml}
      <div class="row end gap" style="margin-top:16px"><div class="muted small grow">Tous ceux qui voient ce parcours voient ce segment et son classement.</div><button class="btn ghost" id="sgCancel">Annuler</button><button class="btn primary" id="sgSave">${icon('check', 16)} Créer le segment</button></div>
    </div>`,
  });
  const $ = (s) => m.body.querySelector(s), nameEl = $('#sgName');
  let named = false;
  const range = rangeEditor(m.body, {
    min: SEGMENT_MIN,
    facts: (a, b) => {
      const f = segmentFacts(route, a, b);
      return `<span><label>Longueur</label><b>${fmtKm(f.length, 2)}</b></span><span><label>Dénivelé +</label><b>${fmtNum(f.gain)} m</b></span><span><label>Pente moyenne</label><b>${fmtNum(f.avg, 1)} %</b></span><span><label>Pente max</label><b>${fmtNum(f.max, 1)} %</b></span>`;
    },
    onChange: () => {
      const near = sug.find((o) => Math.abs(o.start - range.start) < 30 && Math.abs(o.end - range.end) < 30);
      if (!named) nameEl.value = (near ? near.name : `Km ${fmtNum(range.start / 1000, 1)} à ${fmtNum(range.end / 1000, 1)}`).slice(0, 80);
    },
  });
  nameEl.oninput = () => (named = nameEl.value.trim() !== '');
  $('#sgSug').querySelectorAll('button').forEach((b) => (b.onclick = () => range.set(sug[+b.dataset.i].start, sug[+b.dataset.i].end)));
  $('#sgCancel').onclick = () => m.close();
  $('#sgSave').onclick = async () => {
    const b = $('#sgSave');
    b.disabled = true;
    try {
      const { id } = await group.call('POST', `routes/${detail.id}/segments`, { name: nameEl.value.trim(), a: range.start * k, b: Math.min(detail.total, range.end * k) });
      m.close();
      toast('Segment créé.', 'ok');
      await onDone(id);
    } catch (e) {
      b.disabled = false;
      toast(e.message, 'error', 8000);
    }
  };
  requestAnimationFrame(() => {
    range.load(route);
    const first = sug.find((o) => o.climb);
    range.set(...(first ? [first.start, first.end] : [0, Math.min(route.length, 2000)]));
  });
}
