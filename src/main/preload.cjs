// Bridge between the windows and the main process. Keep this small.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('samjet', {
  listBibles: () => ipcRenderer.invoke('bibles:list'),
  loadBible: (id) => ipcRenderer.invoke('bibles:load', id).then((s) => JSON.parse(s)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  openOutput: (displayId) => ipcRenderer.invoke('output:open', displayId),
  closeOutput: () => ipcRenderer.invoke('output:close'),
  show: (slide) => ipcRenderer.send('output:show', slide),
  sendTimer: (timer) => ipcRenderer.send('output:timer', timer),
  openStage: (displayId) => ipcRenderer.invoke('stage:open', displayId),
  closeStage: () => ipcRenderer.invoke('stage:close'),
  decks: {
    load: () => ipcRenderer.invoke('decks:load'),
    save: (data) => ipcRenderer.invoke('decks:save', data),
    importPptx: (data) => ipcRenderer.invoke('decks:importPptx', data),
    exportPptx: (deck) => ipcRenderer.invoke('decks:exportPptx', deck),
    exportPdf: (deck) => ipcRenderer.invoke('decks:exportPdf', deck),
  },
  printReady: () => ipcRenderer.send('print:ready'),
  songs: {
    load: () => ipcRenderer.invoke('songs:load'),
    save: (data) => ipcRenderer.invoke('songs:save', data),
    importFiles: (files) => ipcRenderer.invoke('songs:importFiles', files),
    pickFolder: () => ipcRenderer.invoke('songs:pickFolder'),
    findEasyWorship: () => ipcRenderer.invoke('songs:findEasyWorship'),
    pickEasyWorship: () => ipcRenderer.invoke('songs:pickEasyWorship'),
    importEasyWorship: (dir) => ipcRenderer.invoke('songs:importEasyWorship', dir),
    exportUsage: (csv) => ipcRenderer.invoke('songs:exportUsage', csv),
  },
  on: (channel, fn) => {
    const allowed = ['print:deck', 'output:show', 'output:settings', 'output:timer', 'output:state', 'stage:state', 'displays:changed'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
