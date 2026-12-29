// The spectator window: it is given the ride, and may only close itself.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cycloEcran', {
  own: !process.argv.includes('--ecran-photo'),
  on: (cb) => {
    ipcRenderer.on('ecran:show', (_e, o) => cb(o));
    ipcRenderer.send('ecran:ready');
  },
  close: () => ipcRenderer.send('ecran:shut'),
});
