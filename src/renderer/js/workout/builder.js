// "Séance sur mesure": builds a structured workout from an objective, a total
// duration and a level. The result is an ordinary workout (blocks in % FTP)
// that can be ridden, saved or refined in the editor.

export const GOALS = [
  { id: 'endurance', name: 'Endurance', hint: 'Zone 2, régulier : la base de l’entraînement.' },
  { id: 'tempo', name: 'Tempo', hint: 'Longs blocs soutenus à 80–86 % de la FTP.' },
  { id: 'sweetspot', name: 'Sweet spot', hint: 'Blocs à 88–93 % de la FTP : beaucoup de travail pour une fatigue raisonnable.' },
  { id: 'seuil', name: 'Seuil', hint: 'Efforts autour de la FTP pour la repousser.' },
  { id: 'overunder', name: 'Sur / sous le seuil', hint: 'Alternance 2 min sous la FTP / 1 min au-dessus.' },
  { id: 'vo2', name: 'VO2max', hint: 'Efforts de 2 à 4 min à 110–118 % de la FTP.' },
  { id: 'anaerobie', name: 'Anaérobie (30/30)', hint: 'Séries de 30 s intenses / 30 s faciles.' },
  { id: 'sprints', name: 'Sprints', hint: 'Sprints de 15 s à fond, en mode libre (sans ERG), longue récupération.' },
  { id: 'pyramide', name: 'Pyramide', hint: 'Efforts de plus en plus longs puis de plus en plus courts.' },
  { id: 'recup', name: 'Récupération', hint: 'Très facile, pour récupérer activement.' },
];

export const LEVELS = [
  { id: 1, name: 'Débutant' },
  { id: 2, name: 'Intermédiaire' },
  { id: 3, name: 'Confirmé' },
];

const S = (duration, power, label) => ({ type: 'steady', duration: Math.round(duration), power: Math.round(power), unit: '%', label });
const R = (duration, from, to, label) => ({ type: 'ramp', duration: Math.round(duration), from, to, unit: '%', label });
const I = (repeat, onDuration, onPower, offDuration, offPower, label) => ({ type: 'intervals', repeat, onDuration: Math.round(onDuration), onPower: Math.round(onPower), offDuration: Math.round(offDuration), offPower: Math.round(offPower), unit: '%', label });
const F = (duration, label) => ({ type: 'free', duration: Math.round(duration), label });

