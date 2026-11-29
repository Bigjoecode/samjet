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
  on: (channel, fn) => {
    const allowed = ['output:show', 'output:settings', 'output:state', 'displays:changed'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
