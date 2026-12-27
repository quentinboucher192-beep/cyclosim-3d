// The crest of a clan: one of six shapes, one of twenty signs, two colours. Drawn
// here from its four numbers; the server never keeps a picture.
const SHAPES = [
  'M50 4 L92 16 V58 C92 88 70 106 50 116 C30 106 8 88 8 58 V16Z',
  'M8 8 H92 V66 C92 92 72 108 50 116 C28 108 8 92 8 66Z',
  'M50 4 L94 30 V90 L50 116 L6 90 V30Z',
  'M50 14 A46 46 0 1 1 49.9 14Z',
  'M8 6 H92 V112 L50 90 L8 112Z',
  'M50 4 C62 14 78 16 92 12 C96 60 90 96 50 116 C10 96 4 60 8 12 C22 16 38 14 50 4Z',
];
// (drawn on 24 x 24, holes by the even-odd rule)
const SIGNS = [
  'M.5 20 L8.5 6 L12 12 L15 8 L23.5 20Z M8.5 6 L6.3 9.9 L8 11.4 L9.4 10.2 L10.6 9.6Z',
  'M13.5 1 L4 14 H11 L9.5 23 L20 9 H13Z',
  'M2.5 2 L8 6.5 H16 L21.5 2 L20.5 12 L15.5 17.5 L12 22.5 L8.5 17.5 L3.5 12Z M7 10 L10.3 12.6 L7.6 13Z M17 10 L13.7 12.6 L16.4 13Z',
  'M12 1.5 L15.1 8.6 L22.8 9.3 L17 14.4 L18.7 22 L12 18 L5.3 22 L7 14.4 L1.2 9.3 L8.9 8.6Z',
  'M2 6 L7.2 11 L12 3 L16.8 11 L22 6 L20.2 20 H3.8Z',
  'M12.5 1 C13 6 19 8.5 19 15 A7 7 0 0 1 5 15 C5 11.5 7 9.8 7.8 7.5 C9 9 9.4 10.4 9.6 11.4 C12 9 12.8 5 12.5 1Z M12 13 C14 15 15 16.2 15 18 A3 3 0 0 1 9 18 C9 16.2 10.5 15 12 13Z',
  'M12 1 A11 11 0 1 1 11.99 1Z M12 3.6 A8.4 8.4 0 1 0 12.01 3.6Z M11.2 3.5 H12.8 V20.5 H11.2Z M3.5 11.2 H11.2 V12.8 H3.5Z M12.8 11.2 H20.5 V12.8 H12.8Z M5.4 6.5 L6.5 5.4 L11.2 10.1 V11.2 H10.1Z M18.6 17.5 L17.5 18.6 L12.8 13.9 V12.8 H13.9Z M17.5 5.4 L18.6 6.5 L13.9 11.2 H12.8 V10.1Z M6.5 18.6 L5.4 17.5 L10.1 12.8 H11.2 V13.9Z',
  'M12 2 L22 11 V16 L12 7.5 L2 16 V11Z M12 10.5 L22 19.5 V24 L12 16 L2 24 V19.5Z',
  'M12 1 L22 13 H16 V23 H8 V13 H2Z',
  'M1 5 C8 4 15 6 23 2 C22 8 19 10 16.5 11 C18 11 19 11 20 10.6 C18.5 14 16 15 14 15.2 C15 15.6 15.8 15.6 16.6 15.4 C13.5 19.5 6 19 1 22 C4 17 3 10 1 5Z',
  'M16.5 2 A10.5 10.5 0 1 0 22 16.5 A9 9 0 0 1 16.5 2Z',
  'M12 6.5 A5.5 5.5 0 1 1 11.99 6.5Z M11 .5 H13 V4.5 H11Z M11 19.5 H13 V23.5 H11Z M.5 11 H4.5 V13 H.5Z M19.5 11 H23.5 V13 H19.5Z M3.2 4.6 L4.6 3.2 L7.4 6 L6 7.4Z M16.6 18 L18 16.6 L20.8 19.4 L19.4 20.8Z M19.4 3.2 L20.8 4.6 L18 7.4 L16.6 6Z M6 16.6 L7.4 18 L4.6 20.8 L3.2 19.4Z',
  'M12 1 C16 7 20 11 20 15.5 A8 8 0 0 1 4 15.5 C4 11 8 7 12 1Z',
  'M6 3 H18 L23 9 L12 22 L1 9Z M6.8 5 L4 8.4 H8.2 L10 5Z',
  'M12 1 L18 8 H15.5 L20 14 H17 L22 20 H13.5 V23.5 H10.5 V20 H2 L7 14 H4 L8.5 8 H6Z',
  'M12 21.5 C4 15.5 1.5 12 1.5 8 A5.4 5.4 0 0 1 12 5.6 A5.4 5.4 0 0 1 22.5 8 C22.5 12 20 15.5 12 21.5Z',
  'M1 7.5 C4.5 3.5 8 3.5 12 7 C16 10.5 19.5 10.5 23 6.5 V10.5 C19.5 14.5 16 14.5 12 11 C8 7.5 4.5 7.5 1 11.5Z M1 15 C4.5 11 8 11 12 14.5 C16 18 19.5 18 23 14 V18 C19.5 22 16 22 12 18.5 C8 15 4.5 15 1 19Z',
  'M4.5 1.5 L12 9 L19.5 1.5 L22.5 4.5 L15 12 L22.5 19.5 L19.5 22.5 L12 15 L4.5 22.5 L1.5 19.5 L9 12 L1.5 4.5Z',
  'M12 4.5 C17 4.5 21 8 23.5 12 C21 16 17 19.5 12 19.5 C7 19.5 3 16 .5 12 C3 8 7 4.5 12 4.5Z M12 7.5 A4.5 4.5 0 1 0 12.01 7.5Z M12 10 A2 2 0 1 1 11.99 10Z',
  'M12 11 C16 11 19 15 19 18.5 C19 21.5 16 22 12 20.8 C8 22 5 21.5 5 18.5 C5 15 8 11 12 11Z M8.5 2 A2.4 3.2 0 1 1 8.49 2Z M15.5 2 A2.4 3.2 0 1 1 15.49 2Z M3.4 7.4 A2.2 3 0 1 1 3.39 7.4Z M20.6 7.4 A2.2 3 0 1 1 20.59 7.4Z',
];
export const SHAPE_COUNT = SHAPES.length, SIGN_COUNT = SIGNS.length;
export const FIRST_LOOK = { shape: 0, sign: 0, a: '#ff6a2b', b: '#16213a' };

const color = (c, other) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : other);
// (nothing of what the server says goes in the page without being checked)
export function crest(look, size = 40) {
  const v = look || FIRST_LOOK, a = color(v.a, FIRST_LOOK.a), b = color(v.b, FIRST_LOOK.b), shape = SHAPES[v.shape] || SHAPES[0], sign = SIGNS[v.sign] || SIGNS[0];
  return `<svg class="crest" viewBox="0 0 100 120" width="${size}" height="${Math.round(size * 1.2)}" aria-hidden="true"><path d="${shape}" fill="${b}" stroke="#ffffff38" stroke-width="2"/><path d="${shape}" fill="none" stroke="${a}" stroke-width="5" transform="translate(6 7) scale(.88)"/><path d="${sign}" fill="${a}" fill-rule="evenodd" transform="translate(23 29) scale(2.25)"/></svg>`;
}
