// The Songs tab: library, slides, setlist, importing, and following the singers.
import { parseLyrics, songSlides, slideForKey, songToText, searchSongs, newSongId, songKey, transposeChord } from '../shared/songs.js';
import { buildSongIndex, recogniseSong, followSlide } from '../shared/song-follow.js';
import { renderSlide } from './slide.js';

export async function initSongs(ctx) {
  const { api, $, esc, toast } = ctx;
  const stored = await api.songs.load();
  const S = {
    songs: stored.songs || [],
    setlist: stored.setlist || [],
    usage: stored.usage || [],
    list: 'all',
    byLyrics: false,
    selectedId: null,
    slides: [],
    live: null, // { songId, index, slides } while a song is on screen
    heard: [],
    recent: [],
    index: null,
    grid: false,
    menuFor: null,
    deleteArmed: null,
  };

  const byId = (id) => S.songs.find((s) => s.id === id);
  const settings = () => ctx.state.settings;

  // ---------- saving ----------

  let saveTimer;
  function save() {
    S.index = null; // the words changed, so rebuild the listening index
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api.songs.save({ songs: S.songs, setlist: S.setlist, usage: S.usage }), 300);
  }

  // ---------- slides ----------

  function slidesFor(song) {
    const slides = songSlides(song, { maxLines: +settings().lyricLines || 4 });
    const licence = (settings().ccliLicence || '').trim();
    if (slides[0] && licence) {
      slides[0].notice = [song.title, song.author, song.copyright, song.ccli && `CCLI Song # ${song.ccli}`, `CCLI Licence # ${licence}`].filter(Boolean).join(' · ');
    }
    return slides;
  }

  // ---------- library ----------

  function visibleSongs() {
    const q = $('songSearch').value;
    let list;
    if (S.list === 'setlist') list = S.setlist.map(byId).filter(Boolean);
    else if (S.list === 'drafts') list = S.songs.filter((s) => s.draft);
    else list = S.songs.filter((s) => !s.draft).sort((a, b) => a.title.localeCompare(b.title));
    return q.trim() ? searchSongs(list, q, { lyrics: S.byLyrics }) : list;
  }

  function renderLibrary() {
    const drafts = S.songs.filter((s) => s.draft).length;
    $('songList').options[2].textContent = drafts ? `Drafts (${drafts})` : 'Drafts';
    const empty = !S.songs.length;
    $('songImport').hidden = !(empty || S.showImport);
    $('songs').hidden = !$('songImport').hidden;
    if (!$('songs').hidden) {
      const list = visibleSongs();
      const head = S.list === 'drafts' && list.length ? `<li class="empty"><button class="btn gold small" id="saveAllDrafts">Save all ${list.length} drafts to the library</button></li>` : '';
      $('songs').innerHTML = head + (list.length
        ? list
            .map((s) => `<li data-id="${s.id}" class="${s.id === S.selectedId ? 'selected' : ''}">
              <div class="item-row"><span class="item-ref">${esc(s.title)}</span>${s.draft ? '<span class="badge draft">Draft</span>' : ''}${S.setlist.includes(s.id) ? '<span class="badge">Setlist</span>' : ''}</div>
              <div class="song-author">${esc([s.number && `Hymn ${s.number}`, s.author, s.ccli && `CCLI ${s.ccli}`].filter(Boolean).join(' · ') || `${s.sections.length} parts`)}</div>
            </li>`)
            .join('')
        : `<li class="empty">${S.list === 'setlist' ? 'The setlist is empty. Right-click a song and choose Add to setlist.' : S.list === 'drafts' ? 'No drafts. Imported songs wait here until you save them.' : 'No songs match.'}</li>`);
    }
    $('addSongBtn').textContent = S.showImport && !empty ? 'Back to songs' : '+ Add songs';
  }

  function select(id) {
    S.selectedId = id;
    const song = byId(id);
    S.slides = song ? slidesFor(song) : [];
    renderLibrary();
    renderSlides();
  }

  function renderSlides() {
    const song = byId(S.selectedId);
    $('noSong').hidden = !!song;
    $('songActions').hidden = !song;
    $('draftBar').hidden = !song?.draft;
    $('songTitle').textContent = song ? song.title : 'No song selected';
    $('songMeta').textContent = song ? [song.author, song.ccli && `CCLI ${song.ccli}`, song.source && `from ${song.source}`].filter(Boolean).join(' · ') : '';
    $('setlistAdd').textContent = song && S.setlist.includes(song.id) ? 'In setlist ✓' : '+ Setlist';
    const key = song && songKey(song, +song.transpose || 0);
    $('songKey').hidden = !key;
    if (key) $('keyName').textContent = song.transpose ? `${key} (${songKey(song)} ${song.transpose > 0 ? '+' : ''}${song.transpose})` : key;
    const ol = $('songSlides');
    ol.classList.toggle('grid', S.grid);
    if (!song) { ol.innerHTML = ''; return; }
    ol.innerHTML = S.slides
      .map((sl) => `<li data-i="${sl.index}"><div class="sl-label">${esc(sl.label)}${sl.part ? ` · ${sl.part}` : ''}</div>${S.grid ? '<div class="thumb"></div>' : `<div class="sl-lines">${sl.lines.map(esc).join('<br>')}</div>`}</li>`)
      .join('');
    if (S.grid) ol.querySelectorAll('.thumb').forEach((t, i) => renderSlide(t, S.slides[i], settings()));
    markLive();
  }

  function markLive() {
    const onThis = S.live && S.live.songId === S.selectedId;
    for (const li of $('songSlides').children) li.classList.toggle('live', onThis && +li.dataset.i === S.live.index);
    $('songSlides').querySelector('.live')?.scrollIntoView({ block: 'nearest' });
    const next = S.live ? S.live.slides[S.live.index + 1] : S.slides[0];
    renderSlide($('songPreview'), next || { kind: 'blank' }, settings());
    $('songPreviewHint').textContent = S.live ? (next ? `Next: ${next.label}` : 'End of the song') : S.slides.length ? 'The first slide of this song' : 'What comes next in the song.';
    renderSetlist();
  }

  // ---------- presenting ----------

  function present(index, song = byId(S.selectedId)) {
    if (!song) return;
    const slides = song.id === S.selectedId ? S.slides : slidesFor(song);
    if (slides[index]) ctx.goLive(slides[index]);
  }

  // Called by the operator whenever anything goes live.
  function onLive(slide) {
    if (slide.kind !== 'lyrics') {
      S.live = null;
      markLive();
      return;
    }
    const song = byId(slide.songId);
    if (!S.live || S.live.songId !== slide.songId) {
      S.live = { songId: slide.songId, index: slide.index, slides: song.id === S.selectedId ? S.slides : slidesFor(song) };
      logUsage(song);
    }
    S.live.index = slide.index;
    markLive();
  }

  function step(delta) {
    if (!S.live) return false;
    const next = S.live.slides[S.live.index + delta];
    if (next) {
      ctx.goLive(next);
    } else if (delta > 0) {
      // End of the song: get the next setlist song ready.
      const i = S.setlist.indexOf(S.live.songId);
      const upNext = byId(S.setlist[i + 1]);
      if (i >= 0 && upNext) {
        select(upNext.id);
        toast(`End of the song. Next in the setlist: ${upNext.title}. Press Space to start it.`);
        S.live = null;
        markLive();
      } else toast('End of the song');
    }
    return true;
  }

  function jump(key) {
    const slides = S.live ? S.live.slides : S.slides;
    const i = slideForKey(slides, key, S.live ? S.live.index : -1);
    if (i < 0) return toast(key === 'p' ? 'This song has no chorus' : key === 'o' ? 'This song has no bridge' : `This song has no verse ${key}`);
    ctx.goLive(slides[i]);
  }

  /** Keys on the Songs tab. Returns true when the key was used. */
  function handleKey(k, e) {
    if (k === ' ' || k === 'pagedown' || k === 'arrowright' || k === 'arrowdown') {
      e.preventDefault();
      if (!step(1)) present(0);
      return true;
    }
    if (k === 'pageup' || k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); step(-1); return true; }
    if (/^[1-9]$/.test(k) || k === 'p' || k === 'o') { jump(k); return true; }
    if (k === 'enter') { present(0); return true; }
    if (k === '/') { e.preventDefault(); $('songSearch').focus(); $('songSearch').select(); return true; }
    return false;
  }

  // ---------- hearing songs ----------

  function onSpeech(text) {
    S.recent.push(text);
    if (S.recent.length > 3) S.recent.shift();
    const heard = S.recent.join(' ');
    if (S.live && $('followToggle').checked) {
      // Follow on the newest line only, so the slide just sung doesn't hold it back.
      // A very short line is read together with the one before it.
      const latest = text.split(/\s+/).length < 6 && S.recent.length > 1 ? S.recent.slice(-2).join(' ') : text;
      const i = followSlide(S.live.slides, latest, S.live.index);
      if (i >= 0) ctx.goLive(S.live.slides[i]);
    }
    if (!S.songs.length) return;
    if (!S.index) S.index = buildSongIndex(S.songs);
    // The next song in the setlist is listened for first.
    const nextInSet = S.setlist[S.live ? S.setlist.indexOf(S.live.songId) + 1 : 0];
    const found = recogniseSong(S.index, heard, { min: 50 })
      .map((r) => ({ ...r, confidence: Math.min(99, r.confidence + (r.songId === nextInSet ? 12 : 0)) }))
      .sort((a, b) => b.confidence - a.confidence)[0];
    if (!found || found.confidence < 65 || found.songId === S.live?.songId) return;
    const now = Date.now();
    if (S.heard.some((h) => h.songId === found.songId && now - h.at < 120000)) return;
    S.heard.unshift({ songId: found.songId, confidence: found.confidence, at: now, words: heard });
    S.heard = S.heard.slice(0, 20);
    renderHeard();
    toast(`Song found: ${byId(found.songId).title}`);
  }

  function renderHeard() {
    const ol = $('heard');
    const items = S.heard.filter((h) => byId(h.songId));
    if (!items.length) {
      ol.innerHTML = '<li class="empty">SAM Jet recognises the song being sung and suggests it here. Present it with one click, then it follows the singers line by line.</li>';
      return;
    }
    ol.innerHTML = items
      .map((h, i) => {
        const s = byId(h.songId);
        const cls = h.confidence >= 80 ? 'high' : 'mid';
        return `<li class="heard-item" data-i="${i}"><div class="item-row"><b class="item-ref">${esc(s.title)}</b><span class="badge ${cls}">${h.confidence}%</span></div>
          <div class="item-actions"><button class="btn gold" data-h="present">&#9654; Present</button><button class="btn ghost" data-h="dismiss">Not now</button></div></li>`;
      })
      .join('');
  }
  $('heard').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const h = S.heard.filter((x) => byId(x.songId))[+li.dataset.i];
    const act = e.target.closest('[data-h]')?.dataset.h;
    if (act === 'dismiss') { S.heard = S.heard.filter((x) => x !== h); renderHeard(); return; }
    select(h.songId);
    if (act === 'present') {
      // Start on the slide that was being sung, or the first one.
      const i = followSlide(S.slides, h.words, -1);
      present(i >= 0 ? i : 0);
      S.heard = S.heard.filter((x) => x !== h);
      renderHeard();
    }
  });

  // ---------- setlist ----------

  // The key the band plays a song in: from its chords (with any transposing), or the key its file gave.
  function keyOf(s) {
    const steps = +s.transpose || 0;
    const fromChords = songKey(s, steps);
    if (fromChords) return fromChords;
    if (!s.key || !/^[A-G](#|b)?m?$/.test(s.key)) return s.key || '';
    const minor = s.key.endsWith('m');
    return transposeChord(s.key.replace(/m$/, ''), steps, /b/.test(s.key.slice(1, 2))) + (minor ? 'm' : '');
  }
  async function copySetlist() {
    if (!S.setlist.length) return toast('The setlist is empty');
    const day = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    const lines = S.setlist.map((id, i) => {
      const s = byId(id);
      if (!s) return null;
      const k = keyOf(s);
      return `${i + 1}. ${s.title}${k ? ` (key ${k})` : ''}${s.author ? ` – ${s.author}` : ''}`;
    }).filter(Boolean);
    await api.copyText(`Songs for ${day}\n${lines.join('\n')}`);
    toast('Copied the setlist with keys. Paste it into the band’s WhatsApp group.');
  }

  function renderSetlist() {
    const ol = $('setlist');
    if (!S.setlist.length) {
      ol.innerHTML = '<li class="empty">Build Sunday’s songs here. SAM Jet listens for the next one first. Right-click a song and choose Add to setlist.</li>';
      return;
    }
    ol.innerHTML = S.setlist
      .map((id, i) => {
        const s = byId(id);
        if (!s) return '';
        const k = keyOf(s);
        return `<li data-i="${i}" class="${S.live?.songId === id ? 'current' : ''}"><span class="sl-num">${i + 1}</span><span class="sl-title">${esc(s.title)}${k ? ` <span class="sl-key">${esc(k)}</span>` : ''}</span>
          <button class="icon-btn" data-sl="play" title="Present">&#9654;</button><button class="icon-btn" data-sl="up" title="Move up">&uarr;</button><button class="icon-btn" data-sl="down" title="Move down">&darr;</button><button class="icon-btn" data-sl="remove" title="Remove">&times;</button></li>`;
      })
      .join('');
  }
  function addToSetlist(id) {
    if (S.setlist.includes(id)) return toast('Already in the setlist');
    S.setlist.push(id);
    save();
    renderSetlist();
    renderLibrary();
    renderSlides();
    toast(`Added ${byId(id).title} to the setlist`);
  }
  $('setlist').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const i = +li.dataset.i;
    const act = e.target.closest('[data-sl]')?.dataset.sl;
    if (act === 'remove') S.setlist.splice(i, 1);
    else if (act === 'up' && i > 0) [S.setlist[i - 1], S.setlist[i]] = [S.setlist[i], S.setlist[i - 1]];
    else if (act === 'down' && i < S.setlist.length - 1) [S.setlist[i + 1], S.setlist[i]] = [S.setlist[i], S.setlist[i + 1]];
    else if (act === 'play') { select(S.setlist[i]); present(0); return; }
    else { select(S.setlist[i]); ctx.showTab('songs'); return; }
    save();
    renderSetlist();
    renderLibrary();
  });

  // ---------- library events ----------

  $('songList').onchange = (e) => { S.list = e.target.value; S.showImport = false; renderLibrary(); };
  $('songSearch').addEventListener('input', renderLibrary);
  $('songSearch').addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      const first = visibleSongs()[0];
      if (!first) return;
      if (S.selectedId === first.id) present(0);
      else select(first.id);
    } else if (e.key === 'Escape') $('songSearch').blur();
  });
  const setSearchMode = (lyrics) => {
    S.byLyrics = lyrics;
    $('songByTitle').classList.toggle('active', !lyrics);
    $('songByLyrics').classList.toggle('active', lyrics);
    $('songSearch').placeholder = lyrics ? 'Type any line you remember' : 'Title, author, CCLI or hymn number';
    renderLibrary();
  };
  $('songByTitle').onclick = () => setSearchMode(false);
  $('songByLyrics').onclick = () => setSearchMode(true);

  $('songs').addEventListener('click', (e) => {
    if (e.target.id === 'saveAllDrafts') {
      S.songs.forEach((s) => (s.draft = false));
      save();
      renderLibrary();
      renderSlides();
      return toast('All drafts saved to the library');
    }
    const li = e.target.closest('li[data-id]');
    if (li) select(li.dataset.id);
  });
  $('songs').addEventListener('dblclick', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) { select(li.dataset.id); present(0); }
  });
  $('songs').addEventListener('contextmenu', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    e.preventDefault();
    select(li.dataset.id);
    openMenu(li.dataset.id, e.clientX, e.clientY);
  });

  function openMenu(id, x, y) {
    S.menuFor = id;
    S.deleteArmed = null;
    const m = $('ctxMenu');
    m.querySelector('[data-ctx=delete]').textContent = 'Delete';
    m.querySelector('[data-ctx=setlist]').textContent = S.setlist.includes(id) ? 'Remove from setlist' : 'Add to setlist';
    m.hidden = false;
    m.style.left = `${Math.min(x, innerWidth - 180)}px`;
    m.style.top = `${Math.min(y, innerHeight - 170)}px`;
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('#ctxMenu')) $('ctxMenu').hidden = true; });
  $('ctxMenu').addEventListener('click', (e) => {
    const act = e.target.closest('[data-ctx]')?.dataset.ctx;
    const id = S.menuFor;
    if (!act || !id) return;
    if (act === 'delete') {
      // Two clicks to delete, so a slip of the mouse can't lose a song.
      if (S.deleteArmed !== id) { S.deleteArmed = id; e.target.textContent = 'Click again to delete'; return; }
      deleteSong(id);
    } else if (act === 'present') { select(id); present(0); }
    else if (act === 'edit') openEditor(byId(id));
    else if (act === 'setlist') {
      if (S.setlist.includes(id)) { S.setlist = S.setlist.filter((x) => x !== id); save(); renderSetlist(); renderLibrary(); renderSlides(); }
      else addToSetlist(id);
    }
    $('ctxMenu').hidden = true;
  });

  function deleteSong(id) {
    const song = byId(id);
    S.songs = S.songs.filter((s) => s.id !== id);
    S.setlist = S.setlist.filter((x) => x !== id);
    if (S.selectedId === id) select(null);
    save();
    renderLibrary();
    renderSetlist();
    toast(`Deleted ${song?.title || 'song'}`);
  }

  $('songSlides').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) present(+li.dataset.i);
  });
  $('slidesList').onclick = () => { S.grid = false; $('slidesList').classList.add('active'); $('slidesGrid').classList.remove('active'); renderSlides(); };
  $('slidesGrid').onclick = () => { S.grid = true; $('slidesGrid').classList.add('active'); $('slidesList').classList.remove('active'); renderSlides(); };
  $('editSong').onclick = () => openEditor(byId(S.selectedId));
  $('setlistAdd').onclick = () => S.selectedId && !S.setlist.includes(S.selectedId) && addToSetlist(S.selectedId);
  $('saveDraft').onclick = () => {
    const song = byId(S.selectedId);
    if (!song) return;
    song.draft = false;
    save();
    renderLibrary();
    renderSlides();
    toast(`${song.title} saved to the library`);
  };
  $('addSongBtn').onclick = () => { S.showImport = !S.showImport; renderLibrary(); };

  // Transposing changes the chords musicians see, not the words.
  function transpose(delta) {
    const song = byId(S.selectedId);
    if (!song) return;
    let t = ((+song.transpose || 0) + delta) % 12;
    if (t > 6) t -= 12;
    if (t < -5) t += 12;
    song.transpose = t || undefined;
    save();
    select(song.id);
    if (S.live?.songId === song.id) {
      S.live.slides = S.slides;
      ctx.goLive(S.slides[S.live.index] || S.slides[0], { quiet: true });
    }
  }
  $('keyDown').onclick = () => transpose(-1);
  $('keyUp').onclick = () => transpose(1);

  // ---------- editor ----------

  let editing = null;
  function openEditor(song) {
    editing = song || null;
    $('songDialogTitle').textContent = song ? 'Edit song' : 'New song';
    $('sdTitle').value = song?.title || '';
    $('sdAuthor').value = song?.author || '';
    $('sdCcli').value = song?.ccli || '';
    $('sdNumber').value = song?.number || '';
    $('sdCopyright').value = song?.copyright || '';
    $('sdLyrics').value = song ? songToText(song) : '';
    $('sdSecondLang').value = song?.second?.lang || '';
    $('sdSecond').value = song?.second?.text || '';
    $('sdShowSecond').checked = song?.showSecond !== false;
    $('sdDelete').hidden = !song;
    $('sdDelete').textContent = 'Delete song';
    summarise();
    $('songDialog').showModal();
    (song ? $('sdLyrics') : $('sdTitle')).focus();
  }
  function summarise() {
    const { sections, order } = parseLyrics($('sdLyrics').value);
    const n = songSlides({ id: 'x', title: '', sections, order }, { maxLines: +settings().lyricLines || 4 }).length;
    $('sdSummary').textContent = sections.length ? `${sections.length} parts (${sections.map((s) => s.label).join(', ')}), ${n} slides.` : 'Type or paste the lyrics.';
  }
  $('sdLyrics').addEventListener('input', summarise);
  $('sdDelete').onclick = () => {
    if ($('sdDelete').textContent !== 'Click again to delete') { $('sdDelete').textContent = 'Click again to delete'; return; }
    deleteSong(editing.id);
    $('songDialog').close('cancel');
  };
  $('songDialog').addEventListener('close', () => {
    if ($('songDialog').returnValue !== 'save') return;
    const { sections, order } = parseLyrics($('sdLyrics').value);
    const title = $('sdTitle').value.trim();
    if (!title || !sections.length) return toast('A song needs a title and some lyrics');
    const secondText = $('sdSecond').value.trim();
    const fields = { title, number: $('sdNumber').value.trim().replace(/^0+(?=\d)/, ''), author: $('sdAuthor').value.trim(), ccli: $('sdCcli').value.trim(), copyright: $('sdCopyright').value.trim(), sections, order, draft: false,
      second: secondText ? { lang: $('sdSecondLang').value.trim() || 'Second language', text: secondText } : null, showSecond: $('sdShowSecond').checked };
    if (editing) Object.assign(editing, fields);
    else S.songs.push((editing = { id: newSongId(), source: 'Typed', ...fields }));
    save();
    S.showImport = false;
    select(editing.id);
    if (S.live?.songId === editing.id) S.live.slides = S.slides;
    toast(`Saved ${title}`);
  });
  // Enter in the title field shouldn't close the editor.
  $('sdTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('sdLyrics').focus(); } });

  // ---------- importing ----------

  const status = (msg) => ($('importStatus').textContent = msg);
  const key = (s) => `${s.title.toLowerCase()}|${(s.sections[0]?.lines[0] || '').toLowerCase()}`;

  // Imported songs arrive as drafts, to be checked before they are saved.
  function addImported(raws, failures = []) {
    const have = new Set(S.songs.map(key));
    let added = 0;
    let dupes = 0;
    let firstId = null;
    for (const raw of raws) {
      const { sections, order } = parseLyrics(raw.text || '');
      if (!sections.length) { failures.push({ name: raw.title, error: 'no lyrics found' }); continue; }
      const song = { id: newSongId(), title: (raw.title || 'Untitled').slice(0, 120), author: raw.author || '', ccli: raw.ccli || '', copyright: raw.copyright || '', key: raw.key || '', sections, order, draft: true, source: raw.source || 'Import' };
      if (have.has(key(song))) { dupes++; continue; }
      have.add(key(song));
      S.songs.push(song);
      firstId ??= song.id;
      added++;
    }
    save();
    const parts = [`Imported ${added} song${added === 1 ? '' : 's'} as drafts.`];
    if (dupes) parts.push(`${dupes} already in the library were skipped.`);
    if (failures.length) parts.push(`${failures.length} couldn't be read: ${failures.slice(0, 3).map((f) => `${f.name} (${f.error})`).join('; ')}${failures.length > 3 ? '…' : ''}`);
    status(parts.join(' '));
    toast(parts[0]);
    if (added) {
      S.list = 'drafts';
      $('songList').value = 'drafts';
      S.showImport = false;
      select(firstId);
    }
    renderLibrary();
  }

  async function importFiles(files) {
    if (!files.length) return;
    status(`Reading ${files.length} file${files.length === 1 ? '' : 's'}…`);
    const raws = [];
    const failures = [];
    const others = [];
    for (const f of files) {
      if (/\.pdf$/i.test(f.name)) {
        try {
          const { pdfToText } = await import('./pdf-text.js');
          raws.push({ title: f.name.replace(/\.pdf$/i, ''), text: await pdfToText(await f.arrayBuffer()), source: 'PDF' });
        } catch (err) { failures.push({ name: f.name, error: err.message }); }
      } else others.push({ name: f.name, data: await f.arrayBuffer() });
    }
    for (const r of others.length ? await api.songs.importFiles(others) : []) (r.song ? raws.push(r.song) : failures.push(r));
    addImported(raws, failures);
  }

  async function importEasyWorship(pick) {
    try {
      let dir;
      if (pick) dir = await api.songs.pickEasyWorship();
      else {
        status('Looking for EasyWorship on this computer…');
        const dirs = await api.songs.findEasyWorship();
        dir = dirs[0];
        if (!dir) {
          status("EasyWorship's songs weren't found in the usual place. Choose the folder that holds Songs.db and SongWords.db (in EasyWorship 6 or 7: Databases > Data).");
          dir = await api.songs.pickEasyWorship();
        }
      }
      if (!dir) return status('');
      status('Reading EasyWorship songs…');
      addImported(await api.songs.importEasyWorship(dir));
    } catch (err) {
      status(`EasyWorship songs couldn't be read: ${err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')}`);
    }
  }

  document.querySelectorAll('.import-card').forEach((card) =>
    card.addEventListener('click', async () => {
      const kind = card.dataset.import;
      if (kind === 'paste') return openEditor(null);
      if (kind === 'easyworship') return importEasyWorship(false);
      if (kind === 'easyworship-pick') return importEasyWorship(true);
      if (kind === 'folder') {
        status('Choose a folder…');
        const results = await api.songs.pickFolder();
        if (!results) return status('');
        const raws = [];
        const failures = [];
        for (const r of results) {
          if (r.pdf) {
            try {
              const { pdfToText } = await import('./pdf-text.js');
              raws.push({ title: r.name.replace(/\.pdf$/i, ''), text: await pdfToText(r.pdf.buffer.slice(r.pdf.byteOffset, r.pdf.byteOffset + r.pdf.byteLength)), source: 'PDF' });
            } catch (err) { failures.push({ name: r.name, error: err.message }); }
          } else if (r.song) raws.push(r.song);
          else failures.push(r);
        }
        if (!results.length) return status('No song files in that folder.');
        return addImported(raws, failures);
      }
      $('songFiles').accept = card.dataset.accept;
      $('songFiles').click();
    })
  );
  $('songFiles').onchange = (e) => { importFiles([...e.target.files]); e.target.value = ''; };

  const lib = document.querySelector('.s-library');
  lib.addEventListener('dragover', (e) => { e.preventDefault(); lib.classList.add('dropping'); });
  lib.addEventListener('dragleave', () => lib.classList.remove('dropping'));
  lib.addEventListener('drop', (e) => {
    e.preventDefault();
    lib.classList.remove('dropping');
    importFiles([...e.dataTransfer.files]);
  });

  // ---------- CCLI usage log ----------

  function logUsage(song) {
    if (!song || song.draft) return;
    const now = Date.now();
    if (S.usage.some((u) => u.songId === song.id && now - u.at < 6 * 3600 * 1000)) return;
    S.usage.push({ songId: song.id, title: song.title, author: song.author || '', ccli: song.ccli || '', at: now });
    save();
  }
  async function exportUsage() {
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = S.usage.map((u) => {
      const d = new Date(u.at);
      return [d.toLocaleDateString('en-CA'), d.toTimeString().slice(0, 5), u.title, u.author, u.ccli].map(q).join(',');
    });
    const csv = ['Date,Time,Title,Author,CCLI Song Number', ...rows].join('\r\n');
    if (await api.songs.exportUsage(csv)) toast(`Saved the usage log (${S.usage.length} songs used)`);
  }

  // ---------- start ----------

  renderLibrary();
  renderSlides();
  renderHeard();
  renderSetlist();

  return {
    refresh: () => renderSlides(),
    onLive,
    onSpeech,
    handleKey,
    step,
    exportUsage,
    clearSetlist: () => { S.setlist = []; save(); renderSetlist(); renderLibrary(); renderSlides(); },
    refresh: () => { S.slides = byId(S.selectedId) ? slidesFor(byId(S.selectedId)) : []; if (S.live) S.live.slides = slidesFor(byId(S.live.songId)); renderSlides(); },
    get liveSong() { return S.live; },
    list: () => S.songs,
    peekNext: () => { const n = S.live?.slides[S.live.index + 1]; return n ? { label: `${n.title} · ${n.label}`, text: n.lines.join('\n'), lines: n.lines, chords: n.chords } : null; },
    presentSong: (id) => { if (byId(id)) { select(id); present(0); } },
    copySetlist,
    // "Hymn number 123": select that song so it is ready to show.
    readyNumber(n) {
      const s = S.songs.find((x) => !x.draft && String(x.number || '') === String(n));
      if (!s) return null;
      ctx.showTab('songs');
      select(s.id);
      return s;
    },
  };
}
