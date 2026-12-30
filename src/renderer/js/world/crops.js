// The crops of the fields: what each of them is, seen from the road.
// plant: the strips that stand in it (plants.js), so long along the row, so many
// metres between two rows (gap); row: they follow it (a hedge of vines), or turn
// to the eye (wheat, everywhere the same); 2: and grass between them. color: of these plants (linear).
export const CROPS = [
  { id: 'wheat', plant: 'wheat', along: 1.2, gap: 0.28, color: [0.36, 0.25, 0.1] },
  { id: 'maize', plant: 'maize', along: 2.5, gap: 0.75, row: 1, color: [0.088, 0.112, 0.038] },
  { id: 'vine', plant: 'vine', along: 1.75, gap: 2.2, row: 2, color: [0.062, 0.108, 0.026] },
  { id: 'sunflower', plant: 'sunflower', along: 1.8, gap: 0.7, row: 1, color: [0.085, 0.105, 0.022] },
  { id: 'stubble', plant: 'stubble', along: 0.8, gap: 0.3, row: 1, color: [0.29, 0.215, 0.11] },
  { id: 'ploughed' },
  { id: 'hay' }, // (a mown meadow: its grass is the one of the ground)
  { id: 'sand' }, // (a beach)
];
export const cropOf = (id) => CROPS.findIndex((c) => c.id === id);
// The ways of their rows, 64 to half a turn. (A table: the sine of a graphics
// card is not exact enough, ten kilometres from the start, for the rows on the
// ground and the plants in them to stay together.)
export const WAYS = `vec2[64](${Array.from({ length: 64 }, (_, k) => `vec2(${Math.cos((k * Math.PI) / 64).toFixed(9)}, ${Math.sin((k * Math.PI) / 64).toFixed(9)})`).join(', ')})`;
