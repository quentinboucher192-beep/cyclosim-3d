// "Séances" screen: preset and custom workouts, editor, .zwo/.erg/.mrc import.
import { api } from '../api.js';
import { state } from '../state.js';
import { PRESET_WORKOUTS, BLOCK_TYPES, workoutStats, parseZwo, parseErgMrc, toZwo, newId } from '../workout/workout.js';
import { esc, toast, modal, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtDuration, fmtNum, fmtTime, parseTime } from '../ui/format.js';
import { drawWorkout, fitCanvas } from '../ui/charts.js';
import { attachWorkoutHover, hideWorkoutHover } from '../ui/workouthover.js';
import { buildCustomWorkout, GOALS, LEVELS } from '../workout/builder.js';

export const hoverData = (w) => () => ({ workout: w, ftp: state.settings.profile.ftp, weight: state.settings.profile.weightKg });

export function drawChart(canvas, w, size) {
  const { w: W, h: H } = fitCanvas(canvas, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  drawWorkout(ctx, 0, 0, W, H, w, state.settings.profile.ftp, null, { background: '#0e1526' });
}

async function saveWorkout(w) {
  const ftp = state.settings.profile.ftp;
  const st = workoutStats(w, ftp);
  w.createdAt = w.createdAt || new Date().toISOString();
  await api.workouts.save(w, { id: w.id, name: w.name, createdAt: w.createdAt, duration: st.total, description: w.description || '' });
}

let visit = 0; // what is still awaited is for nobody when the screen changes
let below = null; // draws the charts that are further down when they come near
export function dispose() {
  visit++;
  if (below) below.disconnect();
  below = null;
}

export async function render(root) {
  dispose();
  const mine = visit;
  hideWorkoutHover();
  const ftp = state.settings.profile.ftp;
  const metas = await api.workouts.list();
  const custom = (await Promise.all(metas.map((m) => api.workouts.get(m.id)))).filter(Boolean);
  if (mine !== visit) return;
  const all = [...custom, ...PRESET_WORKOUTS];
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Séances</h1><p class="muted">Intervalles et paliers de puissance (en % de FTP ou en watts). FTP actuelle : <b>${ftp} W</b> — modifiable dans Profil. Passez la souris sur un graphique pour voir la puissance.</p></div>
      <div class="actions">
        <button class="btn" id="imp">${icon('upload')} Importer .zwo / .erg / .mrc</button>
        <button class="btn" id="new" title="Construire une séance bloc par bloc">${icon('edit')} Éditeur vierge</button>
        <button class="btn primary" id="custom" title="Objectif, durée et niveau : la séance est construite pour vous">${icon('plus')} Séance sur mesure</button>
      </div>
    </header>
    <div class="cards">
      ${all
        .map((w) => {
          const st = workoutStats(w, ftp);
          return `<div class="card workout-card" data-id="${esc(w.id)}">
            <canvas class="wchart"></canvas>
            <div class="card-body">
              <div class="card-title">${w.preset ? '' : '<span class="badge">Perso</span> '}${esc(w.name)}</div>
              <div class="muted small clamp2">${esc(w.description || '')}</div>
              <div class="stats-row"><span>${icon('clock', 14)} ${fmtDuration(st.total)}</span><span>~${Math.round(st.tss)} TSS</span><span>IF ${fmtNum(st.if, 2)}</span><span>${Math.round(st.avg)} W moy.</span></div>
            </div>
            <div class="card-actions">
              <button class="btn primary ride">${icon('play', 14)} Rouler</button>
              ${w.preset ? `<button class="icon-btn dup" title="Copier pour modifier">${icon('copy', 16)}</button>` : `<button class="icon-btn edit" title="Modifier">${icon('edit', 16)}</button>`}
              <button class="icon-btn exp" title="Exporter en .zwo">${icon('download', 16)}</button>
              ${w.preset ? '' : `<button class="icon-btn del" title="Supprimer">${icon('trash', 16)}</button>`}
            </div>
          </div>`;
        })
        .join('')}
    </div>`;
  const charts = new Map(); // canvas -> its workout, as long as it is not drawn
  below = new IntersectionObserver((l) => l.forEach((e) => e.isIntersecting && draw(e.target, [e.boundingClientRect.width, e.boundingClientRect.height])), { root, rootMargin: '700px 0px' });
  const draw = (canvas, size) => {
    const w = charts.get(canvas);
    charts.delete(canvas);
    if (below) below.unobserve(canvas);
    if (w) drawChart(canvas, w, size);
  };
  requestAnimationFrame(() => {
    if (mine !== visit) return;
    // (all the sizes first: a single layout)
    const end = root.getBoundingClientRect().bottom, at = [...charts.keys()].map((c) => [c, c.getBoundingClientRect()]);
    for (const [c, r] of at) {
      if (r.top < end) draw(c, [r.width, r.height]);
      else below.observe(c);
    }
  });
  root.querySelectorAll('.workout-card').forEach((card) => {
    const w = all.find((x) => x.id === card.dataset.id);
    charts.set(card.querySelector('canvas'), w);
    attachWorkoutHover(card.querySelector('canvas'), hoverData(w));
    card.querySelector('.ride').onclick = () => chooseRouteThenRide(w);
    const dup = card.querySelector('.dup');
    if (dup) dup.onclick = () => editWorkout({ ...structuredClone(w), id: newId('wk'), preset: false, name: w.name + ' (copie)', createdAt: null }, () => render(root));
    const ed = card.querySelector('.edit');
    if (ed) ed.onclick = () => editWorkout(structuredClone(w), () => render(root));
    card.querySelector('.exp').onclick = async () => {
      const p = await api.files.save({ title: 'Exporter la séance', defaultName: w.name.replace(/[\\/:*?"<>|]/g, '') + '.zwo', filters: [{ name: 'Séance', extensions: ['zwo'] }] }, toZwo(w, ftp));
      if (p) toast('Séance exportée', 'ok');
    };
    const del = card.querySelector('.del');
    if (del)
      del.onclick = async () => {
        if (await confirmDialog(`Supprimer la séance « ${w.name} » ?`, { ok: 'Supprimer', danger: true })) {
          await api.workouts.remove(w.id);
          render(root);
        }
      };
  });
  root.querySelector('#new').onclick = () =>
    editWorkout({ id: newId('wk'), name: 'Ma séance', description: '', segments: [{ type: 'ramp', duration: 600, from: 45, to: 75, unit: '%', label: 'Échauffement' }, { type: 'intervals', repeat: 4, onDuration: 240, onPower: 105, offDuration: 180, offPower: 55, unit: '%' }, { type: 'ramp', duration: 300, from: 60, to: 40, unit: '%', label: 'Retour au calme' }] }, () => render(root));
  root.querySelector('#custom').onclick = () => customWorkout(() => render(root));
  root.querySelector('#imp').onclick = async () => {
    const files = await api.files.open({ title: 'Importer des séances', filters: [{ name: 'Séances', extensions: ['zwo', 'erg', 'mrc', 'xml'] }] });
    let n = 0;
    for (const f of files) {
      try {
        const w = /\.(erg|mrc)$/i.test(f.name) ? parseErgMrc(f.text, f.name) : parseZwo(f.text, f.name);
        await saveWorkout({ ...w, id: newId('wk') });
        n++;
      } catch (e) {
        toast(`${f.name} : ${e.message}`, 'error', 6000);
      }
    }
    if (n) {
      toast(`${n} séance${n > 1 ? 's' : ''} importée${n > 1 ? 's' : ''}`, 'ok');
      render(root);
    }
  };
}

export async function chooseRouteThenRide(w) {
  const routes = await api.routes.list();
  if (!routes.length) return toast('Importez d’abord un parcours.', 'warn');
  const m = modal({
    title: `Sur quel parcours rouler « ${w.name} » ?`,
    content: `<div class="list">${routes.map((r) => `<div class="list-row"><div><b>${esc(r.name)}</b><div class="muted">${(r.distance / 1000).toFixed(1).replace('.', ',')} km · ${r.ascent} m D+</div></div><button class="btn primary sm" data-id="${esc(r.id)}">Choisir</button></div>`).join('')}</div>`,
  });
  m.body.querySelectorAll('button[data-id]').forEach((b) => {
    b.onclick = async () => {
      m.close();
      const { openSetup } = await import('./setup.js');
      openSetup(b.dataset.id, { workoutId: w.id, workout: w });
    };
  });
}

// --------------------------------------------------------------- editor ---
function editWorkout(w, onSaved) {
  const ftp = state.settings.profile.ftp;
  const m = modal({
    title: 'Éditeur de séance',
    wide: true,
    onClose: hideWorkoutHover,
    content: `
      <div class="editor">
        <div class="row gap">
          <input class="input grow" id="wName" placeholder="Nom de la séance">
        </div>
        <textarea class="input" id="wDesc" rows="2" placeholder="Description (facultatif)" style="width:100%;margin-top:8px"></textarea>
        <canvas class="editor-chart"></canvas>
        <div class="muted small" id="wStats"></div>
        <div class="blocks" id="blocks"></div>
        <div class="row gap wrap" style="margin-top:10px">
          <span class="muted">Ajouter :</span>
          <button class="btn sm" data-add="steady">${icon('plus', 14)} Palier</button>
          <button class="btn sm" data-add="intervals">${icon('plus', 14)} Intervalles</button>
          <button class="btn sm" data-add="ramp">${icon('plus', 14)} Rampe</button>
          <button class="btn sm" data-add="free">${icon('plus', 14)} Libre</button>
        </div>
        <div class="row end gap" style="margin-top:18px">
          <button class="btn ghost" id="cancel">Annuler</button>
          <button class="btn primary" id="save">Enregistrer</button>
        </div>
      </div>`,
  });
  const B = m.body;
  const $ = (s) => B.querySelector(s);
  $('#wName').value = w.name;
  $('#wDesc').value = w.description || '';
  attachWorkoutHover($('.editor-chart'), hoverData(w));

  const pw = (val, unit) => (unit === 'W' ? `${Math.round(val)} W` : `${Math.round(val)} % (${Math.round((val / 100) * ftp)} W)`);
  const durInput = (k, v) => `<label>Durée<input class="input t" data-k="${k}" value="${fmtTime(v)}"></label>`;
  const powInput = (label, k, v) => `<label>${label}<input class="input num" type="number" data-k="${k}" value="${v}" step="1"></label>`;

  const refresh = () => {
    drawChart($('.editor-chart'), w);
    const st = workoutStats(w, ftp);
    $('#wStats').textContent = `Durée ${fmtDuration(st.total)} · TSS ~${Math.round(st.tss)} · IF ${fmtNum(st.if, 2)} · puissance moyenne ${Math.round(st.avg)} W · NP ${Math.round(st.np)} W`;
  };

  const renderBlocks = () => {
    $('#blocks').innerHTML = w.segments
      .map((b, i) => {
        const unitSel = b.type === 'free' ? '' : `<label>Unité<select class="input" data-k="unit"><option value="%" ${b.unit !== 'W' ? 'selected' : ''}>% FTP</option><option value="W" ${b.unit === 'W' ? 'selected' : ''}>Watts</option></select></label>`;
        let fields = '';
        if (b.type === 'steady') fields = durInput('duration', b.duration) + powInput('Puissance', 'power', b.power);
        else if (b.type === 'ramp') fields = durInput('duration', b.duration) + powInput('De', 'from', b.from) + powInput('À', 'to', b.to);
        else if (b.type === 'free') fields = durInput('duration', b.duration);
        else fields = `<label>Répétitions<input class="input num" type="number" min="1" data-k="repeat" value="${b.repeat}"></label>` + `<label>Effort<input class="input t" data-k="onDuration" value="${fmtTime(b.onDuration)}"></label>` + powInput('Puissance effort', 'onPower', b.onPower) + `<label>Récup<input class="input t" data-k="offDuration" value="${fmtTime(b.offDuration)}"></label>` + powInput('Puissance récup', 'offPower', b.offPower);
        const hint = b.type === 'steady' ? pw(b.power, b.unit) : b.type === 'ramp' ? `${pw(b.from, b.unit)} → ${pw(b.to, b.unit)}` : b.type === 'intervals' ? `${b.repeat} × ${fmtTime(b.onDuration)} à ${pw(b.onPower, b.unit)}` : 'puissance libre, pas d’ERG';
        return `<div class="block" data-i="${i}">
          <div class="block-type">${BLOCK_TYPES[b.type]}</div>
          <div class="block-fields"><label>Nom<input class="input" data-k="label" value="${esc(b.label || '')}" placeholder="${BLOCK_TYPES[b.type]}"></label>${fields}${unitSel}</div>
          <div class="block-hint muted small">${esc(hint)}</div>
          <div class="block-btns"><button class="icon-btn" data-act="dup" title="Dupliquer">${icon('copy', 14)}</button><button class="icon-btn" data-act="up" title="Monter">▲</button><button class="icon-btn" data-act="down" title="Descendre">▼</button><button class="icon-btn" data-act="del" title="Supprimer">${icon('x', 14)}</button></div>
        </div>`;
      })
      .join('');
    B.querySelectorAll('.block').forEach((el) => {
      const i = +el.dataset.i;
      const b = w.segments[i];
      el.querySelectorAll('[data-k]').forEach((inp) => {
        inp.onchange = () => {
          const k = inp.dataset.k;
          if (inp.classList.contains('t')) {
            const t = parseTime(inp.value);
            if (t == null || t < 0) return toast('Durée invalide (format mm:ss)', 'warn');
            b[k] = t;
          } else if (k === 'unit') {
            // convert values when switching between % and W
            const conv = (v) => (inp.value === 'W' ? Math.round((v / 100) * ftp) : Math.round((v / ftp) * 100));
            for (const f of ['power', 'from', 'to', 'onPower', 'offPower']) if (b[f] != null) b[f] = conv(b[f]);
            b.unit = inp.value;
          } else if (k === 'label') b.label = inp.value;
          else b[k] = Math.max(0, +inp.value || 0);
          renderBlocks();
        };
      });
      el.querySelectorAll('[data-act]').forEach((btn) => {
        btn.onclick = () => {
          const a = btn.dataset.act;
          if (a === 'del') w.segments.splice(i, 1);
          if (a === 'dup') w.segments.splice(i + 1, 0, structuredClone(b));
          if (a === 'up' && i > 0) [w.segments[i - 1], w.segments[i]] = [w.segments[i], w.segments[i - 1]];
          if (a === 'down' && i < w.segments.length - 1) [w.segments[i + 1], w.segments[i]] = [w.segments[i], w.segments[i + 1]];
          renderBlocks();
        };
      });
    });
    refresh();
  };

  B.querySelectorAll('[data-add]').forEach((b) => {
    b.onclick = () => {
      const t = b.dataset.add;
      const nb =
        t === 'steady' ? { type: 'steady', duration: 300, power: 75, unit: '%' } :
        t === 'ramp' ? { type: 'ramp', duration: 300, from: 50, to: 80, unit: '%' } :
        t === 'free' ? { type: 'free', duration: 600 } :
        { type: 'intervals', repeat: 5, onDuration: 60, onPower: 120, offDuration: 60, offPower: 50, unit: '%' };
      w.segments.push(nb);
      renderBlocks();
    };
  });
  $('#cancel').onclick = () => m.close();
  $('#save').onclick = async () => {
    w.name = $('#wName').value.trim() || 'Ma séance';
    w.description = $('#wDesc').value.trim();
    if (!w.segments.length) return toast('Ajoutez au moins un bloc', 'warn');
    delete w.preset;
    await saveWorkout(w);
    m.close();
    toast('Séance enregistrée', 'ok');
    onSaved && onSaved();
  };
  requestAnimationFrame(renderBlocks);
}


// ------------------------------------------------------- séance sur mesure ---
function customWorkout(onSaved) {
  const ftp = state.settings.profile.ftp;
  const opts = { goal: 'sweetspot', minutes: 60, level: 2, ...(state.settings.customWorkout || {}) };
  let w = null;
  const m = modal({
    title: 'Séance sur mesure',
    wide: true,
    onClose: hideWorkoutHover,
    content: `
      <div class="custom-wk">
        <div class="muted">Choisissez un objectif, une durée et un niveau : la séance (échauffement, corps de séance, retour au calme) est construite à partir de votre FTP (<b>${ftp}&nbsp;W</b>).</div>
        <div class="goal-grid">${GOALS.map((g) => `<button class="goal" data-goal="${g.id}" title="${esc(g.hint)}"><b>${esc(g.name)}</b><span>${esc(g.hint)}</span></button>`).join('')}</div>
        <div class="row gap wrap custom-opts">
          <label class="grow">Durée : <b id="cMinTxt"></b><input type="range" id="cMin" min="20" max="180" step="5"></label>
          <label>Niveau<div class="seg" id="cLvl">${LEVELS.map((l) => `<button data-lvl="${l.id}">${l.name}</button>`).join('')}</div></label>
        </div>
        <div class="card custom-preview">
          <div class="row between"><input class="input grow" id="cName"><span class="muted small" id="cStats"></span></div>
          <canvas class="editor-chart" id="cChart"></canvas>
          <div class="muted small" id="cDesc"></div>
        </div>
        <div class="row end gap" style="margin-top:14px">
          <button class="btn ghost" id="cEdit">${icon('edit', 14)} Retoucher dans l’éditeur</button>
          <button class="btn" id="cSave">Enregistrer</button>
          <button class="btn primary" id="cRide">${icon('play', 14)} Enregistrer et rouler</button>
        </div>
      </div>`,
  });
  const B = m.body;
  const $ = (q) => B.querySelector(q);
  const fmtMin = (v) => (v >= 60 ? `${Math.floor(v / 60)} h${v % 60 ? ' ' + String(v % 60).padStart(2, '0') : ''}` : `${v} min`);
  let nameTouched = false;
  const rebuild = () => {
    const prevName = w && nameTouched ? $('#cName').value : null;
    w = { id: newId('wk'), ...buildCustomWorkout({ ...opts, ftp }) };
    if (prevName) w.name = prevName;
    $('#cName').value = w.name;
    $('#cDesc').textContent = w.description;
    const st = workoutStats(w, ftp);
    $('#cStats').textContent = `${fmtDuration(st.total)} · TSS ~${Math.round(st.tss)} · IF ${fmtNum(st.if, 2)} · ${Math.round(st.avg)} W moy.`;
    B.querySelectorAll('.goal').forEach((b) => b.classList.toggle('on', b.dataset.goal === opts.goal));
    B.querySelectorAll('[data-lvl]').forEach((b) => b.classList.toggle('on', +b.dataset.lvl === opts.level));
    $('#cMin').value = opts.minutes;
    $('#cMinTxt').textContent = fmtMin(opts.minutes);
    requestAnimationFrame(() => drawChart($('#cChart'), w));
  };
  attachWorkoutHover($('#cChart'), () => (w ? { workout: w, ftp, weight: state.settings.profile.weightKg } : null));
  B.querySelectorAll('.goal').forEach((b) => (b.onclick = () => { opts.goal = b.dataset.goal; nameTouched = false; rebuild(); }));
  B.querySelectorAll('[data-lvl]').forEach((b) => (b.onclick = () => { opts.level = +b.dataset.lvl; rebuild(); }));
  $('#cMin').oninput = () => { opts.minutes = +$('#cMin').value; rebuild(); };
  $('#cName').oninput = () => { nameTouched = true; w.name = $('#cName').value; };
  const remember = () => {
    state.settings.customWorkout = { goal: opts.goal, minutes: opts.minutes, level: opts.level };
    state.save();
  };
  const finalW = () => {
    const out = structuredClone(w);
    out.name = $('#cName').value.trim() || w.name;
    delete out.custom;
    return out;
  };
  $('#cSave').onclick = async () => {
    remember();
    await saveWorkout(finalW());
    m.close();
    toast('Séance enregistrée dans vos séances', 'ok');
    onSaved && onSaved();
  };
  $('#cRide').onclick = async () => {
    remember();
    const out = finalW();
    await saveWorkout(out);
    m.close();
    onSaved && onSaved();
    chooseRouteThenRide(out);
  };
  $('#cEdit').onclick = () => {
    remember();
    const out = finalW();
    m.close();
    editWorkout(out, onSaved);
  };
  rebuild();
}
