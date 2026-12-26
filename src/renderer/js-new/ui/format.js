// Number / time formatting (French conventions).

export function fmtTime(sec, forceHours = false) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(h || forceHours ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h || forceHours ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function fmtDuration(sec) {
  const min = Math.round((sec || 0) / 60), h = Math.floor(min / 60), m = min % 60; // (never « 1 h 60 »)
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

export function fmtNum(v, digits = 0) {
  if (v == null || !Number.isFinite(v)) return '--';
  return v.toFixed(digits).replace('.', ',').replace(/^-(0(,0*)?)$/, '$1'); // no "-0,0"
}

export function fmtKm(m, digits = 1) {
  return fmtNum((m || 0) / 1000, digits) + ' km';
}

// Writes dates in French, in one form (options of Intl.DateTimeFormat). The
// formatter is made once: making one for each date takes a hundred times longer
// than writing it, and a tab writes hundreds of them.
export function dateFormat(options) {
  let f = null;
  return (date) => {
    const d = new Date(date);
    return Number.isNaN(+d) ? 'date inconnue' : (f ||= new Intl.DateTimeFormat('fr-FR', options)).format(d);
  };
}

export const fmtDate = dateFormat({ dateStyle: 'medium', timeStyle: 'short' });

export function parseTime(str) {
  // "mm:ss" or "h:mm:ss" or seconds
  const parts = String(str).trim().split(':').map(Number);
  if (parts.some((x) => !Number.isFinite(x))) return null;
  return parts.reduce((a, x) => a * 60 + x, 0);
}

// Weight in kg: "62 kg", "62,5 kg".
export function fmtKg(kg) {
  if (kg == null || !Number.isFinite(+kg)) return '--';
  const r = Math.round(kg * 10) / 10;
  return fmtNum(r, r % 1 ? 1 : 0) + ' kg';
}
