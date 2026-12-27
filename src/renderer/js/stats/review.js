// "Analyse de la séance": a quality score with what to keep and what to
// improve, from the second-by-second record of a ride (power, targets,
// gradient, cadence, heart rate).

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const pct = (x) => `${x > 0 ? '+' : ''}${Math.round(x * 100)} %`;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const fmtMin = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}` : `${Math.round(s / 60)} min`);

function np(p) {
  if (p.length < 30) return mean(p);
  let roll = 0, s4 = 0, n = 0;
  for (let i = 0; i < p.length; i++) {
    roll += p[i];
    if (i >= 30) roll -= p[i - 30];
    if (i >= 29) { s4 += (roll / 30) ** 4; n++; }
  }
  return (s4 / n) ** 0.25;
}

// Runs of (almost) constant target power, ramps stay in one run.
function targetRuns(target) {
  const runs = [];
  let cur = null;
  for (let i = 0; i < target.length; i++) {
    const t = target[i];
    if (t == null) {
      if (cur) runs.push(cur);
      cur = null;
      continue;
    }
    if (cur && Math.abs(t - target[i - 1]) <= 3) cur.end = i;
    else {
      if (cur) runs.push(cur);
      cur = { start: i, end: i };
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

/**
 * @param {object} doc ride document
 * @returns {{score:number, grade:string, headline:string, keep:string[], improve:string[], intervals:Array, facts:object}}
 */
export function reviewRide(doc) {
  const S = doc.samples || {};
  const P = (S.power || []).map((x) => x || 0);
  const n = P.length;
  const ftp = doc.profile?.ftp || 250;
  const keep = [], improve = [];
  let score = 100;
  const hit = (pts, txt) => { score -= pts; improve.push(txt); };
  const out = { score: 0, grade: '', headline: '', keep, improve, intervals: [], facts: {} };
  if (n < 120) {
    out.score = null;
    out.grade = 'Trop courte';
    out.headline = 'Sortie trop courte pour être analysée (moins de 2 minutes).';
    return out;
  }
  const avg = mean(P), NP = np(P), IF = NP / ftp, VI = avg > 0 ? NP / avg : 1;
  const facts = (out.facts = { avg: Math.round(avg), np: Math.round(NP), if: Math.round(IF * 100) / 100, vi: Math.round(VI * 100) / 100, duration: n });
  const T = S.target || [];
  const hasTargets = T.filter((x) => x != null).length > n * 0.3;
  const erg = (S.mode || []).filter((m) => m === 'erg').length > n * 0.3;

  // ------------------------------------------------ structured workout ---
  if (hasTargets) {
    const runs = targetRuns(T);
    const eff = [];
    for (const r of runs) {
      const len = r.end - r.start + 1;
      const tgt = mean(T.slice(r.start, r.end + 1));
      if (len < 20) continue;
      const skip = Math.min(10, Math.round(len * 0.15)); // time to reach the target
      const act = mean(P.slice(r.start + skip, r.end + 1));
      const ratio = act / Math.max(1, tgt);
      const cad = (S.cad || []).slice(r.start + skip, r.end + 1).filter((c) => c != null && c > 0);
      const tv = T.slice(r.start, r.end + 1);
      const ramp = Math.max(...tv) - Math.min(...tv) > 0.1 * tgt;
      const kind = ramp ? 'ramp' : tgt >= 0.85 * ftp ? 'effort' : tgt < 0.65 * ftp ? 'recup' : 'tempo';
      eff.push({ start: r.start, len, target: Math.round(tgt), actual: Math.round(act), ratio, kind, cad: cad.length ? Math.round(mean(cad)) : null });
    }
    // efforts: blocks at 85 % FTP or more; for endurance / tempo sessions,
    // the steady blocks between the warm-up and the cool-down
    let efforts = eff.filter((e) => e.kind === 'effort');
    if (!efforts.length) efforts = eff.filter((e, i) => e.kind === 'tempo' && i > 0 && i < eff.length - 1);
    efforts.forEach((e, i) => (e.label = `Effort ${i + 1}`));
    out.intervals = efforts.map((e) => ({ label: e.label, start: e.start, duration: e.len, target: e.target, actual: e.actual, pct: Math.round(e.ratio * 100), ok: e.ratio >= 0.95 && e.ratio <= 1.05, cad: e.cad }));
    if (efforts.length) {
      const ok = efforts.filter((e) => e.ratio >= 0.95 && e.ratio <= 1.05).length;
      const low = efforts.filter((e) => e.ratio < 0.95);
      const high = efforts.filter((e) => e.ratio > 1.05);
      facts.compliance = Math.round((ok / efforts.length) * 100);
      if (ok === efforts.length) keep.push(`Consignes respectées sur les ${efforts.length} efforts (à ±5 %).`);
      else if (ok / efforts.length >= 0.7) keep.push(`${ok} efforts sur ${efforts.length} dans la cible (à ±5 %).`);
      if (low.length) {
        const worst = low.reduce((a, b) => (a.ratio < b.ratio ? a : b));
        hit(Math.min(30, 8 * low.length), `${low.length} effort${low.length > 1 ? 's' : ''} sous la cible (le plus bas : ${worst.label}, ${worst.actual} W pour ${worst.target} W, ${Math.round(worst.ratio * 100)} %)${erg ? ' : en ERG, c’est souvent une cadence qui s’effondre ; gardez 85–95 rpm' : ' : partez un peu moins fort ou baissez l’intensité de 3–5 %'}.`);
      }
      if (high.length) hit(Math.min(15, 5 * high.length), `${high.length} effort${high.length > 1 ? 's' : ''} au-dessus de la cible (+${Math.round((Math.max(...high.map((e) => e.ratio)) - 1) * 100)} % au plus) : la séance devient plus dure que prévu, restez dans la consigne.`);
      if (efforts.length >= 3) {
        const third = Math.max(1, Math.floor(efforts.length / 3));
        const first = mean(efforts.slice(0, third).map((e) => e.ratio)), last = mean(efforts.slice(-third).map((e) => e.ratio));
        if (first - last > 0.05) hit(10, `Les derniers efforts faiblissent (${Math.round(last * 100)} % de la cible contre ${Math.round(first * 100)} % au début) : la séance était peut-être un peu trop ambitieuse.`);
        else if (last >= 0.97) keep.push('Puissance tenue jusqu’au dernier effort.');
      }
      const recs = eff.filter((e) => e.kind === 'recup');
      const badRec = recs.filter((e) => e.ratio > 1.25 && e.actual > 0.7 * ftp);
      if (badRec.length) hit(5, `Récupérations trop appuyées (${badRec.length}) : roulez vraiment facile entre les efforts pour mieux réussir les suivants.`);
      else if (recs.length >= 2) keep.push('Récupérations bien respectées.');
      const withCad = efforts.filter((e) => e.cad);
      if (withCad.length) {
        const c = mean(withCad.map((e) => e.cad));
        facts.effortCadence = Math.round(c);
        const lowCad = withCad.filter((e) => e.cad < 75);
        if (lowCad.length) hit(Math.min(12, 4 * lowCad.length), `Cadence tombée sous 75 rpm sur ${lowCad.length === 1 ? 'l’' + lowCad[0].label.toLowerCase() : lowCad.length > 4 ? lowCad.length + ' efforts' : 'les efforts ' + lowCad.map((e) => e.label.replace(/\D+/g, '')).join(', ').replace(/, (\d+)$/, ' et $1')} (${Math.min(...lowCad.map((e) => e.cad))} rpm au plus bas) : visez 85–95 rpm, ça ménage les jambes${erg ? ' et évite que l’ERG ne vous « bloque »' : ''}.`);
        else if (c >= 82 && c <= 100) keep.push(`Bonne cadence dans les efforts (${Math.round(c)} rpm).`);
      }
    }
    // workout cut short
    if (doc.workout && doc.workout.segments) {
      const planned = (doc.workout.segments || []).reduce((a, b) => a + (b.type === 'intervals' ? (b.repeat || 1) * ((b.onDuration || 0) + (b.offDuration || 0)) : b.type === 'ramptest' ? 0 : b.duration || 0), 0);
      if (planned > 0 && !doc.rampTest && n < planned * 0.85) hit(10, `Séance écourtée : ${fmtMin(n)} sur ${fmtMin(planned)} prévues.`);
    }
    if (doc.rampTest) {
      const r = doc.rampTest;
      if (r.valid) keep.push(`Test en rampe mené jusqu’au bout : meilleure minute ${r.best1min} W, FTP estimée ${r.ftp} W.`);
      else improve.push('Test en rampe trop court pour être valable : il faut au moins 3 minutes de rampe.');
    }
  }

  // ------------------------------------------------------- pacing ---
  const warm = Math.min(300, Math.floor(n * 0.1));
  const body = P.slice(warm);
  if (!hasTargets && body.length >= 600) {
    const k = Math.max(60, Math.floor(body.length * 0.2));
    const start = mean(body.slice(0, k)), end = mean(body.slice(-k)), mid = mean(body);
    facts.startW = Math.round(start);
    facts.endW = Math.round(end);
    const fade = (end - start) / start;
    if (start > mid * 1.06 && fade < -0.1) hit(15, `Départ trop rapide : ${Math.round(start)} W sur les ${fmtMin(k)} après l’échauffement, puis ${Math.round(end)} W à la fin (${pct(fade)}). Partir 5 % plus bas aurait donné une moyenne au moins égale avec une fin moins pénible.`);
    else if (fade < -0.12) hit(10, `Baisse de puissance en fin de sortie : ${Math.round(end)} W sur la fin contre ${Math.round(start)} W au début (${pct(fade)}).`);
    else if (Math.abs(fade) <= 0.06) keep.push(`Allure régulière du début à la fin (${Math.round(start)} W → ${Math.round(end)} W).`);
    else if (fade > 0.06) keep.push(`Fin plus forte que le début (${pct(fade)}) : bonne gestion de l’effort.`);
    if (VI <= 1.05 && IF > 0.7) keep.push(`Puissance bien lissée, sans à-coups (indice de variabilité ${facts.vi.toFixed(2).replace('.', ',')}).`);
    else if (VI > 1.2) hit(5, `Effort très haché (indice de variabilité ${facts.vi.toFixed(2).replace('.', ',')}) : beaucoup d’à-coups, lissez vos relances.`);
  }
  // warm-up
  const w5 = mean(P.slice(0, Math.min(300, n)));
  if (n >= 1500 && IF > 0.8) {
    if (w5 >= avg * 0.97) hit(8, `Pas vraiment d’échauffement : ${Math.round(w5)} W dès les 5 premières minutes. Commencez par 10 min progressives.`);
    else if (w5 <= avg * 0.85) keep.push('Échauffement progressif.');
  }

  // ------------------------------------------------ terrain (sim) ---
  const G = S.grade || [];
  if (!hasTargets && G.length === n) {
    const sel = (f) => P.filter((_, i) => G[i] != null && f(G[i]));
    const climb = sel((g) => g >= 3), flat = sel((g) => g > -1 && g < 1), desc = sel((g) => g <= -3);
    if (climb.length >= 120 && flat.length >= 120) {
      const c = mean(climb), f = mean(flat);
      facts.climbW = Math.round(c);
      facts.flatW = Math.round(f);
      if (c >= f * 1.05) keep.push(`Vous poussez davantage dans les montées (${Math.round(c)} W contre ${Math.round(f)} W sur le plat) : c’est là que les watts rapportent le plus.`);
      else if (c < f * 0.97) hit(5, `Moins de puissance en montée (${Math.round(c)} W) que sur le plat (${Math.round(f)} W) : c’est l’inverse qui fait gagner du temps.`);
    }
    if (desc.length >= 90) {
      const d = mean(desc);
      facts.descentW = Math.round(d);
      if (d >= avg * 0.85) hit(5, `${Math.round(d)} W dans les descentes raides : à ces vitesses, le gain est faible. Récupérez-y pour remettre ces watts dans les montées.`);
    }
  }

  // ---------------------------------------------------- intensity ---
  if (n >= 1800 && IF > 1.05) improve.push(`IF ${facts.if.toFixed(2).replace('.', ',')} sur ${fmtMin(n)} : c’est impossible si votre FTP était vraiment de ${ftp} W. Elle est sûrement plus haute : faites le test FTP en rampe pour régler zones et séances.`);

  // --------------------------------------------------- heart rate ---
  const H = S.hr || [];
  const hrOk = H.filter((h) => h > 40).length;
  if (hrOk > n * 0.8 && n >= 1200) {
    const half = Math.floor(n / 2);
    const ratio = (a, b) => {
      const p = [], h = [];
      for (let i = a; i < b; i++) if (H[i] > 40 && P[i] > 0) { p.push(P[i]); h.push(H[i]); }
      return p.length > 60 ? mean(p) / mean(h) : null;
    };
    const r1 = ratio(warm, half), r2 = ratio(half, n);
    if (r1 && r2) {
      const drift = (r1 - r2) / r1;
      facts.hrDrift = Math.round(drift * 1000) / 10;
      const steady = hasTargets ? false : VI < 1.15;
      facts.even = VI < 1.15; // (even enough for the drift to mean something)
      if (drift > 0.08 && steady) hit(8, `Dérive cardiaque de ${facts.hrDrift.toString().replace('.', ',')} % (le cœur monte pour la même puissance) : buvez, ventilez la pièce et travaillez l’endurance.`);
      else if (drift <= 0.05 && steady) keep.push(`Cardio stable pour la même puissance (dérive ${facts.hrDrift.toString().replace('.', ',')} %) : bonne endurance.`);
    }
  } else if (!hrOk) improve.push('Pas de fréquence cardiaque : connectez votre montre ou une ceinture cardio pour suivre la fatigue et la dérive cardiaque.');

  // ------------------------------------------------------ cadence ---
  const C = (S.cad || []).filter((c) => c != null && c > 20);
  if (C.length > n * 0.5 && !facts.effortCadence) {
    const c = mean(C);
    facts.cadence = Math.round(c);
    if (c < 75) hit(6, `Cadence moyenne basse (${Math.round(c)} rpm) : tournez un peu plus vite les jambes (85–95 rpm) pour moins fatiguer les muscles.`);
    else if (c >= 82 && c <= 100) keep.push(`Bonne cadence moyenne (${Math.round(c)} rpm).`);
  } else if (!C.length) improve.push('Pas de cadence reçue : si votre home trainer la mesure, vérifiez qu’il est bien connecté comme « Home trainer » (Appareils).');

  // -------------------------------------------------------- score ---
  score = Math.max(0, Math.min(100, Math.round(score)));
  out.score = score;
  out.grade = score >= 85 ? 'Excellente séance' : score >= 70 ? 'Bonne séance' : score >= 55 ? 'Séance correcte' : 'Séance à revoir';
  const kind = hasTargets ? (doc.rampTest ? 'Test en rampe' : 'Séance structurée') : 'Sortie libre';
  out.headline = `${kind} · ${fmtMin(n)} · ${facts.avg} W moy. · NP ${facts.np} W · IF ${facts.if.toFixed(2).replace('.', ',')}${facts.compliance != null ? ` · ${facts.compliance} % des efforts dans la cible` : ''}`;
  if (!keep.length) keep.push('Sortie terminée : la régularité vient avec les séances.');
  return out;
}

export { mmss };
