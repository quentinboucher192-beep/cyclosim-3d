// Is it a command? words: [{ word, conf, start, end }] of the ear -> { phrase, sure }
// or null. « Cyclo » begins the sentence and the command follows it at once: said in
// the middle of a talk, or with something else behind, it is not for the software.
const SURE = 0.6;
// (heard one for the other, and no command hangs on them: they are not asked to be sure)
const SMALL = new Set(['l', 'le', 'la', 'leur']);
function recognised(words, phrases) {
  for (let i = 0; i < words.length; i++) {
    if (words[i].word !== 'cyclo') continue;
    const before = words[i - 1], then = words.slice(i + 1);
    if (before && words[i].start - before.end < 0.25) continue;
    while (then.length && then[then.length - 1].word === '[unk]' && then[then.length - 1].conf < 0.7) then.pop();
    const phrase = then.map((w) => w.word).join(' ');
    if (!phrases.includes(phrase) || then[0].start - words[i].end > 1.5) continue;
    const sure = Math.min(words[i].conf, ...then.filter((w) => !SMALL.has(w.word)).map((w) => w.conf));
    if (sure >= SURE) return { phrase, sure };
  }
  return null;
}
module.exports = { recognised };
