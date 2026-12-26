// What the computer is, in words, and what is wrong with it for the 3D.
import { fmtNum } from '../ui/format.js';

export const QUALITES = { low: 'Basse', medium: 'Moyenne', high: 'Haute' };
const VENDORS = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x1022: 'AMD', 0x8086: 'Intel', 0x106b: 'Apple', 0x5143: 'Qualcomm' };
const SOFT = /swiftshader|basic render|llvmpipe|softpipe|software/i;

// "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0 ps_5_0, D3D11)"
// -> "NVIDIA GeForce RTX 3060"
export function cardName(s) {
  let t = String(s || '').trim();
  const m = /^ANGLE \((.*)\)$/.exec(t);
  if (m) t = m[1].split(/, (?![^(]*\))/)[1] || m[1];
  t = t.replace(/^ANGLE Metal Renderer: /, '').replace(/ ?\(0x[0-9a-f]+\)/gi, '').replace(/ (Direct3D|vs_|ps_|OpenGL|\/PCIe|LLVM|DRM).*$/i, '');
  t = t.replace(/\((R|TM|C)\)/gi, '').replace(/^Mesa /, '').replace(/\s+/g, ' ').trim();
  return t || 'Inconnue';
}
export const isSoftware = (s) => SOFT.test(s || '');

export const cpuName = (s) =>
  String(s || '').replace(/\((R|TM)\)/gi, '').replace(/ (CPU )?@ .*$/i, '').replace(/ CPU\b/, '').replace(/ (\d+|\w+)-Core Processor.*$/i, '').replace(/ with Radeon.*$/i, '').replace(/^\d+th Gen /, '').replace(/\s+/g, ' ').trim() || 'Inconnu';

// The graphics chip of the processor, weaker than a card of its own.
const integrated = (name) => (/intel/i.test(name) && !/\barc\b/i.test(name)) || /radeon (vega \d+ )?graphics$|radeon \d{3}m( graphics)?$|radeon vega \d+/i.test(name);

// m: from the main process; card: what WebGL says; settings: of the application.
// [{ level: 'warn' | 'info', title, text, todo, act }]: act: 'settings' | 'restart'
export function warnings(m, card, settings) {
  const out = [], name = cardName(card);
  const off = isSoftware(card) || /disabled|unavailable/.test(m.webgl || ''), asked = settings.graphics.softwareGL, there = (m.cartes || []).find((c) => VENDORS[c.vendeur] && c.pilote);
  if (off && !asked && there && m.plateforme === 'win32') {
    // (it is there, with its driver: the 3D made it fall, and the browser has given it up)
    out.push({
      level: 'warn',
      title: 'CycloSim n’utilise plus votre carte graphique',
      text: `Elle est bien installée (${VENDORS[there.vendeur]}, pilote ${there.pilote}), mais elle a arrêté la 3D plusieurs fois de suite : CycloSim s’en passe jusqu’à ce qu’il soit relancé.`,
      todo: 'Il n’y a rien à installer : relancez CycloSim.',
      act: 'restart',
    });
  } else if (off || asked) {
    out.push({
      level: 'warn',
      title: 'Votre carte graphique n’est pas utilisée',
      text: 'L’image 3D est calculée par le processeur, beaucoup plus lentement. Aucun réglage de qualité ne peut le compenser.',
      todo: asked
        ? 'CycloSim dessine sans la carte graphique : décochez « Dépannage : dessiner la 3D sans la carte graphique » dans les Réglages, partie Graphismes.'
        : 'Installez le pilote de votre carte graphique depuis le site de son fabricant (NVIDIA, AMD ou Intel), puis redémarrez l’ordinateur. Si vous passez par un bureau à distance, la carte graphique n’est pas disponible.',
      act: asked ? 'settings' : '',
    });
  } else {
    const used = m.cartes.find((c) => c.active), better = m.cartes.find((c) => c !== used && (c.vendeur === 0x10de || (c.vendeur === 0x1002 && /intel/i.test(name))));
    if (better && integrated(name) && !/nvidia/i.test(name)) {
      out.push({
        level: 'warn',
        title: 'CycloSim 3D n’utilise pas votre meilleure carte graphique',
        text: `Votre ordinateur en a deux : la 3D est dessinée par ${name}, et non par la carte ${VENDORS[better.vendeur]}, plus puissante.`,
        todo: m.plateforme === 'win32'
          ? 'Clic droit sur le bureau de Windows › Paramètres d’affichage › Graphiques : ajoutez CycloSim 3D, choisissez Options › Hautes performances, puis relancez l’application.'
          : 'Dans les réglages du système, choisissez la carte la plus puissante pour CycloSim 3D, puis relancez l’application.',
      });
    }
  }
  if (m.batterie) out.push({ level: 'info', title: 'Votre ordinateur est sur batterie', text: 'Pour économiser l’énergie, la carte graphique et le processeur vont moins vite.', todo: 'Branchez le chargeur avant de rouler.' });
  return out;
}

const size = (e) => (e && e.largeur ? `${e.largeur} × ${e.hauteur}` : '');

// [{ label, value, more }] for the top of the tab (and the summary)
export function describe(m, card, settings) {
  const e = m.ecran || {}, soft = isSoftware(card);
  return [
    { label: 'Carte graphique', value: soft ? 'Non utilisée' : cardName(card), more: soft ? 'image calculée par le processeur' : (m.cartes.find((c) => c.active) || {}).pilote ? `pilote ${m.cartes.find((c) => c.active).pilote}` : '' },
    { label: 'Processeur', value: cpuName(m.processeur.modele), more: m.processeur.coeurs ? `${m.processeur.coeurs} cœurs logiques` : '' },
    { label: 'Mémoire', value: m.memoire_go ? `${fmtNum(m.memoire_go, m.memoire_go < 10 && m.memoire_go % 1 ? 1 : 0)} Go` : '--', more: '' },
    { label: 'Écran', value: size(e) || '--', more: [e.hz ? `${e.hz} Hz` : '', e.echelle ? `échelle ${Math.round(e.echelle * 100)} %` : ''].filter(Boolean).join(' · ') },
    { label: 'Qualité 3D', value: QUALITES[settings.graphics.quality] || settings.graphics.quality, more: settings.graphics.softwareGL ? 'sans carte graphique' : '' },
    { label: 'Version', value: m.version, more: '' },
  ];
}
