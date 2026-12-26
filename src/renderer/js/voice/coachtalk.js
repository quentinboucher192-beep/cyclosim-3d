// What the coach says during a ride, and when. Pure computations: the voice itself is
// in coach.js. Two amounts: « less » (the blocks of a session, the climbs, the records,
// the race) and « more » (also the distance, the heart of long efforts, water and food).
const num = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: d, useGrouping: false });
const many = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

export function sayTime(sec) {
  const s = Math.max(0, Math.round(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h) return `${many(h, 'heure')}${m ? ` ${m}` : ''}`;
  if (!m) return many(r, 'seconde');
  return r ? `${many(m, 'minute')} ${r}` : many(m, 'minute');
}
export const sayLength = (m) => (m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} mètres` : `${num(m / 1000, m < 9950 ? 1 : 0)} kilomètre${m >= 1950 ? 's' : ''}`);
export const saySlope = (g) => `${num(Math.abs(g), 1)} pour cent`;
const nth = (n) => (n === 1 ? 'en tête' : `${n}e`);

// A few ways of saying the same thing, one after the other
const TURN = {
  go: ['C’est parti.', 'Allez !', 'On y va.', 'À vous de jouer.'],
  half: ['La moitié est faite, tenez bon.', 'Mi-chemin. Restez régulier.', 'La moitié est derrière vous.'],
  last: ['Encore trente secondes.', 'Trente secondes, on tient.', 'Plus que trente secondes.'],
  done: ['Bien joué, récupérez.', 'C’est fait. Soufflez.', 'Beau travail. On récupère.'],
  drink: ['Pensez à boire.', 'Quelques gorgées d’eau.', 'Une petite gorgée ?'],
};

// How hard a step is: 'hard' from the threshold's neighbourhood up
const hardness = (watts, ftp) => (watts == null ? 'free' : watts >= ftp * 0.84 ? 'hard' : watts >= ftp * 0.62 ? 'steady' : 'easy');

export class CoachTalk {
  // ftp: W; talk: 'less' | 'more'; total: the whole way (m, Infinity)
  constructor({ ftp = 200, talk = 'more', total = Infinity, workout = null } = {}) {
    Object.assign(this, { ftp, more: talk !== 'less', total, w: workout, turn: {}, step: -1, flags: new Set(), km: 0, drank: 0, ate: 0, low: 0, lowSaid: -1e9, place: 0, placeSaid: -1e9, half: false, t: 0 });
  }
  _one(k) {
    const list = TURN[k], i = (this.turn[k] = (this.turn[k] ?? -1) + 1);
    return list[i % list.length];
  }
  _watts(w, s) {
    if (s.from == null) return null;
    const at = (v) => Math.round((((s.unit === 'W' ? v : (v * w.ftp) / 100) * w.intensity) / 100) / 5) * 5;
    return { from: at(s.from), to: at(s.to) };
  }
  // « 5 minutes à 280 watts »
  _step(w, i) {
    const s = w.steps[i], W = this._watts(w, s), len = w.toPlace(i) ? '' : sayTime(s.duration);
    const name = /^(Échauffement|Retour au calme|Récup)/i.exec(s.label || ''), head = name ? (/^Récup/i.test(name[0]) ? 'récupération' : name[0].toLowerCase()) : '';
    const what = !W ? 'libre' : Math.abs(W.from - W.to) < 8 ? `à ${W.to} watts` : `de ${W.from} à ${W.to} watts`;
    const till = w.toPlace(i) ? (i === w.steps.length - 1 ? 'jusqu’à l’arrivée' : `jusqu’au kilomètre ${num(w.marks[i + 1] / 1000, 1)}`) : '';
    return [head, len, what, till].filter(Boolean).join(head ? ', ' : ' ').replace(/^(\S+), (\d.*?), à /, '$1, $2 à ');
  }

  // Once in a while (each tick). now: { t (s), s (m), p3 (W), avg (W), kmh, erg, paused }
  // -> [{ text, prio, ttl }]: the more, the sooner; ttl: s, not said any more after that
  tick(now) {
    const out = [], say = (text, prio = 1, ttl = 8) => out.push({ text, prio, ttl }), dt = Math.max(0, now.t - this.t);
    this.t = now.t;
    const w = this.w;
    if (w && !w.done && w.current) this._workout(w, now, dt, say);
    else if (w && w.done && !this.flags.has('over')) {
      this.flags.add('over');
      say('Séance terminée. Bravo !', 5, 20);
    }
    if (this.total < Infinity && !this.half && now.s > this.total / 2 && this.total > 6000) {
      this.half = true;
      if (!w) say(`Mi-parcours. Il reste ${sayLength(this.total - now.s)}.`, 2, 15);
    }
    if (this.total < Infinity && this.total > 3000 && now.s > this.total - 1000 && !this.flags.has('last')) {
      this.flags.add('last');
      say('Dernier kilomètre !', 4, 10);
    }
    if (this.more) {
      const k = Math.floor(now.s / 5000);
      if (k > this.km) {
        this.km = k;
        if (now.t > 120) say(`${k * 5} kilomètres en ${sayTime(now.t)}. Moyenne ${Math.round(now.avg)} watts.`, 0, 20);
      }
      // (little and often: water every quarter of an hour, something to eat from three quarters of an hour)
      const q = Math.floor(now.t / 900), e = Math.floor(now.t / 2700);
      if (now.feeds) Object.assign(this, { ate: e, drank: q }); // (the reminders of the long rides say it)
      else if (e > this.ate) {
        this.ate = e;
        this.drank = q;
        say('Pensez à manger un peu, et à boire.', 1, 60);
      } else if (q > this.drank) {
        this.drank = q;
        say(this._one('drink'), 0, 60);
      }
    }
    return out;
  }

  _workout(w, now, dt, say) {
    const i = w.idx, s = w.current, W = this._watts(w, s), kind = hardness(W && Math.max(W.from, W.to), w.ftp), left = w.toPlace() ? Infinity : w.stepRemaining, done = w.t - s.start;
    if (i !== this.step) {
      const was = this.step >= 0 ? w.steps[this.step] : null, wW = was && this._watts(w, was), hard = wW && hardness(Math.max(wW.from, wW.to), w.ftp) === 'hard';
      const told = this.flags.has(`next${i}`);
      this.step = i;
      this.low = 0;
      if (s.kind === 'ramptest') say(`${W.to} watts.`, 5, 5);
      else if (told && kind === 'hard') say(this._one('go'), 5, 4);
      else if (hard && kind !== 'hard') say(told ? this._one('done') : `${this._one('done')} ${cap(this._step(w, i))}.`, 5, 8);
      else if (!told) say(`${cap(this._step(w, i))}.`, 5, 10);
      return;
    }
    const n = i + 1;
    if (s.kind !== 'ramptest' && w.steps[n] && w.steps[n].kind !== 'ramptest' && left <= 11 && left > 6 && s.duration >= 25 && !this.flags.has(`next${n}`)) {
      this.flags.add(`next${n}`);
      say(`Dans dix secondes : ${this._step(w, n)}.`, 5, 5);
    } else if (w.toPlace() && w.steps[n] && w.metresLeft < 200 && !this.flags.has(`next${n}`)) {
      this.flags.add(`next${n}`);
      say(`Dans 200 mètres : ${this._step(w, n)}.`, 5, 8);
    }
    if (kind !== 'hard' || w.toPlace() || s.kind === 'ramptest') return;
    if (s.duration >= 240 && done >= s.duration / 2 && !this.flags.has(`half${i}`)) {
      this.flags.add(`half${i}`);
      if (this.more) say(this._one('half'), 2, 10);
    }
    if (s.duration >= 90 && left <= 31 && left > 24 && !this.flags.has(`last${i}`)) {
      this.flags.add(`last${i}`);
      say(this._one('last'), 4, 5);
    }
    // under the power asked, when the trainer does not hold it
    const target = w.target;
    this.low = !now.erg && target && now.p3 < target * 0.9 && done > 12 ? this.low + dt : 0;
    if (this.low > 9 && now.t - this.lowSaid > 75 && left > 15) {
      this.low = 0;
      this.lowSaid = now.t;
      say(`Il manque ${Math.max(5, Math.round((target - now.p3) / 5) * 5)} watts.`, 3, 5);
    }
  }

  // A portion that begins (route/portions.js)
  portion(q) {
    if (q.kind === 'climb') return { text: `Montée : ${sayLength(q.length)} à ${saySlope(q.avg)}.`, prio: 3, ttl: 12 };
    if (q.kind === 'descent' && this.more && q.length > 800) return { text: `Descente, ${sayLength(q.length)}.`, prio: 1, ttl: 10 };
    return null;
  }
  // A segment of the rider that begins; rec: seconds to beat or null
  segmentIn(name, rec) {
    return { text: `Segment ${name}. ${rec ? `À battre : ${sayTime(rec)}.` : 'Premier passage.'}`, prio: 4, ttl: 10 };
  }
  // won: seconds taken from the record (> 0), null the first time
  segmentOut(sec, won) {
    return { text: won === null ? `Segment terminé en ${sayTime(sec)}.` : won > 0 ? `Record battu ! ${sayTime(sec)}${won >= 1 ? `, ${many(Math.round(won), 'seconde')} de mieux` : ''}.` : `${sayTime(sec)}. À ${many(Math.max(1, Math.round(-won)), 'seconde')} de votre record.`, prio: 4, ttl: 12 };
  }
  town(name) {
    return this.more ? { text: `${name}.`, prio: 0, ttl: 10 } : null;
  }
  attack(name) {
    return { text: `${name} attaque !`, prio: 4, ttl: 4 };
  }
  // My place among the riders of a race or of a ride together
  rank(place, all) {
    // (the first seconds decide nothing)
    if (!this.place || this.t < 20) {
      this.place = place;
      return null;
    }
    if (place === this.place || this.t - this.placeSaid < 25) return null;
    const better = place < this.place;
    this.place = place;
    this.placeSaid = this.t;
    return { text: place === 1 ? 'Vous prenez la tête !' : better ? `Vous passez ${nth(place)}.` : `Vous êtes ${nth(place)}${place === all ? ', en queue de groupe' : ''}.`, prio: 2, ttl: 4 };
  }
  end({ t, s, avg }) {
    return { text: `Arrivée ! ${sayLength(s)} en ${sayTime(t)}, ${Math.round(avg)} watts de moyenne.`, prio: 9, ttl: 20 };
  }
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
