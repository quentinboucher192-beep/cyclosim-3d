// On its battery a laptop goes at half its speed, or less: said where the rider
// can still do something about it. The line goes by itself with the charger.
//   const off = batteryLine(el);  …  off();
export function batteryLine(el) {
  let b = null, gone = false;
  el.hidden = true;
  const show = () => {
    el.hidden = b.charging;
  };
  if (navigator.getBattery) {
    navigator.getBattery().then((x) => {
      if (gone) return;
      b = x;
      el.textContent = 'Votre ordinateur est sur batterie : il va nettement moins vite. Branchez le chargeur pour une image plus fluide.';
      b.addEventListener('chargingchange', show);
      show();
    }, () => {});
  }
  return () => {
    gone = true;
    if (b) b.removeEventListener('chargingchange', show);
  };
}
