// The ear of the voice commands, in a process of its own: a fault of the library
// cannot stop a ride. It hears 16 kHz mono sound and answers with the sentences of
// the list it was given. Nothing goes to the network, nothing is kept.
const path = require('path');
const { recognised } = require('./voice-words');

const say = (m) => process.parentPort.postMessage(m);
let V = null, model = null, rec = null, phrases = [], held = '', since = 0;

function open({ lib, dir }) {
  const koffi = require('koffi');
  // (the libraries it needs first: they are beside it)
  if (process.platform === 'win32') for (const f of ['libwinpthread-1.dll', 'libgcc_s_seh-1.dll', 'libstdc++-6.dll']) koffi.load(path.join(lib, f));
  const l = koffi.load(path.join(lib, process.platform === 'win32' ? 'libvosk.dll' : 'libvosk.so'));
  koffi.opaque('VoskModel');
  koffi.opaque('VoskRecognizer');
  V = {
    log: l.func('void vosk_set_log_level(int)'),
    model: l.func('VoskModel *vosk_model_new(const char *)'),
    rec: l.func('VoskRecognizer *vosk_recognizer_new_grm(VoskModel *, float, const char *)'),
    free: l.func('void vosk_recognizer_free(VoskRecognizer *)'),
    words: l.func('void vosk_recognizer_set_words(VoskRecognizer *, int)'),
    feed: l.func('int vosk_recognizer_accept_waveform_s(VoskRecognizer *, const int16_t *, int)'),
    result: l.func('const char *vosk_recognizer_result(VoskRecognizer *)'),
    partial: l.func('const char *vosk_recognizer_partial_result(VoskRecognizer *)'),
    final: l.func('const char *vosk_recognizer_final_result(VoskRecognizer *)'),
    reset: l.func('void vosk_recognizer_reset(VoskRecognizer *)'),
  };
  V.log(-1);
  // (a short name from its folder: no accent of the name of a user on the way)
  process.chdir(dir);
  model = V.model('modele');
  if (!model) throw new Error('modèle de langue illisible');
}

function answer(json) {
  const r = JSON.parse(json);
  held = '';
  since = 0;
  if (!r.text || r.text === '[unk]') return r.text && say({ heard: '' });
  const c = recognised(r.result || [], phrases);
  say({ heard: r.text.replace(/\s*\[unk\]\s*/g, ' … ').trim(), command: c ? c.phrase : null, sure: c ? c.sure : 0 });
}

function feed(buf) {
  const x = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength >> 1);
  if (V.feed(rec, x, x.length)) return answer(V.result(rec));
  // A whole command that has not changed for a moment: no need for a long silence.
  const p = JSON.parse(V.partial(rec)).partial || '';
  if (p !== held) {
    held = p;
    since = 0;
  } else since += x.length / 16000;
  if (since >= 0.45 && phrases.some((q) => p === `cyclo ${q}`)) {
    answer(V.final(rec));
    V.reset(rec);
  }
}

process.parentPort.on('message', ({ data }) => {
  try {
    if (data.sound) return rec && feed(data.sound);
    if (data.open) {
      open(data.open);
      phrases = data.open.phrases;
      rec = V.rec(model, 16000, JSON.stringify([...phrases.map((p) => `cyclo ${p}`), ...data.open.others, '[unk]']));
      if (!rec) throw new Error('liste des commandes refusée');
      V.words(rec, 1);
      say({ ready: true });
    }
  } catch (e) {
    say({ error: e.message || String(e) });
  }
});
