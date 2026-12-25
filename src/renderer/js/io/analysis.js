// "Fichier d'analyse": one ride as a CSV file, second by second, with the
// settings, the devices, how the home trainer was driven and the Bluetooth
// events. Made to be opened in Excel (French: ";" and decimal comma) and to be
// sent for analysis. No GPS position (only the position along the route).
import { CDA_PRESETS } from '../ride/session.js';

export const ANALYSIS_FORMAT = 1;

const CTL_LABEL = { ok: 'pilotée', pending: 'en attente', noack: 'sans confirmation', refused: 'refusée', unsupported: 'non prise en charge', error: 'erreur', none: 'non pilotable', sim: 'simulateur' };

function num(v, digits = 0) {
  if (v == null || !Number.isFinite(+v)) return '';
  return (+v).toFixed(digits).replace('.', ',');
}
function cell(v) {
  const s = v == null ? '' : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function hms(t) {
  t = Math.max(0, Math.round(t));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function devLine(d) {
  if (!d) return 'aucun';
  const kind = { ftms: 'FTMS', fec: 'Tacx FE-C', wahoo: 'commandes Wahoo', cps: 'puissance seule', csc: 'cadence', hrm: 'cardio', sim: 'simulateur' }[d.kind] || d.kind || '';
  return `${d.name || 'appareil'}${kind ? ' (' + kind + ')' : ''}`;
}
function ctlLine(c) {
  if (!c) return 'inconnu';
  const st = c.stats;
  const counts = st ? ` · commandes envoyées ${st.sent}, confirmées ${st.ok}, refusées ${st.refused}, sans réponse ${st.noAck}, en échec ${st.failed}` : '';
  const feat = c.features ? ` · FTMS annonce simulation de pente ${c.features.sim ? 'oui' : 'non'}, ERG ${c.features.power ? 'oui' : 'non'}` : '';
  return `${c.text || CTL_LABEL[c.state] || c.state}${counts}${feat}${c.message ? ' · ' + c.message : ''}`;
}

export function analysisCsv(doc, appVersion = '') {
  const S = doc.samples || {};
  const n = (S.t || []).length;
  const s = doc.summary || {};
  const p = doc.profile || {};
  const sim = doc.sim || null;
  const po = doc.pathOpts || {};
  const L = [];
  const meta = (k, ...vals) => L.push(['# ' + k, ...vals].map(cell).join(';'));

  meta('CycloSim 3D – fichier d’analyse de sortie', `format ${ANALYSIS_FORMAT}`, appVersion ? 'logiciel ' + appVersion : '');
  meta('sortie', doc.name || '');
  meta('date', doc.startedAt || doc.createdAt || '');
  meta('parcours', doc.routeName || '', `portion ${num(po.start)}–${num(po.end)} m`, `mode ${po.mode || 'once'}`, `tours ${po.laps ?? 1}`);
  meta('cycliste', `poids ${num(p.weightKg, 1)} kg`, `vélo ${num(p.bikeKg, 1)} kg`, `FTP ${num(p.ftp)} W`, `FC max ${num(p.maxHr)}`);
  if (sim) meta('simulation', `ressenti des montées ${num(sim.difficulty)} %`, `ressenti des descentes ${num(sim.descentFactor)} %`, `position ${CDA_PRESETS[sim.position]?.label || sim.position} (CdA ${num(sim.cda, 3)})`, `Crr ${num(sim.crr, 4)}`);
  else meta('simulation', 'non enregistrée (sortie faite avant la version 1.2.1)');
  const dv = doc.devices;
  if (dv && dv.start) {
    meta('home trainer', devLine(dv.start.trainer));
    meta('capteur de puissance', devLine(dv.start.power));
    meta('cardio', devLine(dv.start.hr));
    meta('capteur de cadence', devLine(dv.start.cadence));
    meta('résistance au départ', ctlLine(dv.start.control));
    if (dv.end) meta('résistance à l’arrivée', ctlLine(dv.end.control));
  } else meta('appareils', 'non enregistrés (sortie faite avant la version 1.2.1 : pas de données de pilotage du home trainer)');
  if (doc.workout) meta('séance', doc.workout.name);
  meta(
    'résumé',
    `durée ${hms(s.duration)}`,
    `distance ${num((s.distance || 0) / 1000, 2)} km`,
    `vitesse moy ${num((s.avgSpeed || 0) * 3.6, 1)} km/h`,
    `vitesse max ${num((s.maxSpeed || 0) * 3.6, 1)} km/h`,
    `puissance moy ${num(s.avgPower)} W`,
    `puissance max ${num(s.maxPower)} W`,
    `NP ${num(s.np)} W`,
    `IF ${num(s.if, 2)}`,
    `TSS ${num(s.tss)}`,
    `travail ${num(s.kj)} kJ`,
    `cadence moy ${num(s.avgCadence)}`,
    `FC moy ${num(s.avgHr)}`,
    `FC max ${num(s.maxHr)}`,
    `dénivelé + ${num(s.ascent)} m`,
  );
  for (const e of doc.events || []) meta('événement', hms(e.t), e.msg);
  meta('colonnes', 'pente_envoyee = pente × ressenti des montées (× ressenti des descentes en descente) · pente_confirmee = pente acceptée par le home trainer · vitesse et puissance home trainer = valeurs mesurées par le home trainer lui-même');
  L.push('');

  const cols = ['temps_s', 'distance_m', 'position_parcours_m', 'vitesse_kmh', 'puissance_w', 'cadence_rpm', 'fc_bpm', 'pente_parcours_pct', 'altitude_m', 'objectif_w', 'mode', 'pente_envoyee_pct', 'pente_confirmee_pct', 'consigne_erg_confirmee_w', 'vitesse_home_trainer_kmh', 'puissance_home_trainer_w', 'resistance', 'aspiration_pct'];
  L.push(cols.join(';'));
  const at = (k, i) => (S[k] ? S[k][i] : null);
  for (let i = 0; i < n; i++) {
    const erg = at('mode', i) === 'erg';
    const conf = at('tconf', i);
    L.push(
      [
        num(at('t', i)),
        num(at('dist', i), 1),
        num(at('pos', i), 1),
        num(at('speed', i) * 3.6, 2),
        num(at('power', i)),
        num(at('cad', i)),
        num(at('hr', i)),
        num(at('grade', i), 1),
        num(at('alt', i), 1),
        num(at('target', i)),
        at('mode', i) || '',
        num(at('tgrade', i), 1),
        erg ? '' : num(conf, 1),
        erg ? num(conf) : '',
        num(at('tspeed', i), 1),
        num(at('tpower', i)),
        CTL_LABEL[at('ctl', i)] || '',
        num(at('draft', i)),
      ].join(';'),
    );
  }
  return '\ufeff' + L.join('\r\n') + '\r\n';
}
