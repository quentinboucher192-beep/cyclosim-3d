// os, util, child_process: the little that is asked of them
export const promisify = (f) => (...a) => new Promise((ok, no) => f(...a, (e, v) => (e ? no(e) : ok(v))));
export const tmpdir = () => '/cache', freemem = () => 1e9, totalmem = () => 4e9, cpus = () => [], platform = () => 'android', release = () => '', hostname = () => 'telephone', networkInterfaces = () => ({});
export const spawn = () => { throw new Error('Impossible sur un téléphone.'); }, execFile = (...a) => a.at(-1)(new Error('Impossible sur un téléphone.'));
export default { promisify, tmpdir, freemem, totalmem, cpus, platform, release, hostname, networkInterfaces, spawn, execFile };
