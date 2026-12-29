// The page of the film (film-window.js): it is told what to show, and says what was asked there.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cyclo', {
  isElectron: true,
  film: (name) => ipcRenderer.invoke('film:read', name),
  // (the settings belong to the application: only the choice made here goes back to it)
  settings: { set: async (s) => ipcRenderer.send('film:news', { what: 'music', on: s.graphics.filmMusic !== false }) },
});
contextBridge.exposeInMainWorld('cycloFilm', {
  on: (what, cb) => ipcRenderer.on('film:' + what, (_e, v) => cb(v)),
  tell: (what) => ipcRenderer.send('film:' + what),
  news: (what, v) => ipcRenderer.send('film:news', { ...v, what }),
});
