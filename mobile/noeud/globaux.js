// What the modules of src/main expect from Node, given to each of them by the build.
export { Buffer } from 'buffer';
export { reach as fetch } from './reseau.js';
export const process = { env: {}, argv: [], platform: 'android', arch: 'arm64', versions: {}, pid: 1, on() {}, cwd: () => '/' };
export const setImmediate = (f, ...a) => setTimeout(f, 0, ...a);
