// « Mes vélos », in the profile: choose the one to ride, and which one the parts found
// on the road go to (stats/parts.js).
import { state } from '../state.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { BIKES, build, PARTS, ride, shedOf } from '../stats/parts.js';

// changed(): another bike is ridden
export function mountBikes(el, changed) {
  const draw = () => {
    const d = shedOf(state.settings), many = Object.keys(PARTS).length;
    el.innerHTML = `<h4>Mes vélos</h4><p class="muted small">${d.build
      ? `Des pièces attendent au bord de vos parcours : roulez jusqu’à elles pour les ramasser. La prochaine est à ${fmtNum(d.left / 1000, 1)} km. Six pièces font un vélo.`
      : 'Collection complète : tous les vélos sont à vous.'} Un vélo ne change que l’image : la vitesse et les calculs restent les mêmes.</p>
      <div class="mb-row">${BIKES.map((k) => {
        const has = d.has(k.id), n = has ? many : d.got[k.id].length;
        return `<div class="mb${has ? '' : ' part'}${d.on === k.id ? ' on' : ''}${d.build === k.id ? ' build' : ''}"><div class="mb-pic"><img src="assets/bikes/${k.id}.webp" alt="" loading="lazy"></div><b>${esc(k.name)}</b><small class="muted">${esc(k.text)}</small>
          ${has ? '' : `<div class="mb-parts">${Object.entries(PARTS).map(([p, [name, path]]) => `<i class="${d.got[k.id].includes(p) ? 'got' : ''}" title="${esc(name)}${d.got[k.id].includes(p) ? ' : trouvé' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg></i>`).join('')}</div>`}
          ${has ? (d.on === k.id ? `<span class="mb-say">${icon('check', 13)} Sur la route</span>` : `<button class="btn sm primary" data-ride="${k.id}">Choisir</button>`) : d.build === k.id ? `<span class="mb-say">${n} sur ${many}, en construction</span>` : `<button class="btn sm" data-build="${k.id}">Construire celui-ci${n ? ` (${n} sur ${many})` : ''}</button>`}</div>`;
      }).join('')}</div>`;
    el.querySelectorAll('img').forEach((i) => (i.onerror = () => i.remove()));
    el.querySelectorAll('[data-ride]').forEach((b) => (b.onclick = async () => {
      ride(state.settings, b.dataset.ride);
      await state.save();
      draw();
      changed();
      toast(`Vélo ${BIKES.find((k) => k.id === b.dataset.ride).name} : il sera là à votre prochaine sortie.`, 'ok');
    }));
    el.querySelectorAll('[data-build]').forEach((b) => (b.onclick = async () => {
      build(state.settings, b.dataset.build);
      await state.save();
      draw();
    }));
  };
  draw();
}
