// A ride made on the simulator, for a part or for the whole: it stays in the History
// with its figures, but it makes no record of any kind (user, 28 Dec). r: a ride, or
// its summary.
// Every ride made here keeps its settings in « sim » (the slope felt, the drag): that says nothing
// of the trainer. Only « sim: true » of a summary does, or the kind of the trainer.
// (__cycloCounts: only for the tests, which have no home trainer to ride records with)
export const simulated = (r) => !!r && !globalThis.__cycloCounts && (r.sim === true || ['start', 'end'].some((k) => r.devices?.[k]?.trainer?.kind === 'sim'));
export const SIM_WORDS = 'Sortie au simulateur : elle ne fait aucun record';
