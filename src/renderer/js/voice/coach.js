// The coach that speaks: the French voices of Windows, on this computer only (the voices
// that send the text away are never used), one sentence at a time, the music lower meanwhile.
import { state } from '../state.js';
import { toast } from '../ui/dom.js';
import { getMusic } from '../audio/player.js';
import { CoachTalk } from './coachtalk.js';

const synth = () => window.speechSynthesis;
export const coachSettings = () => ({ on: false, talk: 'more', voice: '', rate: 1, ...(state.settings.coach || {}) });

// The voices come a little after the first question
export function frenchVoices() {
  const read = () => (synth() ? synth().getVoices().filter((v) => v.localService && /^fr/i.test(v.lang)) : []);
  const now = read();
  if (now.length || !synth()) return Promise.resolve(now);
  return new Promise((done) => {
    const over = () => {
      synth().removeEventListener('voiceschanged', over);
      clearTimeout(timer);
      done(read());
    };
    const timer = setTimeout(over, 1500);
    synth().addEventListener('voiceschanged', over);
  });
}
export const voiceName = (v) => v.name.replace(/^Microsoft /, '').replace(/ - French.*$| Desktop$/i, '');

export class Speaker {
  // onFail(why): Windows could not say it (told once)
  constructor({ voice = '', rate = 1 } = {}, onFail = null) {
    this.onFail = onFail;
    this.line = []; // what waits: { text, prio, until }
    this.busy = null;
    this.over = false;
    this.rate = rate;
    this.voice = undefined;
    this.ready = frenchVoices().then((list) => {
      this.voice = list.find((v) => v.name === voice) || list.find((v) => /^fr-FR/i.test(v.lang)) || list[0] || null;
      if (!this.over) this._next();
      return this.voice;
    });
  }
  say({ text, prio = 1, ttl = 8 }) {
    if (this.over || this.voice === null) return;
    this.line.push({ text, prio, until: performance.now() + ttl * 1000 });
    this.line.sort((a, b) => b.prio - a.prio);
    this.line.length = Math.min(this.line.length, 3);
    // (what matters now cuts what can wait)
    if (this.busy && prio >= 4 && this.busy.prio <= 1) synth().cancel();
    this._next();
  }
  _next() {
    if (this.over || this.busy || !this.voice) return;
    let q;
    do q = this.line.shift();
    while (q && q.until < performance.now());
    if (!q) return void getMusic().duck(false);
    const u = new window.SpeechSynthesisUtterance(q.text), mine = (this.busy = { prio: q.prio, u });
    u.voice = this.voice;
    u.lang = this.voice.lang;
    u.rate = this.rate;
    const low = getMusic().lowFor;
    if (low && low.has('voices')) u.volume = 0.45; // (somebody of the ride is speaking)
    const end = () => {
      clearTimeout(guard);
      if (this.busy !== mine) return;
      this.busy = null;
      if (this.over) getMusic().duck(false);
      else this._next();
    };
    // (an engine that never says it has finished must not keep the music low)
    const guard = setTimeout(() => {
      synth().cancel();
      end();
    }, 3000 + q.text.length * 130);
    u.onend = end;
    u.onerror = (e) => {
      if (this.onFail && !['canceled', 'interrupted'].includes(e.error)) {
        this.onFail(e.error);
        this.onFail = null;
      }
      end();
    };
    getMusic().duck(true);
    synth().speak(u);
  }
  hush() {
    this.line = [];
    if (this.busy) synth().cancel();
    this.busy = null;
  }
  close(now = true) {
    this.line = [];
    this.over = true;
    if (now && this.busy) synth().cancel();
    if (now || !this.busy) getMusic().duck(false);
  }
}

export const coachMute = (why) => toast(`Windows n’arrive pas à faire parler le coach (${why}). Vérifiez qu’une sortie son est branchée et choisie dans Windows.`, 'warn', 10000);

// The coach of a ride. session, path: the ride; portions: a PortionWatch or null
export function rideCoach({ session, path, ftp, watch = null, feeds = null }) {
  let talk = null, speaker = null, before = session.s, wait = 0, ended = false;
  const tell = (q) => q && speaker && speaker.say(q);
  const set = (on) => {
    if (on === !!speaker) return;
    if (on) {
      const S = coachSettings();
      talk = new CoachTalk({ ftp, talk: S.talk, total: path.total, workout: session.workout || null });
      talk.km = Math.floor(session.s / 5000);
      talk.drank = Math.floor(session.elapsed / 900);
      talk.ate = Math.floor(session.elapsed / 2700);
      talk.half = path.total < Infinity && session.s > path.total / 2;
      speaker = new Speaker(S, coachMute);
    } else {
      speaker.close();
      speaker = null;
    }
  };
  const onTick = () => {
    if (!speaker || ended) return;
    if (watch) for (const { portion } of watch.passed(before, session.s)) tell(talk.portion(portion));
    before = session.s;
    if (session.elapsed - wait < 0.45 && session.elapsed >= wait) return; // (twice a second is enough)
    wait = session.elapsed;
    const P = session.power3s, avg = session.elapsed > 0 ? (session.kj * 1000) / session.elapsed : 0;
    for (const q of talk.tick({ t: session.elapsed, s: session.s, p3: P, avg, erg: session.erg, feeds: feeds && feeds() })) tell(q);
  };
  session.addEventListener('tick', onTick);
  set(coachSettings().on);
  return {
    get on() {
      return !!speaker;
    },
    set,
    say: (text, prio = 5) => tell({ text, prio, ttl: 8 }),
    portion: (q) => talk && tell(talk.portion(q)),
    segmentIn: (...a) => talk && tell(talk.segmentIn(...a)),
    segmentOut: (...a) => talk && tell(talk.segmentOut(...a)),
    town: (n) => talk && tell(talk.town(n)),
    attack: (n) => talk && tell(talk.attack(n)),
    rank: (p, all) => talk && tell(talk.rank(p, all)),
    end() {
      if (ended) return;
      ended = true;
      if (!talk || !speaker) return;
      speaker.hush();
      tell(talk.end({ t: session.elapsed, s: session.s, avg: session.elapsed > 0 ? (session.kj * 1000) / session.elapsed : 0 }));
      speaker.close(false);
    },
    destroy() {
      session.removeEventListener('tick', onTick);
      if (!speaker) return;
      if (ended) speaker.close(false);
      else speaker.close();
      speaker = null;
    },
  };
}
