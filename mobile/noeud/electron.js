// The part of Electron the modules of src/main use, on a phone.
import { reach } from './reseau.js';
import { native } from './natif.js';
const hands = new Map(), ears = new Map();
export const ipcMain = { handle: (ch, f) => hands.set(ch, f), removeHandler: (ch) => hands.delete(ch), on: () => {} };
const copy = (v) => (v === undefined ? v : structuredClone(v)); // (as between two processes: nobody changes what the other holds)
export const ipcRenderer = {
  invoke: async (ch, ...a) => {
    const f = hands.get(ch);
    if (!f) throw new Error('Cette fonction n’existe pas encore sur le téléphone.');
    return copy(await f({}, ...a.map(copy)));
  },
  send: () => {},
  on: (ch, f) => void (ears.get(ch) || ears.set(ch, new Set()).get(ch)).add(f),
  removeListener: (ch, f) => ears.get(ch)?.delete(f),
};
export const tell = (ch, v) => ears.get(ch)?.forEach((f) => f({}, copy(v)));
export const contextBridge = { exposeInMainWorld: (k, v) => (window[k] = v) };
export const app = {
  getPath: (k) => (k === 'userData' ? '/data' : '/cache/export'),
  getVersion: () => __VERSION__,
  isPackaged: true,
  on() {},
  setPath() {},
};
export const net = { fetch: reach, isOnline: () => navigator.onLine };
export const shell = { openExternal: (u) => native.ouvrir(u), openPath: async () => '', showItemInFolder() {} };
export const safeStorage = { isEncryptionAvailable: () => false }; // (the folder of an application is closed to the others)
export const session = { fromPartition: () => ({ webRequest: { onBeforeRequest() {} } }) };
export const Notification = { isSupported: () => false };
export const screen = {}, powerMonitor = {}, utilityProcess = {}, Menu = {}, dialog = {}, powerSaveBlocker = {};
// (only the window where one signs in to Strava: src/main/strava.js)
export class BrowserWindow {
  constructor() {
    this.f = {};
    this.gone = false;
    this.webContents = { on: (k, f) => (this.f[k] = f) };
  }
  on(k, f) {
    this.f[k] = f;
  }
  isDestroyed() {
    return this.gone;
  }
  close() {
    this.gone = true;
  }
  async loadURL(url) {
    const got = await native.demander('connexion', { url, retour: 'http://localhost/cyclosim-callback' });
    if (got && got.url) this.f['will-navigate']({ preventDefault() {} }, got.url);
    this.gone = true;
    this.f.closed && this.f.closed();
  }
}
export default { app, net, shell, ipcMain, ipcRenderer, contextBridge, BrowserWindow, session, safeStorage, Notification, dialog };
