// Media tab: pictures and videos (announcement videos, testimonies, countdowns,
// photos) shown full screen on the outputs. Videos play on every screen together,
// with the sound from the screens set to play it (Outputs → Sound).
import { renderSlide, mediaUrl } from './slide.js';

export async function initMedia(ctx) {
  const { api, $, esc, toast } = ctx;
  const stored = await api.media.load();
  const M = { items: stored.items || [], selectedId: null, live: null, query: '' };
  // live = { id, playId, file, playing, ended }

  const byId = (id) => M.items.find((m) => m.id === id);
  const save = () => api.media.save({ items: M.items });
  const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const time = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––');
  const sizeText = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

  // ---------- library ----------

  function visible() {
    const q = M.query.trim().toLowerCase();
    return q ? M.items.filter((m) => m.label.toLowerCase().includes(q)) : M.items;
  }

  function renderLibrary() {
    const list = visible();
    $('mediaGrid').innerHTML = list.length
      ? list.map((m) => `<li data-id="${m.id}" class="${m.id === M.selectedId ? 'selected' : ''} ${m.id === M.live?.id ? 'live' : ''}" draggable="false">
          <div class="thumb">${m.thumb ? `<img src="${m.thumb}" alt="" />` : m.type === 'image' ? `<img src="${mediaUrl(m.name)}" alt="" loading="lazy" />` : `<video src="${mediaUrl(m.name)}#t=1" preload="metadata" muted></video>`}<span class="media-kind">${m.type === 'video' ? `&#9654; ${time(m.duration)}` : 'Picture'}</span></div>
          <div class="deck-name" title="${esc(m.label)}">${esc(m.label)}</div></li>`).join('')
      : `<li class="empty">${M.items.length ? 'Nothing matches.' : 'Press <b>+ Add</b> or drop pictures and videos here: announcement videos, testimonies, countdowns, event photos.'}</li>`;
  }

  function select(id) {
    M.selectedId = id;
    // Only move the highlight: redrawing the grid would break a double-click.
    for (const li of $('mediaGrid').children) li.classList.toggle('selected', li.dataset.id === id);
    $('mediaGrid').querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    renderDetail();
  }

  function slideFor(m, extra = {}) {
    return { kind: 'media', mediaType: m.type, file: m.name, label: m.label, fit: m.fit || 'contain', loop: !!m.loop, reference: m.label, mediaId: m.id, ...extra };
  }

  function renderDetail() {
    const m = byId(M.selectedId);
    $('mediaDetail').hidden = !m;
    $('noMedia').hidden = !!m;
    if (!m) { $('mediaPreview').innerHTML = ''; return; }
    renderSlide($('mediaPreview'), slideFor(m, { playId: 'preview' }), { ...ctx.state.settings, mediaPaused: true });
    $('mdLabel').value = m.label;
    $('mdFit').value = m.fit || 'contain';
    $('mdLoop').checked = !!m.loop;
    $('mdLoopRow').hidden = m.type !== 'video';
    $('mdInfo').textContent = [m.type === 'video' ? `Video, ${time(m.duration)}` : 'Picture', m.width && `${m.width} × ${m.height}`, sizeText(m.size || 0)].filter(Boolean).join(' · ');
  }

  // ---------- adding ----------

  // A small picture for the library, and the length of a video.
  function describe(item) {
    return new Promise((resolve) => {
      const done = (el, w, h, extra = {}) => {
        try {
          const c = document.createElement('canvas');
          c.width = 320;
          c.height = 180;
          const g = c.getContext('2d');
          g.fillStyle = '#000';
          g.fillRect(0, 0, 320, 180);
          const r = Math.min(320 / w, 180 / h);
          g.drawImage(el, (320 - w * r) / 2, (180 - h * r) / 2, w * r, h * r);
          resolve({ thumb: c.toDataURL('image/jpeg', 0.7), width: w, height: h, ...extra });
        } catch {
          resolve({ width: w, height: h, ...extra });
        }
      };
      const src = mediaUrl(item.name);
      if (item.type === 'image') {
        const img = new Image();
        img.onload = () => done(img, img.naturalWidth, img.naturalHeight);
        img.onerror = () => resolve({});
        img.src = src;
        return;
      }
      const v = Object.assign(document.createElement('video'), { muted: true, preload: 'auto', src });
      v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
      v.onseeked = () => done(v, v.videoWidth, v.videoHeight, { duration: v.duration });
      v.onerror = () => resolve({ unplayable: true });
      setTimeout(() => resolve({}), 8000);
    });
  }

  async function add(paths) {
    const stored = await api.media.import(paths);
    if (!stored.length) return paths ? toast('Those files are not pictures or videos SAM Jet can show (MP4, WebM, MOV, JPG, PNG, GIF, WebP)') : null;
    let last = null;
    for (const f of stored) {
      const info = await describe(f);
      if (info.unplayable) { toast(`${f.label} can't be played here. Try an MP4 (H.264) copy.`); await api.media.forget(f.name); continue; }
      const m = { id: newId(), name: f.name, label: f.label.replace(/\.[^.]+$/, '').slice(0, 80), type: f.type, size: f.size, fit: 'contain', loop: false, addedAt: Date.now(), ...info };
      delete m.unplayable;
      M.items.unshift(m);
      last = m;
    }
    await save();
    renderLibrary();
    if (last) {
      select(last.id);
      toast(stored.length === 1 ? `Added ${last.label}` : `Added ${stored.length} pictures and videos`);
    }
  }

  $('mediaAdd').onclick = () => add();
  $('mediaSearch').addEventListener('input', (e) => { M.query = e.target.value; renderLibrary(); });
  $('mediaSearch').addEventListener('keydown', (e) => e.stopPropagation());
  const zone = $('view-media');
  zone.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); zone.classList.add('dropping'); } });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('dropping'); });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dropping');
    const paths = [...e.dataTransfer.files].map((f) => api.media.pathFor(f)).filter(Boolean);
    if (paths.length) add(paths);
  });

  $('mediaGrid').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) select(li.dataset.id);
  });
  $('mediaGrid').addEventListener('dblclick', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) present(li.dataset.id);
  });

  // ---------- editing ----------

  const edit = (fn) => {
    const m = byId(M.selectedId);
    if (!m) return;
    fn(m);
    save();
    renderLibrary();
    renderDetail();
    // Changing the fit or loop of what is on screen changes it straight away.
    if (M.live?.id === m.id && ctx.state.live.kind === 'media') ctx.goLive({ ...ctx.state.live, fit: m.fit, loop: !!m.loop, label: m.label, reference: m.label }, { quiet: true });
  };
  $('mdLabel').addEventListener('keydown', (e) => e.stopPropagation());
  $('mdLabel').addEventListener('change', (e) => edit((m) => (m.label = e.target.value.trim().slice(0, 80) || m.label)));
  $('mdFit').onchange = (e) => edit((m) => (m.fit = e.target.value));
  $('mdLoop').onchange = (e) => edit((m) => (m.loop = e.target.checked));
  $('mdLive').onclick = () => present(M.selectedId);
  $('mdRemove').onclick = async () => {
    const m = byId(M.selectedId);
    if (!m) return;
    if ($('mdRemove').textContent !== 'Click again to remove') {
      $('mdRemove').textContent = 'Click again to remove';
      setTimeout(() => ($('mdRemove').textContent = 'Remove'), 3000);
      return;
    }
    $('mdRemove').textContent = 'Remove';
    if (M.live?.id === m.id) ctx.goLive({ kind: 'blank' });
    M.items = M.items.filter((x) => x !== m);
    await save();
    await api.media.forget(m.name);
    M.selectedId = M.items[0]?.id || null;
    renderLibrary();
    renderDetail();
    toast(`Removed ${m.label}`);
  };

  // ---------- on screen ----------

  function present(id) {
    const m = byId(id);
    if (!m) return;
    const playId = Date.now();
    ctx.goLive(slideFor(m, { playId }));
    if (m.type === 'video') control({ playing: true, time: 0 });
  }

  // The operator's own (silent) copy on the live monitor keeps time for everyone.
  const liveVideo = () => $('live').querySelector('.media-layer video');

  function control({ playing, time: at }) {
    if (!M.live) return;
    M.live.playing = playing;
    M.live.ended = false;
    const v = liveVideo();
    if (v) {
      if (at != null) v.currentTime = at;
      if (playing) v.play().catch(() => {});
      else v.pause();
    }
    api.media.control({ playId: M.live.playId, file: M.live.file, playing, time: at ?? v?.currentTime ?? 0, at: Date.now() });
    drawBar();
  }

  let watched = null;
  function watch() {
    const v = liveVideo();
    if (!v || v === watched) return;
    watched = v;
    v.addEventListener('timeupdate', drawBar);
    v.addEventListener('loadedmetadata', drawBar);
    v.addEventListener('ended', () => {
      if (!M.live || v !== liveVideo()) return;
      M.live.playing = false;
      M.live.ended = true;
      api.media.control({ playId: M.live.playId, file: M.live.file, playing: false, time: v.duration, at: Date.now() });
      drawBar();
    });
  }

  function drawBar() {
    const live = M.live;
    $('mediaBar').hidden = !live || live.type !== 'video';
    if (!live || live.type !== 'video') return;
    const v = liveVideo();
    const t = v?.currentTime || 0;
    const d = v?.duration;
    $('mbName').textContent = live.label;
    $('mbTime').textContent = `${time(t)} / ${time(d)}${Number.isFinite(d) ? ` · ${time(Math.max(0, d - t))} left` : ''}`;
    if (document.activeElement !== $('mbSeek')) $('mbSeek').value = Number.isFinite(d) && d > 0 ? Math.round((t / d) * 1000) : 0;
    $('mbPlay').textContent = live.playing ? 'Pause' : live.ended ? 'Play again' : 'Play';
    $('mbLoop').classList.toggle('on', !!ctx.state.live.loop);
  }

  $('mbPlay').onclick = () => {
    if (!M.live) return;
    if (M.live.ended) return control({ playing: true, time: 0 });
    control({ playing: !M.live.playing });
  };
  $('mbRestart').onclick = () => control({ playing: true, time: 0 });
  $('mbSeek').addEventListener('change', (e) => {
    const d = liveVideo()?.duration;
    if (Number.isFinite(d)) control({ playing: M.live?.playing, time: (+e.target.value / 1000) * d });
  });
  $('mbSeek').addEventListener('keydown', (e) => e.stopPropagation());
  $('mbLoop').onclick = () => {
    const m = byId(M.live?.id);
    if (!m) return;
    m.loop = !m.loop;
    save();
    if (m.id === M.selectedId) renderDetail();
    ctx.goLive({ ...ctx.state.live, loop: m.loop }, { quiet: true });
  };

  // Called by the operator whenever anything goes live.
  function onLive(slide) {
    if (slide.kind !== 'media') {
      if (M.live) api.media.control(null);
      M.live = null;
    } else if (!M.live || M.live.playId !== slide.playId) {
      M.live = { id: slide.mediaId, playId: slide.playId, file: slide.file, type: slide.mediaType, label: slide.label, playing: slide.mediaType === 'video', ended: false };
    } else {
      M.live.label = slide.label;
    }
    watch();
    drawBar();
    renderLibrary();
  }

  function step(delta) {
    const list = visible();
    const i = list.findIndex((m) => m.id === M.live?.id);
    const next = list[i + delta];
    if (next) { select(next.id); present(next.id); }
  }

  function handleKey(k, e) {
    const list = visible();
    const i = list.findIndex((m) => m.id === M.selectedId);
    if (k === 'enter') { e.preventDefault(); present(M.selectedId); }
    else if (k === ' ') { e.preventDefault(); if (M.live?.type === 'video') $('mbPlay').click(); else present(M.selectedId); }
    else if (k === 'arrowright' || k === 'arrowdown') { e.preventDefault(); if (list[i + 1]) select(list[i + 1].id); }
    else if (k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); if (list[i - 1]) select(list[i - 1].id); }
    else if (k === 'r' && M.live?.type === 'video') $('mbRestart').click();
  }

  // From the phone remote, Stream Deck or OSC.
  function remote(cmd) {
    if (M.live?.type !== 'video') return;
    if (cmd === 'play') control({ playing: true, time: M.live.ended ? 0 : undefined });
    if (cmd === 'pause') control({ playing: false });
  }

  M.selectedId = M.items[0]?.id || null;
  renderLibrary();
  renderDetail();
  drawBar();

  return {
    onLive,
    step,
    handleKey,
    remote,
    list: () => M.items,
    presentMedia: (id) => { if (byId(id)) { select(id); present(id); } },
    peekNext: () => null,
  };
}
