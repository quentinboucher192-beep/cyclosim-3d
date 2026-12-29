// « Mes vélos », in the profile: choose the one to ride, and which one the parts found
// on the road go to (stats/parts.js). One group per category, that opens and closes.
import { state } from '../state.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtNum } from '../ui/format.js';
import { award, BIKES, build, CATS, PARTS, ride, shedOf, wonText } from '../stats/parts.js';
import { palmares, rewards } from '../stats/palmares.js';
import { loadEveryRide } from '../stats/everyride.js';

// [id, title, bikes]: one group per category; the ones with a bike or two share the last
const GROUPS = (() => {
  const all = Object.entries(CATS).map(([cat, title]) => [cat, title, BIKES.filter((k) => k.cat === cat)]).filter(([, , l]) => l.length), few = all.filter(([, , l]) => l.length < 3);
  return few.length > 1 ? [...all.filter((g) => !few.includes(g)), ['few', few.map((g) => g[1]).join(', '), few.flatMap((g) => g[2])]] : all;
})();

// changed(): another bike is ridden
export function mountBikes(el, changed) {
  const open = new Set([GROUPS.find(([, , l]) => l.some((k) => k.id === shedOf(state.settings).on))[0]]);
  let trophies = null;
  // how a reward is won, and how far one is
  const how = (k) => {
    const t = trophies && trophies.find((x) => x.id === k.cat);
    return t ? `Récompense : l’or du trophée « ${esc(t.name)} ». ${esc(t.what)} : ${fmtNum(t.value, t.digits)} sur ${fmtNum(t.steps[2], t.steps[2] % 1 ? 1 : 0)}${t.unit ? ` ${t.unit}` : ''}.` : 'Récompense : l’or du trophée de cette catégorie (Palmarès).';
  };
  const draw = () => {
    const d = shedOf(state.settings), many = Object.keys(PARTS).length;
    el.innerHTML = `<h4>Mes vélos</h4><p class="muted small">${d.build
      ? `Des pièces attendent au bord de vos parcours : roulez jusqu’à elles pour les ramasser. La prochaine est à ${fmtNum(d.left / 1000, 1)} km. Six pièces font un vélo.`
      : 'Collection complète : tous les vélos sont à vous.'} Un vélo ne change que l’image : la vitesse et les calculs restent les mêmes.</p>
      ${GROUPS.map(([cat, title, l]) => `<details class="mb-cat" data-cat="${cat}"${open.has(cat) ? ' open' : ''}><summary>${icon('chevron', 16)}<b>${esc(title)}</b> <span class="muted">(${l.filter((k) => d.has(k.id)).length}/${l.length})</span></summary><div class="mb-row">${l.map((k) => {
        const has = d.has(k.id), n = has || k.reward ? many : d.got[k.id].length;
        return `<div class="mb${has ? '' : ' part'}${d.on === k.id ? ' on' : ''}${d.build === k.id ? ' build' : ''}"><div class="mb-pic"><img src="assets/bikes/${k.id}.webp" alt="" loading="lazy"></div><b>${esc(k.name)}</b><small class="muted">${esc(k.text)}</small>
          ${has || k.reward ? '' : `<div class="mb-parts">${Object.entries(PARTS).map(([p, [name, path]]) => `<i class="${d.got[k.id].includes(p) ? 'got' : ''}" title="${esc(name)}${d.got[k.id].includes(p) ? ' : trouvé' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg></i>`).join('')}</div>`}
          ${has ? (d.on === k.id ? `<span class="mb-say">${icon('check', 13)} Sur la route</span>` : `<button class="btn sm primary" data-ride="${k.id}">Choisir</button>`) : k.reward ? `<span class="mb-say gold">${icon('medal', 16)}<span>${how(k)}</span></span>` : d.build === k.id ? `<span class="mb-say">${n} sur ${many}, en construction</span>` : `<button class="btn sm" data-build="${k.id}">Construire celui-ci${n ? ` (${n} sur ${many})` : ''}</button>`}</div>`;
      }).join('')}</div></details>`).join('')}`;
    el.querySelectorAll('.mb-cat').forEach((c) => (c.ontoggle = () => (c.open ? open.add(c.dataset.cat) : open.delete(c.dataset.cat))));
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
  void loadEveryRide().then(async (all) => {
    const won = award(state.settings, rewards(all));
    for (const k of won) toast(wonText(k), 'ok', 14000);
    if (won.length) await state.save();
    trophies = palmares(all).trophies;
    if (el.isConnected) draw();
  }).catch((e) => console.warn('rewards', e));
}
