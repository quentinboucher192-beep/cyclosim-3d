// The seasons of the landscape, by name (what they change: season.js). Summer is what everything was made in.
export const SEASONS = [
  { id: 'spring', name: 'Printemps' },
  { id: 'summer', name: 'Été' },
  { id: 'autumn', name: 'Automne' },
  { id: 'winter', name: 'Hiver' },
];
export const seasonOf = (id) => (SEASONS.some((s) => s.id === id) ? id : 'summer');
