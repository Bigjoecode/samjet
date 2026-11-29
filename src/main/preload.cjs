// Bridge between the windows and the main process. Keep this small.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('samjet', {
  listBibles: () => ipcRenderer.invoke('bibles:list'),
  loadBible: (id) => ipcRenderer.invoke('bibles:load', id).then((s) => JSON.parse(s)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  openOutput: (id) => ipcRenderer.invoke('output:open', id),
  closeOutput: (id) => ipcRenderer.invoke('output:close', id),
  outputStatus: () => ipcRenderer.invoke('output:status'),
  restartServer: () => ipcRenderer.invoke('server:restart'),
  sendAlert: (alert) => ipcRenderer.send('output:alert', alert),
  sendNext: (next) => ipcRenderer.send('output:next', next),
  sendStageMessage: (msg) => ipcRenderer.send('output:stagemsg', msg),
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
  makeQr: (text) => ipcRenderer.invoke('qr:make', text),
  pickMedia: () => ipcRenderer.invoke('media:pick'),
  report: {
    log: (day, entry) => ipcRenderer.invoke('report:log', { day, entry }),
    days: () => ipcRenderer.invoke('report:days'),
    load: (day) => ipcRenderer.invoke('report:load', day),
    remove: (day) => ipcRenderer.invoke('report:delete', day),
  },
  media: {
    load: () => ipcRenderer.invoke('media:load'),
    save: (data) => ipcRenderer.invoke('media:save', data),
    import: (paths) => ipcRenderer.invoke('media:import', paths),
    forget: (name) => ipcRenderer.invoke('media:forget', name),
    control: (ctl) => ipcRenderer.send('output:media', ctl),
    pathFor: (file) => webUtils.getPathForFile(file),
  },
  loadLexicon: () => ipcRenderer.invoke('lexicon:load'),
  loadInterlinear: (book) => ipcRenderer.invoke('interlinear:load', book),
  calendar: {
    fetch: (url) => ipcRenderer.invoke('calendar:fetch', url),
    file: () => ipcRenderer.invoke('calendar:file'),
  },
  exportSite: (kinds) => ipcRenderer.invoke('site:export', kinds),
  requests: {
    load: () => ipcRenderer.invoke('requests:load'),
    save: (list) => ipcRenderer.invoke('requests:save', list),
  },
  recording: {
    start: () => ipcRenderer.invoke('rec:start'),
    chunk: (id, data) => ipcRenderer.invoke('rec:chunk', id, data),
    stop: (id) => ipcRenderer.invoke('rec:stop', id),
    folder: () => ipcRenderer.invoke('rec:folder'),
  },
  backup: {
    save: (includeKeys) => ipcRenderer.invoke('backup:save', { includeKeys }),
    pick: () => ipcRenderer.invoke('backup:pick'),
    restore: () => ipcRenderer.invoke('backup:restore'),
    folder: () => ipcRenderer.invoke('backup:folder'),
  },
  studio: {
    load: () => ipcRenderer.invoke('studio:load'),
    save: (data) => ipcRenderer.invoke('studio:save', data),
    generate: (jobId, request) => ipcRenderer.invoke('studio:generate', { jobId, request }),
    cancel: (jobId) => ipcRenderer.invoke('studio:cancel', jobId),
    exportText: (title, text) => ipcRenderer.invoke('studio:exportText', { title, text }),
    exportPdf: (title, html) => ipcRenderer.invoke('studio:exportPdf', { title, html }),
  },
  exportTheme: (theme) => ipcRenderer.invoke('themes:export', theme),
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
    const allowed = ['output:media', 'output:next', 'output:stagemsg', 'requests:new', 'studio:chunk', 'print:deck', 'remote:command', 'output:alert', 'output:show', 'output:settings', 'output:timer', 'output:state', 'stage:state', 'displays:changed'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
