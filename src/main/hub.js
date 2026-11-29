// The output hub: everything that shows SAM Jet to the room or the stream.
//
// - Output windows: one per configured output, on its own screen.
// - The stage monitor (timer only).
// - A small web server so OBS, vMix or a browser can show any output
//   (http://localhost:4316/output/<id>) with a transparent background.
// - Remote control over HTTP (/api/...) and OSC (UDP), for a Stream Deck,
//   Bitfocus Companion or a lighting desk.

import http from 'node:http';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, screen } from 'electron';
import { outputsFrom } from '../shared/themes.js';

export const COMMANDS = ['next', 'prev', 'clear', 'black', 'logo', 'live'];

/** Only what screens need: never the Deepgram key or other private settings. */
export function publicSettings(s) {
  return { theme: s.theme, themes: s.themes || [], outputs: outputsFrom(s), fontScale: s.fontScale, timerLook: s.timerLook || {} };
}

export function createHub({ ROOT, preload, readSettings, onCommand, onState, mediaDir }) {
  const state = { slide: { kind: 'blank' }, timer: null, alert: null };
  const windows = new Map(); // output id -> BrowserWindow
  let stageWin = null;
  const clients = new Set(); // web outputs listening for updates
  let server = null;
  let osc = null;

  const all = () => [...windows.values(), stageWin].filter((w) => w && !w.isDestroyed());

  function send(type, data) {
    for (const w of all()) w.webContents.send(`output:${type}`, data);
    const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(msg);
  }
  function sendAllTo(w) {
    w.webContents.send('output:settings', publicSettings(readSettings()));
    w.webContents.send('output:show', state.slide);
    if (state.timer) w.webContents.send('output:timer', state.timer);
    w.webContents.send('output:alert', state.alert);
  }
  const report = () => onState({ open: [...windows.keys()], stage: !!stageWin, clients: clients.size, server: server ? address() : null });

  // ---------- windows ----------

  function pickDisplay(id) {
    const displays = screen.getAllDisplays();
    return displays.find((d) => d.id === id) || displays.find((d) => d.id !== screen.getPrimaryDisplay().id) || screen.getPrimaryDisplay();
  }

  function openWindow({ id, displayId, query, title, onClosed }) {
    const display = pickDisplay(displayId);
    const external = display.id !== screen.getPrimaryDisplay().id;
    const small = { width: 800, height: 450, x: display.bounds.x + 80 + windows.size * 40, y: display.bounds.y + 80 + windows.size * 40 };
    const win = new BrowserWindow({
      ...(external ? display.bounds : small),
      fullscreen: external,
      frame: !external,
      title,
      backgroundColor: '#000000',
      webPreferences: { preload, contextIsolation: true, sandbox: true },
    });
    win.removeMenu();
    win.loadFile(path.join(ROOT, 'src/renderer/output.html'), { query });
    win.webContents.on('did-finish-load', () => sendAllTo(win));
    win.on('closed', onClosed);
    win.samjetDisplay = display.id;
    return win;
  }

  function openOutput(id) {
    const output = outputsFrom(readSettings()).find((o) => o.id === id);
    if (!output || output.displayId === 'none') return; // OBS / browser only
    const existing = windows.get(id);
    if (existing && !existing.isDestroyed()) {
      const display = pickDisplay(output.displayId);
      if (existing.samjetDisplay !== display.id) { existing.close(); } else { existing.show(); return; }
    }
    const win = openWindow({
      id,
      displayId: output.displayId,
      query: { output: id },
      title: `SAM Jet Output – ${output.name}`,
      onClosed: () => { if (windows.get(id) === win) windows.delete(id); report(); },
    });
    windows.set(id, win);
    report();
  }
  function closeOutput(id) {
    windows.get(id)?.close();
  }

  function openStage(displayId) {
    if (stageWin && !stageWin.isDestroyed()) stageWin.close();
    stageWin = openWindow({
      displayId,
      query: { role: 'stage' },
      title: 'SAM Jet Stage Timer',
      onClosed: () => { stageWin = null; report(); },
    });
    report();
  }
  const closeStage = () => stageWin?.close();
  const closeAll = () => { for (const w of all()) w.close(); };

  // ---------- web server (OBS browser source) and HTTP remote ----------

  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  const MOUNTS = { '/r/': path.join(ROOT, 'src/renderer'), '/shared/': path.join(ROOT, 'src/shared') };

  function serveFile(res, urlPath) {
    for (const [prefix, dir] of Object.entries(MOUNTS)) {
      if (!urlPath.startsWith(prefix)) continue;
      const file = path.normalize(path.join(dir, decodeURIComponent(urlPath.slice(prefix.length))));
      const type = TYPES[path.extname(file)];
      if (!file.startsWith(dir + path.sep) || !type || !fs.existsSync(file)) break;
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      fs.createReadStream(file).pipe(res);
      return true;
    }
    return false;
  }

  function serveMedia(req, res, file, ext) {
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(file).size;
    const type = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }[ext];
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const start = range[1] ? +range[1] : 0;
      const end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    fs.createReadStream(file).pipe(res);
  }

  function json(res, code, data) {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(data));
  }

  function indexPage() {
    const outs = outputsFrom(readSettings());
    const rows = outs.map((o) => `<li><a href="/output/${o.id}">${o.name.replace(/</g, '&lt;')}</a> <code>/output/${o.id}</code></li>`).join('');
    return `<!doctype html><meta charset="utf-8"><title>SAM Jet</title><style>body{font:16px system-ui;background:#0e1220;color:#e8ebf3;padding:30px;max-width:720px}a{color:#e2b64a}code{color:#8b93ab}</style>
<h1>SAM Jet</h1><h2>Outputs</h2><p>In OBS, add a <b>Browser Source</b> with one of these addresses, size 1920 × 1080.</p><ul>${rows}</ul><p>Timer only (stage monitor): <a href="/output/stage">/output/stage</a></p>
<h2>Remote control</h2><p>GET or POST <code>/api/control/next</code>, <code>prev</code>, <code>clear</code>, <code>black</code>, <code>logo</code>, <code>live</code>. Status: <a href="/api/status">/api/status</a></p>`;
  }

  function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type' }); return res.end(); }
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(indexPage()); }
    const out = p.match(/^\/output\/([a-z0-9-]{1,24})\/?$/);
    if (out) {
      const q = out[1] === 'stage' ? 'role=stage' : `output=${out[1]}`;
      res.writeHead(302, { Location: `/r/output.html?${q}&web=1` });
      return res.end();
    }
    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const first = { settings: publicSettings(readSettings()), show: state.slide, timer: state.timer, alert: state.alert };
      for (const [type, data] of Object.entries(first)) if (data !== undefined) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      clients.add(res);
      report();
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); report(); });
      return;
    }
    if (p === '/api/status') {
      const s = state.slide || {};
      return json(res, 200, { live: { kind: s.kind, reference: s.reference || null, text: s.kind === 'text' ? s.text : undefined }, alert: state.alert?.text || null, outputs: outputsFrom(readSettings()).map((o) => ({ id: o.id, name: o.name, shows: o.shows, open: windows.has(o.id) })) });
    }
    const cmd = p.match(/^\/api\/control\/([a-z]+)\/?$/);
    if (cmd && COMMANDS.includes(cmd[1])) {
      onCommand(cmd[1]);
      return json(res, 200, { ok: true, command: cmd[1] });
    }
    if (p.startsWith('/api/')) return json(res, 404, { error: 'Unknown command', commands: COMMANDS });
    // Background videos, with range requests so OBS can seek and loop.
    const media = p.match(/^\/media\/([a-f0-9]{16}\.(mp4|webm|mov|m4v))$/);
    if (media && mediaDir) return serveMedia(req, res, path.join(mediaDir(), media[1]), media[2]);
    if (req.method === 'GET' && serveFile(res, p)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }

  function address() {
    const a = server?.address();
    return a ? { port: a.port, network: a.address !== '127.0.0.1' } : null;
  }

  /** Starts (or restarts) the web server and OSC listener from settings. */
  async function startServers() {
    const cfg = { port: 4316, network: false, osc: false, oscPort: 8000, ...(readSettings().server || {}) };
    const host = cfg.network ? '0.0.0.0' : '127.0.0.1';
    await stopServers();
    const errors = [];
    await new Promise((resolve) => {
      server = http.createServer(handle);
      server.on('error', (err) => { errors.push(`Web server: ${err.code === 'EADDRINUSE' ? `port ${cfg.port} is already in use` : err.message}`); server = null; resolve(); });
      server.listen(cfg.port, host, resolve);
    });
    if (cfg.osc) {
      await new Promise((resolve) => {
        osc = dgram.createSocket('udp4');
        osc.on('message', (msg) => {
          const address = readOscAddress(msg);
          const m = address?.match(/^\/samjet\/([a-z]+)$/);
          if (m && COMMANDS.includes(m[1])) onCommand(m[1]);
        });
        osc.on('error', (err) => { errors.push(`OSC: ${err.code === 'EADDRINUSE' ? `port ${cfg.oscPort} is already in use` : err.message}`); osc = null; resolve(); });
        osc.bind(cfg.oscPort, host, resolve);
      });
    }
    report();
    return { server: address(), osc: osc ? cfg.oscPort : null, errors };
  }
  async function stopServers() {
    for (const res of clients) res.end();
    clients.clear();
    if (server) await new Promise((r) => server.close(() => r()));
    server = null;
    if (osc) { try { osc.close(); } catch { /* already closed */ } }
    osc = null;
  }

  return {
    state,
    send,
    show(slide) { state.slide = slide; send('show', slide); },
    timer(t) { state.timer = t; send('timer', t); },
    alert(a) { state.alert = a; send('alert', a); },
    settingsChanged() { send('settings', publicSettings(readSettings())); },
    openOutput,
    closeOutput,
    openStage,
    closeStage,
    closeAll,
    startServers,
    stopServers,
    status: () => ({ open: [...windows.keys()], stage: !!stageWin, clients: clients.size, server: address() }),
  };
}

/** The address of an OSC message ("/samjet/next"); arguments are ignored. */
export function readOscAddress(buf) {
  if (!buf.length || buf[0] !== 0x2f) return null; // must start with "/"
  const end = buf.indexOf(0);
  return buf.toString('ascii', 0, end < 0 ? buf.length : end);
}
