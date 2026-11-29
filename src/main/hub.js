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
import os from 'node:os';
import { BrowserWindow, screen } from 'electron';
import { outputsFrom } from '../shared/themes.js';
import { addWords } from '../shared/live-words.js';

export const COMMANDS = ['next', 'prev', 'clear', 'black', 'logo', 'live', 'show', 'play', 'pause', 'plan', 'planitem', 'fade', 'quick', 'say'];

/** This computer's addresses on the local network, for phones to connect to. */
export function lanAddresses() {
  // Virtual adapters (VirtualBox, VMware, Hyper-V, WSL, Docker, VPNs) can't be reached by phones,
  // so real Wi-Fi and Ethernet addresses come first.
  const virtual = /virtual|vbox|vmware|vethernet|hyper-v|wsl|docker|loopback|tailscale|zerotier|vpn|tap|tun/i;
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list || []).map((a) => ({ ...a, name })))
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .sort((a, b) => virtual.test(a.name) - virtual.test(b.name) || /wi-?fi|wlan|wireless/i.test(b.name) - /wi-?fi|wlan|wireless/i.test(a.name))
    .map((a) => a.address);
}

/** Only what screens need: never the Deepgram key or other private settings. */
export function publicSettings(s) {
  return { theme: s.theme, themes: s.themes || [], outputs: outputsFrom(s), fontScale: s.fontScale, timerLook: s.timerLook || {} };
}

