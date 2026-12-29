// A ride made on the simulator, for a part or for the whole: it stays in the History
// with its figures, but it makes no record of any kind (user, 28 Dec). r: a ride, or
// its summary.
// (__cycloCounts: only for the tests, which have no home trainer to ride records with)
export const simulated = (r) => !!r && !globalThis.__cycloCounts && (!!r.sim || ['start', 'end'].some((k) => r.devices?.[k]?.trainer?.kind === 'sim'));
export const SIM_WORDS = 'Sortie au simulateur : elle ne fait aucun record';