const mm = (sec) => {
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return s ? `${m} min ${String(s).padStart(2, '0')}` : `${m} min`;
};
const short = (sec) => (sec < 60 ? `${Math.round(sec)} s` : sec % 60 ? `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}` : `${sec / 60} min`);
const fmtTotal = (min) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}` : `${min} min`);

// Repetitions of (on + off) that fit in `avail` seconds. When even `lo`
// repetitions do not fit (short sessions), efforts and recoveries are
// shortened down to `minOn` / half their length before dropping repetitions.
function plan(avail, on, off, { lo = 1, hi = 20, minOn = 60, offRatio = null } = {}) {
  const count = () => Math.floor((avail + off * 0.3) / (on + off));
  let n = count();
  while (n < lo && on > minOn) {
    on = Math.max(minOn, on - (on > 600 ? 120 : 60));
    off = offRatio ? Math.round(on * offRatio) : Math.max(60, Math.min(off, Math.round(on / 2 / 30) * 30));
    n = count();
  }
  if (n < 1) {
    n = 1;
    on = Math.max(30, Math.round((avail * 0.6) / 30) * 30);
    off = Math.max(30, Math.round((avail - on) / 30) * 30);
  }
  return { n: Math.min(hi, n), on, off };
}

/**
 * @param {{goal:string, minutes:number, level:number, ftp:number}} o
 * @returns {{name:string, description:string, segments:object[], custom:object}}
 */
export function buildCustomWorkout({ goal = 'sweetspot', minutes = 60, level = 2, ftp = 250 } = {}) {
  minutes = Math.max(20, Math.min(240, Math.round(minutes)));
  level = Math.max(1, Math.min(3, level | 0));
  const L = level - 1;
  const total = minutes * 60;
  const intense = !['endurance', 'recup', 'tempo'].includes(goal);
  const W = (pct) => Math.round((pct / 100) * ftp);

  // warm-up, openers (intense sessions only), cool-down
  const pre = [];
  const wu = goal === 'recup' ? 300 : minutes >= 45 ? 600 : 420;
  pre.push(R(wu, 45, goal === 'recup' ? 55 : 72, 'Échauffement'));
  if (intense && minutes >= 45) pre.push(I(3, 30, 105, 30, 55, 'Ouvertures'));
  const cd = goal === 'recup' ? 300 : minutes >= 60 ? 480 : 300;
  const post = [R(cd, 60, 40, 'Retour au calme')];
  const used = [...pre, ...post].reduce((a, b) => a + blockSeconds(b), 0);
  let avail = Math.max(300, total - used);

  const main = [];
  let summary = '';
  let name = '';

  switch (goal) {
    case 'endurance': {
      const base = [65, 68, 70][L];
      if (L === 0) {
        main.push(S(avail, base, 'Endurance'));
        summary = `${mm(avail)} à ${base} % (${W(base)} W).`;
      } else {
        // blocks of endurance with short tempo surges to break the monotony
        const sp = L === 1 ? 82 : 86;
        const { n, on: block, off: surge } = plan(avail, 600, L === 1 ? 60 : 120, { hi: 24, minOn: 240 });
        main.push(I(n, block, base, surge, sp, 'Endurance'));
        summary = `${n} × (${mm(block)} à ${base} % / ${short(surge)} à ${sp} %) : ${W(base)} W avec des relances à ${W(sp)} W.`;
      }
      name = `Endurance ${fmtTotal(minutes)}`;
      break;
    }
    case 'tempo': {
      const p = [80, 83, 86][L];
      const { n, on, off } = plan(avail, [600, 900, 1200][L], 300, { hi: 6, minOn: 300 });
      main.push(I(n, on, p, off, 60, 'Tempo'));
      summary = `${n} × ${mm(on)} à ${p} % (${W(p)} W), récupération ${mm(off)}.`;
      name = `Tempo ${n} × ${on / 60} min`;
      break;
    }
    case 'sweetspot': {
      const p = [88, 90, 93][L];
      const { n, on, off } = plan(avail, [480, 720, 900][L], [240, 300, 300][L], { lo: 2, hi: 6, minOn: 240 });
      main.push(I(n, on, p, off, 55, 'Sweet spot'));
      summary = `${n} × ${mm(on)} à ${p} % (${W(p)} W), récupération ${mm(off)}.`;
      name = `Sweet spot ${n} × ${on / 60} min`;
      break;
    }
    case 'seuil': {
      const p = [95, 98, 102][L];
      const { n, on, off } = plan(avail, [360, 600, 900][L], [240, 300, 300][L], { lo: 2, hi: 5, minOn: 180 });
      main.push(I(n, on, p, off, 55, 'Seuil'));
      summary = `${n} × ${mm(on)} à ${p} % (${W(p)} W), récupération ${mm(off)}.`;
      name = `Seuil ${n} × ${on / 60} min`;
      break;
    }
    case 'overunder': {
      const over = [105, 108, 110][L], under = 95;
      let reps = [3, 4, 5][L], rest = 300;
      if (reps * 180 + rest > avail) { rest = 180; reps = Math.max(2, Math.min(reps, Math.floor((avail - rest) / 180))); }
      const sets = plan(avail, reps * 180, rest, { hi: 5, minOn: reps * 180 }).n;
      for (let k = 0; k < sets; k++) {
        main.push(I(reps, 120, under, 60, over, `Série ${k + 1}/${sets} : sous / sur`));
        main.push(S(rest, 55, 'Récupération'));
      }
      summary = `${sets} série${sets > 1 ? 's' : ''} de ${reps} × (2 min à ${under} % / 1 min à ${over} %), soit ${W(under)} W / ${W(over)} W, ${mm(rest)} de récupération entre les séries.`;
      name = `Sur / sous ${sets} × ${reps * 3} min`;
      break;
    }
    case 'vo2': {
      const p = [110, 115, 118][L], on0 = [120, 180, 240][L];
      const { n, on, off } = plan(avail, on0, on0, { lo: 3, hi: 8, minOn: 120, offRatio: 1 });
      main.push(I(n, on, p, off, 50, 'VO2max'));
      summary = `${n} × ${mm(on)} à ${p} % (${W(p)} W), récupération ${mm(off)} à 50 %.`;
      name = `VO2max ${n} × ${on / 60} min`;
      break;
    }
    case 'anaerobie': {
      const p = [125, 135, 145][L];
      let reps = [6, 8, 10][L], rest = 300;
      if (reps * 60 + rest > avail) { rest = 180; reps = Math.max(4, Math.min(reps, Math.floor((avail - rest) / 60))); }
      const sets = plan(avail, reps * 60, rest, { hi: 4, minOn: reps * 60 }).n;
      for (let k = 0; k < sets; k++) {
        main.push(I(reps, 30, p, 30, 50, `Série ${k + 1}/${sets} : 30/30`));
        if (k < sets - 1) main.push(S(rest, 55, 'Récupération'));
      }
      summary = `${sets} série${sets > 1 ? 's' : ''} de ${reps} × 30 s à ${p} % (${W(p)} W) / 30 s faciles, ${mm(rest)} entre les séries.`;
      name = `30/30 ${sets} × ${reps}`;
      break;
    }
    case 'sprints': {
      let rest = [300, 240, 180][L];
      if (3 * (15 + rest) > avail) rest = Math.max(90, Math.floor((avail / 3 - 15) / 30) * 30);
      const n = Math.max(2, Math.min(12, Math.floor((avail + rest * 0.3) / (15 + rest))));
      for (let k = 0; k < n; k++) {
        main.push(F(15, `Sprint ${k + 1}/${n} à fond`));
        main.push(S(rest, 55, 'Récupération'));
      }
      summary = `${n} sprints de 15 s à fond (mode libre, sans ERG), ${mm(rest)} de récupération à 55 %.`;
      name = `Sprints ${n} × 15 s`;
      break;
    }
    case 'pyramide': {
      const small = L === 0 || avail < 16 * 1.5 * 45;
      const steps = small ? [1, 2, 3, 2, 1] : [1, 2, 3, 4, 3, 2, 1];
      const pcts = small ? [[100, 103, 106, 103, 100], [102, 106, 110, 106, 102], [104, 109, 114, 109, 104]][L] : L === 1 ? [100, 104, 107, 110, 107, 104, 100] : [104, 108, 112, 115, 112, 108, 104];
      // scale the step unit (1 min by default) so the pyramid fills the time
      const units = steps.reduce((a, b) => a + b * 1.5, 0); // effort + half of it as recovery
      const unit = Math.max(20, Math.min(120, Math.floor(avail / units / 15) * 15 || 20));
      steps.forEach((k, i) => {
        main.push(S(k * unit, pcts[i], i === steps.indexOf(Math.max(...steps)) ? 'Sommet' : `Palier ${i + 1}`));
        if (i < steps.length - 1) main.push(S(Math.max(30, (k * unit) / 2), 55, 'Récupération'));
      });
      summary = `Efforts de ${steps.map((k) => short(k * unit)).join(' – ')} de ${Math.min(...pcts)} à ${Math.max(...pcts)} % (${W(Math.min(...pcts))} à ${W(Math.max(...pcts))} W), récupération moitié moins longue.`;
      name = `Pyramide jusqu’à ${short(Math.max(...steps) * unit)}`;
      break;
    }
    default: {
      // recup
      const p = [50, 52, 55][L];
      main.push(S(avail, p, 'Récupération active'));
      summary = `${mm(avail)} à ${p} % (${W(p)} W), cadence souple.`;
      name = `Récupération ${fmtTotal(minutes)}`;
      goal = 'recup';
    }
  }

  // pad with endurance so the session lasts the requested time
  const mainSec = main.reduce((a, b) => a + blockSeconds(b), 0);
  let left = avail - mainSec;
  const segs = [...pre];
  if (left >= 180) {
    const before = Math.round(left / 2 / 30) * 30;
    if (before >= 90) segs.push(S(before, 62, 'Endurance'));
    segs.push(...main);
    const after = left - (before >= 90 ? before : 0);
    if (after >= 90) segs.push(S(after, 62, 'Endurance'));
    else post[0].duration += Math.max(0, after);
  } else {
    segs.push(...main);
    if (left > 0) post[0].duration += left;
  }
  segs.push(...post);

  const g = GOALS.find((x) => x.id === goal);
  const lvl = LEVELS[L].name.toLowerCase();
  return {
    name,
    description: `Séance sur mesure · ${g.name} · ${fmtTotal(minutes)} · niveau ${lvl}. ${summary}`,
    segments: segs,
    custom: { goal, minutes, level },
  };
}

export function blockSeconds(b) {
  if (b.type === 'intervals') return Math.max(1, b.repeat | 0) * ((b.onDuration || 0) + (b.offDuration || 0));
  return b.duration || 0;
}