export function createHub({ ROOT, preload, readSettings, onCommand, onState, mediaDir, getPublished = () => [], onRequest = () => {}, getAttendance = () => null, onAttendance = () => null, getRequests = () => [], onRequestUpdate = () => null }) {
  const recent = new Map(); // phone address -> times of its last requests (rate limit)
  // history: what has been on screen today, for members who join late.
  const state = { slide: { kind: 'blank' }, timer: null, alert: null, history: [], next: null, stageMessage: null, media: null, plan: null, quick: null, words: [] };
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
    w.webContents.send('output:next', state.next);
    w.webContents.send('output:stagemsg', state.stageMessage);
    if (state.media) w.webContents.send('output:media', state.media);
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
      webPreferences: { preload, contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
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
    const type = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' }[ext];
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

  function isLocal(req) {
    const a = req.socket.remoteAddress || '';
    return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  }
  function allowed(req, url) {
    if (isLocal(req)) return true;
    const pin = String(readSettings().server?.pin || '');
    const given = String(req.headers['x-samjet-pin'] || url.searchParams.get('pin') || '');
    return pin.length >= 4 && given === pin;
  }

  function json(res, code, data) {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(data));
  }

  function indexPage() {
    const outs = outputsFrom(readSettings());
    const rows = outs.map((o) => `<li><a href="/output/${o.id}">${o.name.replace(/</g, '&lt;')}</a> <code>/output/${o.id}</code></li>`).join('');
    return `<!doctype html><meta charset="utf-8"><title>SAM Jet</title><style>body{font:16px system-ui;background:#0e1220;color:#e8ebf3;padding:30px;max-width:720px}a{color:#e2b64a}code{color:#8b93ab}</style>
<h1>SAM Jet</h1><h2>Outputs</h2><p>In OBS, add a <b>Browser Source</b> with one of these addresses, size 1920 × 1080.</p><ul>${rows}</ul><p>Timer only (stage monitor): <a href="/output/stage">/output/stage</a> · Band chords: <a href="/band">/band</a></p>
<h2>Remote control</h2><p>GET or POST <code>/api/control/next</code>, <code>prev</code>, <code>clear</code>, <code>black</code>, <code>logo</code>, <code>live</code>, <code>play</code>, <code>pause</code> (videos), <code>fade</code> (fade the music), <code>plan</code> (start the next plan item), <code>planitem?i=2</code> (start plan item 3). Status: <a href="/api/status">/api/status</a></p>`;
  }

  function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type, X-SamJet-Pin' }); return res.end(); }
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(indexPage()); }
    const out = p.match(/^\/output\/([a-z0-9-]{1,24})\/?$/);
    if (out) {
      const q = out[1] === 'stage' ? 'role=stage' : `output=${out[1]}`;
      res.writeHead(302, { Location: `/r/output.html?${q}&web=1` });
      return res.end();
    }
    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const first = { settings: publicSettings(readSettings()), show: state.slide, timer: state.timer, alert: state.alert, next: state.next, stagemsg: state.stageMessage, media: state.media || undefined, plan: state.plan || undefined, quick: state.quick || undefined, wordsall: state.words };
      for (const [type, data] of Object.entries(first)) if (data !== undefined) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      clients.add(res);
      report();
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); report(); });
      return;
    }
    // Members' page: read-only, open to anyone on the church network.
    if (p === '/live' || p === '/live/') { res.writeHead(302, { Location: '/r/members.html' }); return res.end(); }
    // Band page: the lyrics with chords, read-only, for musicians' phones and tablets.
    if (p === '/band' || p === '/band/') { res.writeHead(302, { Location: '/r/band.html' }); return res.end(); }
    if (p === '/live/today') {
      const s = readSettings();
      return json(res, 200, { church: s.churchName || '', history: state.history, notes: getPublished() });
    }
    // Prayer requests, questions and testimonies from members' phones.
    if (p === '/live/request' && req.method === 'POST') {
      const who = req.socket.remoteAddress || '?';
      const times = (recent.get(who) || []).filter((t) => Date.now() - t < 60000);
      if (times.length >= 5) return json(res, 429, { error: 'Please wait a minute before sending another.' });
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 8000) req.destroy(); });
      req.on('end', () => {
        try {
          const d = JSON.parse(body);
          const text = String(d.text || '').trim().slice(0, 1000);
          if (text.length < 3) return json(res, 400, { error: 'Please write a little more.' });
          times.push(Date.now());
          recent.set(who, times);
          onRequest({ kind: ['prayer', 'question', 'testimony'].includes(d.kind) ? d.kind : 'prayer', name: String(d.name || '').trim().slice(0, 60), text, at: Date.now() });
          json(res, 200, { ok: true });
        } catch {
          json(res, 400, { error: 'That could not be read.' });
        }
      });
      return;
    }
    // Phone remote for the media team (asks for the PIN).
    if (p === '/remote' || p === '/remote/') { res.writeHead(302, { Location: '/r/remote.html' }); return res.end(); }
    if (p === '/api/check-pin') return json(res, allowed(req, url) ? 200 : 401, { ok: allowed(req, url) });

    // Prayer team page: the requests from members' phones (needs the PIN).
    if (p === '/prayer' || p === '/prayer/') { res.writeHead(302, { Location: '/r/prayer.html' }); return res.end(); }
    if (p === '/api/requests') {
      if (!allowed(req, url)) return json(res, 401, { error: 'Wrong or missing PIN' });
      if (req.method === 'GET') return json(res, 200, getRequests());
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 4000) req.destroy(); });
        req.on('end', () => {
          try {
            const d = JSON.parse(body);
            json(res, 200, onRequestUpdate({ id: String(d.id || ''), done: !!d.done }) || { ok: false });
          } catch { json(res, 400, { error: 'That could not be read.' }); }
        });
        return;
      }
    }

    // Ushers' page: today's attendance and first timers (needs the PIN, like the remote).
    if (p === '/ushers' || p === '/ushers/') { res.writeHead(302, { Location: '/r/ushers.html' }); return res.end(); }
    if (p === '/api/ushers') {
      if (!allowed(req, url)) return json(res, 401, { error: 'Wrong or missing PIN' });
      if (req.method === 'GET') return json(res, 200, getAttendance() || {});
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 20000) req.destroy(); });
        req.on('end', () => {
          try { json(res, 200, onAttendance(JSON.parse(body)) || {}); } catch { json(res, 400, { error: 'That could not be read.' }); }
        });
        return;
      }
    }

    if (p === '/api/status') {
      const s = state.slide || {};
      return json(res, 200, { live: { kind: s.kind, reference: s.reference || null, text: s.kind === 'text' ? s.text : undefined }, alert: state.alert?.text || null, outputs: outputsFrom(readSettings()).map((o) => ({ id: o.id, name: o.name, shows: o.shows, open: windows.has(o.id) })) });
    }
    const cmd = p.match(/^\/api\/control\/([a-z]+)\/?$/);
    if (cmd && COMMANDS.includes(cmd[1])) {
      // Control from another device needs the PIN; this computer (OBS, Companion) doesn't.
      if (!allowed(req, url)) return json(res, 401, { error: 'Wrong or missing PIN' });
      onCommand(cmd[1], { ref: (url.searchParams.get('ref') || '').slice(0, 60), i: Number.parseInt(url.searchParams.get('i') || '', 10), text: (url.searchParams.get('text') || '').trim().slice(0, 200) });
      return json(res, 200, { ok: true, command: cmd[1] });
    }
    if (p.startsWith('/api/')) return json(res, 404, { error: 'Unknown command', commands: COMMANDS });
    // Background videos, with range requests so OBS can seek and loop.
    const media = p.match(/^\/media\/([a-f0-9]{16}\.(mp4|webm|mov|m4v|jpg|jpeg|png|gif|webp))$/);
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
    show(slide) {
      state.slide = slide;
      if (slide && (slide.kind === 'verse' || slide.kind === 'text') && state.history[0]?.reference !== slide.reference) {
        const today = new Date().toDateString();
        state.history = state.history.filter((h) => new Date(h.at).toDateString() === today);
        state.history.unshift({ kind: slide.kind, reference: slide.reference, translation: slide.translation, text: slide.kind === 'text' ? slide.text : slide.verses.map((v) => v.text).join(' '), at: Date.now() });
        state.history = state.history.slice(0, 100);
      }
      send('show', slide);
    },
    timer(t) { state.timer = t; send('timer', t); },
    alert(a) { state.alert = a; send('alert', a); },
    next(n) { state.next = n; send('next', n); },
    stageMessage(m) { state.stageMessage = m; send('stagemsg', m); },
    media(m) { state.media = m; send('media', m); },
    plan(p) { state.plan = p; send('plan', p); },
    quick(q) { state.quick = q; send('quick', q); },
    // Live words: what the preacher says (and its translation), for phones and subtitles.
    words(w) {
      if (!w || typeof w !== 'object') return;
      if (w.clear) { state.words = []; send('wordsall', []); return; }
      const entry = { id: w.id, at: Date.now() };
      if (w.text) entry.text = String(w.text).slice(0, 2000);
      if (w.translated) { entry.translated = String(w.translated).slice(0, 4000); entry.lang = String(w.lang || '').slice(0, 40); }
      state.words = addWords(state.words, entry);
      send('words', state.words.find((e) => e.id === w.id));
    },
    settingsChanged() { send('settings', publicSettings(readSettings())); },
    openOutput,
    closeOutput,
    openStage,
    closeStage,
    closeAll,
    startServers,
    stopServers,
    status: () => ({ open: [...windows.keys()], stage: !!stageWin, clients: clients.size, server: address(), addresses: lanAddresses() }),
  };
}

/** The address of an OSC message ("/samjet/next"); arguments are ignored. */
export function readOscAddress(buf) {
  if (!buf.length || buf[0] !== 0x2f) return null; // must start with "/"
  const end = buf.indexOf(0);
  return buf.toString('ascii', 0, end < 0 ? buf.length : end);
}
