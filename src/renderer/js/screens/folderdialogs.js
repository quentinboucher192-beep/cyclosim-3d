// Dialogs of the route folders: a name, a confirmation, and the small tree of
// "Déplacer vers…". All of them can be used without the mouse.
import { esc, fr, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { NAME_MAX, cleanName } from '../route/folders.js';

// A dialog that takes the focus, keeps Tab inside and gives the focus back.
function dialog({ title, content, onClose }) {
  const before = document.activeElement;
  const m = modal({
    title: fr(title),
    content,
    onClose: (v) => {
      if (before && before.isConnected) before.focus({ preventScroll: true });
      onClose(v);
    },
  });
  m.el.setAttribute('role', 'dialog');
  m.el.setAttribute('aria-modal', 'true');
  m.el.setAttribute('aria-label', title);
  m.el.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const all = [...m.el.querySelectorAll('button, input, [tabindex="0"]')].filter((x) => !x.disabled && x.tabIndex >= 0 && x.offsetParent);
    const from = e.shiftKey ? all[0] : all[all.length - 1], to = e.shiftKey ? all[all.length - 1] : all[0];
    if (document.activeElement !== from) return;
    e.preventDefault();
    to.focus();
  });
  return m;
}

/**
 * Asks for the name of a folder; what is wrong with it shows while typing.
 * @param {{title:string, where?:string, value?:string, ok:string, problem:(name:string) => string}} o
 * @returns {Promise<string|null>}
 */
export function askName({ title, where = '', value = '', ok, problem }) {
  return new Promise((resolve) => {
    const m = dialog({
      title,
      onClose: (v) => resolve(v || null),
      content: `
        ${where ? `<p class="muted fo-where">${icon('folder', 15)} <span>${esc(where)}</span></p>` : ''}
        <input class="input fo-name" maxlength="${NAME_MAX}" placeholder="Nom du dossier" aria-label="Nom du dossier" aria-describedby="foErr" spellcheck="false" value="${esc(value)}">
        <div class="fo-err" id="foErr" role="alert"></div>
        <div class="row end gap"><button class="btn ghost" data-v="0">Annuler</button><button class="btn primary" data-v="1">${esc(ok)}</button></div>`,
    });
    const inp = m.body.querySelector('input'), go = m.body.querySelector('[data-v="1"]');
    const check = () => {
      const why = problem(inp.value);
      // (an empty field says enough by itself)
      m.body.querySelector('.fo-err').textContent = cleanName(inp.value) ? fr(why) : '';
      inp.classList.toggle('bad', !!why && !!cleanName(inp.value));
      go.disabled = !!why;
      return !why;
    };
    const done = () => {
      if (check()) m.close(cleanName(inp.value));
    };
    inp.oninput = () => {
      check();
    };
    inp.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // (or the key would also press the button that gets the focus next)
      done();
    };
    go.onclick = done;
    m.body.querySelector('[data-v="0"]').onclick = () => m.close();
    check();
    inp.focus();
    inp.select();
  });
}

/**
 * @param {{title:string, lines:string[], ok:string, danger?:boolean}} o lines: plain text
 * @returns {Promise<boolean>}
 */
export function askConfirm({ title, lines, ok, danger = false }) {
  return new Promise((resolve) => {
    const m = dialog({
      title,
      onClose: (v) => resolve(!!v),
      content: `${lines.map((t) => `<p class="fo-line">${esc(fr(t))}</p>`).join('')}
        <div class="row end gap" style="margin-top:18px"><button class="btn ghost" data-v="0">Annuler</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div>`,
    });
    m.body.querySelectorAll('button').forEach((b) => (b.onclick = () => m.close(b.dataset.v === '1')));
    m.body.querySelector('[data-v="0"]').focus();
  });
}

/**
 * "Déplacer vers…": the tree of the folders, to choose one in.
 * @param {object} o
 * @param {string} o.title
 * @param {() => FolderTree} o.tree the tree as it is now (a folder can be made meanwhile)
 * @param {() => Map} o.counts see contents() in route/folders.js
 * @param {string|null} o.from the folder it opens on
 * @param {(id:string|null) => ({text:string, hard?:boolean, info?:boolean}|null)} o.problem why it
 *   cannot go there; hard: that line cannot even be chosen (a folder into itself); info: it is there already
 * @param {(name:string, parent:string|null) => Promise<string|null>} o.create makes a folder, returns its id
 * @returns {Promise<{id:string|null}|null>}
 */
