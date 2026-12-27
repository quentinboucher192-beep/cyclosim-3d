// What the application changes by itself in the 3D when the computer cannot follow
// (world/pace.js): a smaller picture, the landscape drawn less often, a lighter
// one, and back. Noted for the report, with the reason. Nothing is decided here.
const MOST = 80; // changes kept: the first ones and the last ones

export class AutoChanges {
  // time(): seconds since the first picture
  constructor(time) {
    this.time = time;
    this.list = []; // { t, de, a, ms, raison }; the first one has no « de »: the start
    this.pace = this.undo = null;
  }

  // pace: the one of the world; null: it is over
  follow(pace) {
    if (pace === this.pace) return;
    if (this.undo) this.undo();
    this.pace = pace || null;
    this.undo = null;
    if (!pace || typeof pace.next !== 'function') return;
    this.add({ a: shape(pace), raison: pace.known ? 'départ, avec ce qui convenait la dernière fois' : 'départ' });
    const next = pace.next;
    pace.next = (ms) => {
      // (once for each picture: nothing is made here unless something changes)
      const { waits, tried, turns, scale, light } = pace, change = next.call(pace, ms);
      if (change) this.changed(pace, { turns, scale, light }, waits, tried);
      return change;
    };
    this.undo = () => delete pace.next; // (the one of its class again)
  }

  // waits: the times between the pictures that decided it, sorted
  changed(pace, before, waits, tried) {
    const de = shape(before), a = shape(pace), ms = waits.length ? Math.round(waits[waits.length >> 1] * 10) / 10 : 0, better = worth(a) > worth(de);
    const slow = `${String(ms).replace('.', ',')} ms entre deux images`;
    const raison = better
      ? (pace.tried && pace.tried !== tried) || (!('tried' in pace) && ms < 19) ? 'assez rapide : essai d’une image plus belle' : `alléger n’aidait pas (${slow}) : autre chose ralentit`
      : tried && !pace.tried ? `l’essai d’une image plus belle ne tenait pas (${slow})` : `trop lent ou irrégulier (${slow})`;
    this.add({ de, a, ms, raison });
  }

  add(x) {
    this.list.push({ t: Math.max(0, Math.round(this.time() * 10) / 10) || 0, ...x });
    if (this.list.length > MOST) this.list.splice(MOST / 2, 1);
  }
}

const shape = ({ turns, scale, light }) => ({ taille_pct: Math.round(scale * 100), images_par_decor: turns || 1, allegement: light || 0 });
// How much is drawn, about: only to know which of two is the better picture.
export const worth = (a) => ((0.31 + 0.69 * (a.taille_pct / 100) ** 2) * (1 - 0.13 * a.allegement)) / a.images_par_decor;