export function pickFolder({ title, tree, counts, from = null, problem, create }) {
  return new Promise((resolve) => {
    let sel = from;
    // while a new folder is named: { parent, value, left }; left: another line
    // was chosen since (that line counts, the name waits in its place)
    let edit = null;
    const open = new Set([null, from, ...tree().path(from).map((f) => f.id)]);
    const onKey = (e) => {
      // Escape leaves the name being typed, not the whole dialog
      if (e.key !== 'Escape' || !edit) return;
      e.stopPropagation();
      edit = null;
      draw();
      box.focus();
    };
    const m = dialog({
      title,
      onClose: (v) => {
        window.removeEventListener('keydown', onKey, true);
        resolve(v || null);
      },
      content: `
        <div class="fo-tree" role="tree" tabindex="0" aria-label="Dossiers"></div>
        <div class="fo-why" role="status"></div>
        <div class="row between gap fo-foot">
          <button class="btn" data-a="new">${icon('folderPlus', 16)} Nouveau dossier</button>
          <div class="row gap"><button class="btn ghost" data-a="no">Annuler</button><button class="btn primary" data-a="ok">Déplacer ici</button></div>
        </div>`,
    });
    window.addEventListener('keydown', onKey, true);
    const box = m.body.querySelector('.fo-tree'), why = m.body.querySelector('.fo-why');
    const ok = m.body.querySelector('[data-a="ok"]'), add = m.body.querySelector('[data-a="new"]');

    // the lines on the screen, from top to bottom
    const lines = () => {
      const T = tree(), out = [];
      const walk = (id, level) => {
        out.push({ id, level, kids: T.children(id).length });
        if (edit && edit.parent === id) out.push({ edit: true, level: level + 1 });
        if (open.has(id)) for (const k of T.children(id)) walk(k.id, level + 1);
      };
      walk(null, 0);
      return out;
    };
    const lineHtml = (l, i) => {
      if (l.edit) {
        return `<div class="fo-row edit" style="--lv:${l.level}"><span class="fo-tw"></span>${icon('folderPlus', 18)}
          <input class="input" maxlength="${NAME_MAX}" placeholder="Nom du dossier" aria-label="Nom du nouveau dossier" spellcheck="false" value="${esc(edit.value)}">
          <button class="btn sm primary" data-a="make">Créer</button></div>`;
      }
      const T = tree(), p = problem(l.id), c = counts().get(l.id), hard = !!(p && p.hard);
      return `<div class="fo-row${hard ? ' off' : ''}" role="treeitem" id="foRow${i}" data-id="${esc(l.id ?? '')}" style="--lv:${l.level}" aria-level="${l.level + 1}"${l.kids ? ` aria-expanded="${open.has(l.id)}"` : ''}${hard ? ' aria-disabled="true"' : ''}>
        <span class="fo-tw">${l.kids && l.id !== null ? icon('chevron', 14) : ''}</span>${icon(l.id === null ? 'map' : 'folder', 18)}
        <span class="fo-row-name" title="${esc(T.label(l.id))}">${esc(T.label(l.id))}</span>
        <span class="muted small">${c && c.total ? c.total : ''}</span></div>`;
    };
    const naming = () => !!edit && !edit.left;
    const say = () => {
      const p = naming() ? null : problem(sel);
      why.textContent = p ? fr(p.text) : '';
      why.classList.toggle('info', !!(p && p.info));
      ok.disabled = !!p;
      const full = tree().addProblem(sel);
      add.disabled = naming() || !!full || !!(p && p.hard);
      add.title = full;
    };
    // The line chosen. The lines themselves stay: drawn again between the two
    // clicks of a double click, they would never get it.
    const mark = () => {
      for (const row of box.querySelectorAll('.fo-row[role]')) {
        const on = (row.dataset.id || null) === sel;
        row.classList.toggle('on', on);
        row.setAttribute('aria-selected', on);
        if (!on) continue;
        box.setAttribute('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest' });
      }
      say();
    };
    const draw = () => {
      const top = box.scrollTop;
      box.innerHTML = lines().map(lineHtml).join('');
      box.scrollTop = top;
      mark();
      const inp = box.querySelector('.edit input');
      if (inp) {
        inp.scrollIntoView({ block: 'nearest' });
        inp.oninput = () => {
          edit.value = inp.value;
          why.textContent = cleanName(inp.value) ? fr(tree().nameProblem(inp.value, edit.parent)) : '';
        };
        inp.onfocus = () => {
          if (!edit || !edit.left) return;
          edit.left = false;
          sel = edit.parent;
          mark();
          inp.oninput();
        };
      }
    };
    const choose = (id) => {
      const p = problem(id);
      if (p && p.hard) return;
      sel = id;
      if (edit) edit.left = true;
      mark();
    };
    let making = false;
    const make = async () => {
      if (making || !edit) return false; // (a double click, or Enter held down)
      const { value, parent } = edit;
      const bad = tree().nameProblem(value, parent);
      if (bad) {
        why.textContent = fr(bad);
        box.querySelector('.edit input').focus();
        return false;
      }
      making = true;
      const id = await create(value, parent);
      making = false;
      if (!id) return false;
      open.add(parent);
      edit = null;
      sel = id;
      draw();
      return true;
    };
    const done = async () => {
      // a name typed and not validated yet: made first, it is where one wants to go
      if (naming() && cleanName(edit.value)) {
        if (!(await make())) return;
      } else if (edit) {
        edit = null;
        draw();
      }
      if (!problem(sel)) m.close({ id: sel });
    };

    box.onclick = (e) => {
      if (e.target.closest('[data-a="make"]')) return void make().then((y) => y && box.focus());
      const row = e.target.closest('.fo-row[role]');
      if (!row) return;
      const id = row.dataset.id || null;
      if (e.target.closest('.fo-tw') && tree().children(id).length && id !== null) {
        if (!open.delete(id)) open.add(id);
        // the line chosen, or the name being typed, is not left hidden in a closed folder
        const hides = (x) => !open.has(id) && x !== id && tree().inside(id).has(x);
        if (hides(sel)) sel = id;
        if (edit && hides(edit.parent)) edit = null;
        draw();
      } else choose(id);
    };
    box.ondblclick = (e) => {
      if (e.target.closest('.fo-row[role]:not(.off)') && !e.target.closest('.fo-tw')) done();
    };
    box.onkeydown = (e) => {
      if (e.target.tagName === 'INPUT') {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        make().then((y) => y && box.focus());
        return;
      }
      if (e.target !== box) return;
      const all = lines().filter((l) => !l.edit), i = all.findIndex((l) => l.id === sel), here = all[i];
      const go = (list) => {
        const l = list.find((x) => !(problem(x.id) || {}).hard);
        if (l) choose(l.id);
      };
      if (e.key === 'ArrowDown') go(all.slice(i + 1));
      else if (e.key === 'ArrowUp') go(all.slice(0, i).reverse());
      else if (e.key === 'Home') go(all);
      else if (e.key === 'End') go(all.slice().reverse());
      else if (e.key === 'ArrowRight') {
        if (here.kids && !open.has(sel)) {
          open.add(sel);
          draw();
        } else if (here.kids) go(all.slice(i + 1));
      } else if (e.key === 'ArrowLeft') {
        if (here.kids && sel !== null && open.has(sel)) {
          open.delete(sel);
          draw();
        } else if (sel !== null) choose(tree().get(sel).parent);
      } else if (e.key === 'Enter') {
        if (!e.repeat) done(); // (still held down from the name just validated)
      } else return;
      e.preventDefault();
    };
    add.onclick = () => {
      edit = { parent: sel, value: edit ? edit.value : '', left: false };
      open.add(sel);
      draw();
      box.querySelector('.edit input').focus();
    };
    m.body.querySelector('[data-a="no"]').onclick = () => m.close();
    ok.onclick = done;
    draw();
    box.focus({ preventScroll: true });
  });
}
