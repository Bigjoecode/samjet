// The Slides tab: decks of pages built from sermon notes or imported, presented
// page by page, with a suggestion when the sermon reaches a page.
import { LAYOUTS, newId, pagesFromNotes, suggestPage } from '../shared/decks.js';
import { announcementsFromText, celebrationPages } from '../shared/announce.js';
import { findReferences } from '../shared/reference-parser.js';
import { getPassage } from '../shared/bible.js';
import { upcomingEvents } from '../shared/ical.js';
import { renderSlide } from './slide.js';

export async function initSlides(ctx) {
  const { api, $, esc, toast } = ctx;
  const stored = await api.decks.load();
  const D = {
    decks: stored.decks || [],
    deckId: null,
    pageIndex: -1,
    live: null, // { deckId, index }
    recent: [],
    suggestion: null,
    menuFor: null,
    deleteArmed: null,
    dragFrom: null,
  };
  const settings = () => ctx.state.settings;
  const deck = (id = D.deckId) => D.decks.find((d) => d.id === id);

  let saveTimer;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api.decks.save({ decks: D.decks }), 400);
  }

  const slideFor = (d, i) => ({
    kind: 'page',
    ...d.pages[i],
    deckId: d.id,
    pageId: d.pages[i].id,
    index: i,
    total: d.pages.length,
    reference: `${d.title} · page ${i + 1}`,
  });

  // ---------- scripture pages ----------

  // A line counts as a reference only when the whole line is one.
  function isReference(line) {
    const r = findReferences(line, { mode: 'search', counts: ctx.state.counts })[0];
    return r && r.match.trim().length >= line.replace(/[.;,]$/, '').trim().length - 1 ? r : null;
  }
  function fillScripture(page) {
    const ref = page.ref || isReference(page.title || '');
    if (!ref) return false;
    const p = getPassage(ctx.state.bible, ref);
    if (!p) return false;
    page.ref = ref;
    page.title = `${p.reference} ${p.translation}`;
    page.lines = [p.verses.map((v) => v.text).join(' ')];
    return true;
  }

  // ---------- deck list ----------

  function renderDecks() {
    const q = $('deckSearch').value.trim().toLowerCase();
    const list = D.decks.filter((d) => !q || d.title.toLowerCase().includes(q) || d.pages.some((p) => `${p.title} ${(p.lines || []).join(' ')}`.toLowerCase().includes(q)));
    const ol = $('decks');
    if (!list.length) {
      ol.innerHTML = `<li class="empty">${D.decks.length ? 'No decks match.' : 'No decks yet. Press + New deck to build one from your sermon notes, or import a PowerPoint or PDF.'}</li>`;
    } else {
      ol.innerHTML = list
        .map((d) => `<li data-id="${d.id}" class="${d.id === D.deckId ? 'selected' : ''} ${D.live?.deckId === d.id ? 'live' : ''}"><div class="thumb"></div><div class="deck-name">${esc(d.title)}</div><div class="deck-count">${d.pages.length} page${d.pages.length === 1 ? '' : 's'}</div></li>`)
        .join('');
      ol.querySelectorAll('li[data-id]').forEach((li) => {
        const d = deck(li.dataset.id);
        renderSlide(li.querySelector('.thumb'), d.pages[0] ? slideFor(d, 0) : { kind: 'blank' }, { ...settings(), theme: 'full' });
      });
    }
  }

  function selectDeck(id) {
    D.deckId = id;
    D.pageIndex = deck() ? 0 : -1;
    if ($('newDeckDialog').open) $('newDeckDialog').close();
    renderDecks();
    renderPages();
    renderEditor();
  }

  // ---------- pages ----------

  function renderPages() {
    const d = deck();
    $('noDeck').hidden = !!d;
    $('pages').hidden = !d;
    for (const id of ['deckTitle', 'presentDeck', 'loopDeck', 'exportPptx', 'exportPdf', 'addPage']) $(id).disabled = !d;
    $('deckTitle').value = d ? d.title : '';
    if (!d) { $('pages').innerHTML = ''; return; }
    $('pages').innerHTML = d.pages.map((p, i) => `<li data-i="${i}" draggable="true"><span class="num">${i + 1}</span><div class="thumb"></div></li>`).join('');
    $('pages').querySelectorAll('li').forEach((li, i) => renderSlide(li.querySelector('.thumb'), slideFor(d, i), { ...settings(), theme: 'full' }));
    markPages();
  }

  function markPages() {
    for (const li of $('pages').children) {
      const i = +li.dataset.i;
      li.classList.toggle('selected', i === D.pageIndex);
      li.classList.toggle('live', D.live?.deckId === D.deckId && D.live.index === i);
    }
  }

  function redrawPage(i) {
    const d = deck();
    const li = $('pages').querySelector(`li[data-i="${i}"]`);
    if (li) renderSlide(li.querySelector('.thumb'), slideFor(d, i), { ...settings(), theme: 'full' });
    if (i === 0) renderDecks();
    if (D.live?.deckId === d.id && D.live.index === i) ctx.goLive(slideFor(d, i), { quiet: true });
  }

  $('pages').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    D.pageIndex = +li.dataset.i;
    markPages();
    renderEditor();
  });
  $('pages').addEventListener('dblclick', (e) => {
    const li = e.target.closest('li[data-i]');
    if (li) present(+li.dataset.i);
  });

  // Drag a page to a new place.
  $('pages').addEventListener('dragstart', (e) => {
    const li = e.target.closest('li[data-i]');
    D.dragFrom = +li.dataset.i;
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });
  $('pages').addEventListener('dragover', (e) => {
    e.preventDefault();
    $('pages').querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before'));
    e.target.closest('li[data-i]')?.classList.add('drop-before');
  });
  $('pages').addEventListener('dragend', () => $('pages').querySelectorAll('.dragging, .drop-before').forEach((x) => x.classList.remove('dragging', 'drop-before')));
  $('pages').addEventListener('drop', (e) => {
    e.preventDefault();
    const d = deck();
    const target = e.target.closest('li[data-i]');
    if (D.dragFrom == null || !d) return;
    let to = target ? +target.dataset.i : d.pages.length;
    const [moved] = d.pages.splice(D.dragFrom, 1);
    if (to > D.dragFrom) to--;
    d.pages.splice(to, 0, moved);
    if (D.live?.deckId === d.id) D.live.index = d.pages.findIndex((p) => p.id === D.live.pageId);
    D.pageIndex = to;
    D.dragFrom = null;
    save();
    renderPages();
    renderEditor();
    renderDecks();
  });

  // ---------- page editor ----------

  $('pgLayout').innerHTML = Object.entries(LAYOUTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

  function renderEditor() {
    const d = deck();
    const page = d?.pages[D.pageIndex];
    $('pageForm').hidden = !page;
    $('deletePage').disabled = !page;
    $('pageHeading').textContent = page ? `Page ${D.pageIndex + 1} of ${d.pages.length}` : 'Page';
    renderSlide($('pagePreview'), page ? slideFor(d, D.pageIndex) : { kind: 'blank' }, settings());
    if (!page) return;
    $('pgLayout').value = page.layout;
    $('pgTitle').value = page.title || '';
    $('pgLines').value = (page.lines || []).join('\n');
    $('pgNotes').value = page.notes || '';
    showFields(page.layout);
  }
  function showFields(layout) {
    $('pgTitleLabel').firstChild.textContent = { scripture: 'Reference ', quote: 'Who said it ', image: 'Caption ', title: 'Title ' }[layout] || 'Heading ';
    $('pgLinesLabel').hidden = layout === 'image';
    $('pgImageRow').hidden = layout !== 'image';
  }

  function edit(fn) {
    const d = deck();
    const page = d?.pages[D.pageIndex];
    if (!page) return;
    fn(page);
    save();
    renderSlide($('pagePreview'), slideFor(d, D.pageIndex), settings());
    redrawPage(D.pageIndex);
  }
  $('pgLayout').onchange = (e) => edit((p) => {
    p.layout = e.target.value;
    showFields(p.layout);
    if (p.layout === 'scripture' && fillScripture(p)) { $('pgTitle').value = p.title; $('pgLines').value = p.lines.join('\n'); }
  });
  $('pgTitle').oninput = (e) => edit((p) => (p.title = e.target.value));
  // A scripture page looks the verse up when you finish typing the reference.
  $('pgTitle').onchange = (e) => edit((p) => {
    if (p.layout !== 'scripture') return;
    p.ref = null;
    if (fillScripture(p)) { $('pgTitle').value = p.title; $('pgLines').value = p.lines.join('\n'); }
    else toast('That is not a reference SAM Jet recognises, e.g. John 3:16');
  });
  $('pgLines').oninput = (e) => edit((p) => (p.lines = e.target.value.split('\n').map((l) => l.trim()).filter(Boolean)));
  $('pgNotes').oninput = (e) => edit((p) => (p.notes = e.target.value));
  $('pgImage').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const url = await shrinkImage(file);
    edit((p) => { p.image = url; });
  };
  $('pgImageClear').onclick = () => edit((p) => { p.image = ''; });
  $('deckTitle').oninput = (e) => {
    const d = deck();
    if (!d) return;
    d.title = e.target.value || 'Untitled deck';
    save();
    renderDecks();
  };
  $('addPage').onclick = () => {
    const d = deck();
    if (!d) return;
    const at = D.pageIndex + 1;
    d.pages.splice(at, 0, { id: newId(), layout: 'points', title: 'New page', lines: [], notes: '' });
    D.pageIndex = at;
    save();
    renderPages();
    renderEditor();
    renderDecks();
    $('pgTitle').select();
  };
  $('deletePage').onclick = () => {
    const d = deck();
    if (!d || D.pageIndex < 0) return;
    if ($('deletePage').textContent !== 'Click again to delete') {
      $('deletePage').textContent = 'Click again to delete';
      setTimeout(() => ($('deletePage').textContent = 'Delete page'), 3000);
      return;
    }
    $('deletePage').textContent = 'Delete page';
    d.pages.splice(D.pageIndex, 1);
    D.pageIndex = Math.min(D.pageIndex, d.pages.length - 1);
    save();
    renderPages();
    renderEditor();
    renderDecks();
  };

  // ---------- presenting ----------

  function present(i, d = deck()) {
    if (d?.pages[i]) ctx.goLive(slideFor(d, i));
  }
  function onLive(slide) {
    // Anything else going on screen ends the loop, so it never fights the operator.
    if (loop && !(slide.kind === 'page' && slide.deckId === loop.deckId && slide.pageId === loop.expect)) stopLoop('Loop stopped: something else went on screen');
    D.live = slide.kind === 'page' ? { deckId: slide.deckId, index: slide.index, pageId: slide.pageId } : null;
    if (D.live && D.suggestion?.index === D.live.index) { D.suggestion = null; renderSuggestion(); }
    markPages();
    for (const li of $('decks').children) li.classList?.toggle('live', D.live?.deckId === li.dataset.id);
  }
  function step(delta) {
    if (!D.live) return false;
    const d = deck(D.live.deckId);
    const i = D.live.index + delta;
    if (d?.pages[i]) present(i, d);
    else if (delta > 0) toast('End of the deck');
    return true;
  }
  function handleKey(k, e) {
    if (k === ' ' || k === 'pagedown' || k === 'arrowright' || k === 'arrowdown') {
      e.preventDefault();
      if (!step(1)) present(Math.max(0, D.pageIndex));
      return true;
    }
    if (k === 'pageup' || k === 'arrowleft' || k === 'arrowup') { e.preventDefault(); step(-1); return true; }
    if (k === 'enter') { present(Math.max(0, D.pageIndex)); return true; }
    return false;
  }
  $('presentDeck').onclick = () => present(0);

  // ---------- pre-service loop ----------

  let loop = null; // { deckId, index, timer, expect }
  function nextLoopPage() {
    const d = deck(loop.deckId);
    if (!d?.pages.length) return stopLoop();
    loop.index = (loop.index + 1) % d.pages.length;
    loop.expect = d.pages[loop.index].id;
    present(loop.index, d);
  }
  function startLoop(e) {
    e?.preventDefault();
    const d = deck();
    if (!d?.pages.length) return;
    stopLoop(null);
    const secs = Math.max(3, Math.min(300, +$('loopSecs').value || 10));
    loop = { deckId: d.id, index: -1, timer: setInterval(() => loop && nextLoopPage(), secs * 1000) };
    nextLoopPage();
    let countdown = '';
    if ($('loopCountdown').checked && $('loopAt').value) {
      const [h, m] = $('loopAt').value.split(':').map(Number);
      const at = new Date();
      at.setHours(h, m, 0, 0);
      const seconds = Math.round((at - Date.now()) / 1000);
      if (seconds > 0) {
        ctx.startCountdown(seconds, 'Service starts in', () => { stopLoop(null); toast('It’s service time. The loop has stopped.'); });
        countdown = ` Counting down to ${$('loopAt').value}.`;
      } else toast('That time has already passed today, so there is no countdown.');
    }
    $('loopPanel').hidden = true;
    $('loopDeck').textContent = '■ Stop loop';
    toast(`Looping ${d.title}, ${secs} seconds a page.${countdown}`);
  }
  function stopLoop(message = 'Loop stopped') {
    if (!loop) return;
    clearInterval(loop.timer);
    loop = null;
    ctx.stopCountdown();
    $('loopDeck').innerHTML = '&#10227; Loop';
    if (message) toast(message);
  }
  $('loopDeck').onclick = () => {
    if (loop) return stopLoop();
    // Suggest the next half hour as service time.
    const t = new Date(Date.now() + 15 * 60000);
    t.setMinutes(t.getMinutes() < 30 ? 30 : 60, 0, 0);
    if (!$('loopAt').value) $('loopAt').value = t.toTimeString().slice(0, 5);
    $('loopPanel').hidden = !$('loopPanel').hidden;
  };
  $('loopPanel').addEventListener('submit', startLoop);
  $('loopCancel').onclick = () => ($('loopPanel').hidden = true);
  for (const id of ['loopSecs', 'loopAt']) $(id).addEventListener('keydown', (e) => e.stopPropagation());

  // ---------- suggestions as the sermon goes ----------

  function onSpeech(text) {
    D.recent.push(text);
    if (D.recent.length > 3) D.recent.shift();
    const d = deck(D.live?.deckId || D.deckId);
    if (!d) return;
    const i = suggestPage(d.pages, D.recent.join(' '), D.live?.deckId === d.id ? D.live.index : -1);
    if (i < 0 || (D.suggestion?.deckId === d.id && D.suggestion.index === i)) return;
    D.suggestion = { deckId: d.id, index: i };
    renderSuggestion();
    toast(`The sermon has reached page ${i + 1} of ${d.title}`);
  }
  function renderSuggestion() {
    const box = $('pageSuggestion');
    const d = D.suggestion && deck(D.suggestion.deckId);
    if (!d || !d.pages[D.suggestion.index]) {
      box.innerHTML = '<p class="empty">While SAM Jet is listening, it suggests the page the sermon has reached in the deck on screen (or the one you have open).</p>';
      return;
    }
    const i = D.suggestion.index;
    box.innerHTML = `<div class="card"><div class="thumb"></div><div><div class="item-ref">Page ${i + 1}</div><div class="hint-inline">${esc(d.pages[i].title || d.title)}</div>
      <div class="item-actions"><button class="btn gold" id="presentSuggestion">&#9654; Present</button><button class="btn ghost" id="dismissSuggestion">Not now</button></div></div></div>`;
    renderSlide(box.querySelector('.thumb'), slideFor(d, i), { ...settings(), theme: 'full' });
    $('presentSuggestion').onclick = () => { present(i, d); D.suggestion = null; renderSuggestion(); };
    $('dismissSuggestion').onclick = () => { D.suggestion = null; renderSuggestion(); };
  }

  // ---------- new decks ----------

  function addDeck(title, pages) {
    const d = { id: newId('d'), title: title || 'Untitled deck', pages, updatedAt: Date.now() };
    D.decks.unshift(d);
    save();
    selectDeck(d.id);
    return d;
  }
  // New deck: a window with a tab for each way to start.
  function newDeckTab(name) {
    document.querySelectorAll('.nd-tabs [data-nd]').forEach((b) => b.classList.toggle('active', b.dataset.nd === name));
    document.querySelectorAll('.nd-pane').forEach((p) => (p.hidden = p.dataset.pane !== name));
    $('newDeckDialog').querySelector(`.nd-pane[data-pane="${name}"] textarea, .nd-pane[data-pane="${name}"] input[type=url]`)?.focus();
  }
  document.querySelectorAll('.nd-tabs [data-nd]').forEach((b) => (b.onclick = () => newDeckTab(b.dataset.nd)));
  $('newDeckDialog').addEventListener('keydown', (e) => e.stopPropagation());
  $('newDeckBtn').onclick = () => { $('newDeckDialog').showModal(); newDeckTab('notes'); };
  $('buildDeck').onclick = () => {
    const pages = pagesFromNotes($('deckNotes').value, { isReference });
    if (!pages.length) return toast('Type or paste your notes first');
    let missing = 0;
    for (const p of pages) if (p.layout === 'scripture' && !fillScripture(p)) missing++;
    addDeck(pages[0].title, pages);
    $('deckNotes').value = '';
    toast(`Built ${pages.length} pages${missing ? ` (${missing} reference${missing === 1 ? '' : 's'} not found)` : ''}`);
  };
  $('blankDeck').onclick = () => addDeck('Untitled deck', [{ id: newId(), layout: 'title', title: 'Untitled deck', lines: [], notes: '' }]);

  async function shrinkImage(file, max = 1920) {
    const url = typeof file === 'string' ? file : URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That picture could not be opened.'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (typeof file !== 'string') URL.revokeObjectURL(url);
    return c.toDataURL('image/jpeg', 0.85);
  }

  $('deckFiles').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const status = (m) => ($('deckStatus').textContent = m);
    try {
      const pictures = files.filter((f) => f.type.startsWith('image/'));
      for (const f of files.filter((x) => !x.type.startsWith('image/'))) {
        const title = f.name.replace(/\.[^.]+$/, '');
        if (/\.pptx$/i.test(f.name)) {
          status(`Reading ${f.name}…`);
          const pages = await api.decks.importPptx(await f.arrayBuffer());
          for (const p of pages) { p.id = newId(); if (p.image) p.image = await shrinkImage(p.image).catch(() => p.image); }
          addDeck(title, pages);
        } else if (/\.pdf$/i.test(f.name)) {
          const { pdfToImages } = await import('./pdf-text.js');
          const images = await pdfToImages(await f.arrayBuffer(), { onPage: (n, t) => status(`Reading ${f.name}: page ${n} of ${t}…`) });
          addDeck(title, images.map((image) => ({ id: newId(), layout: 'image', title: '', lines: [], image, notes: '' })));
        } else {
          toast(`${f.name} isn't a PowerPoint, PDF or picture`);
        }
      }
      if (pictures.length) {
        const pages = [];
        for (const f of pictures) { status(`Reading ${f.name}…`); pages.push({ id: newId(), layout: 'image', title: '', lines: [], image: await shrinkImage(f), notes: '' }); }
        addDeck(pictures.length === 1 ? pictures[0].name.replace(/\.[^.]+$/, '') : 'Pictures', pages);
      }
      status('');
      toast('Imported');
    } catch (err) {
      status(`Couldn't import: ${err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')}`);
    }
  };

  // ---------- announcements from text, and celebrations ----------

  for (const id of ['annText', 'celBirthdays', 'celAnniversaries']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
  $('annBuild').onclick = () => {
    const pages = announcementsFromText($('annText').value).map((p) => ({ id: newId(), notes: '', ...p }));
    if (!pages.length) return toast('Paste the announcements first');
    addDeck(`Announcements ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, pages);
    $('annText').value = '';
    toast(`Made ${pages.length} announcement slide${pages.length === 1 ? '' : 's'}. Check them, then use Loop before the service.`);
  };
  $('celBuild').onclick = () => {
    const pages = celebrationPages({ birthdays: $('celBirthdays').value, anniversaries: $('celAnniversaries').value }).map((p) => ({ id: newId(), notes: '', ...p }));
    if (!pages.length) return toast('Type the celebrants’ names first');
    addDeck(`Celebrations ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, pages);
    $('celBirthdays').value = $('celAnniversaries').value = '';
    toast(`Made ${pages.length} celebration slide${pages.length === 1 ? '' : 's'}`);
  };

  // ---------- announcements from the church calendar ----------

  function deckFromCalendar(ics) {
    const days = Math.max(1, Math.min(120, +$('calDays').value || 21));
    const events = upcomingEvents(ics, { from: new Date(), days });
    if (!events.length) return toast(`No events in the next ${days} days`);
    const when = (e) => {
      const date = e.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
      return e.allDay ? date : `${date}, ${e.start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    };
    const church = ctx.state.settings.churchName || '';
    const pages = [
      { id: newId(), layout: 'title', title: 'What’s happening', lines: [church || `The next ${days} days`], notes: '' },
      ...events.map((e) => ({
        id: newId(),
        layout: 'text',
        title: e.title,
        lines: [when(e), e.location, ...e.description.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3)].filter(Boolean),
        notes: e.description,
      })),
    ];
    addDeck(`Announcements ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, pages);
    toast(`Made ${events.length} announcement slide${events.length === 1 ? '' : 's'}. Edit them, then use Loop before the service.`);
  }
  $('calUrl').value = ctx.state.settings.calendarUrl || '';
  for (const id of ['calUrl', 'calDays']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
  $('calBuild').onclick = async () => {
    const url = $('calUrl').value.trim();
    if (!url) return toast('Paste the calendar’s iCal address first, or open an .ics file');
    $('deckStatus').textContent = 'Fetching the calendar…';
    try {
      const ics = await api.calendar.fetch(url);
      ctx.applySettings?.({ calendarUrl: url });
      $('deckStatus').textContent = '';
      deckFromCalendar(ics);
    } catch (err) {
      $('deckStatus').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
    }
  };
  $('calFile').onclick = async () => {
    const ics = await api.calendar.file();
    if (ics) deckFromCalendar(ics);
  };

  // ---------- deck menu ----------

  $('deckSearch').addEventListener('input', renderDecks);
  $('deckSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('decks').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) selectDeck(li.dataset.id);
  });
  $('decks').addEventListener('dblclick', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) { selectDeck(li.dataset.id); present(0); }
  });
  $('decks').addEventListener('contextmenu', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    e.preventDefault();
    selectDeck(li.dataset.id);
    D.menuFor = li.dataset.id;
    D.deleteArmed = null;
    const m = $('deckMenu');
    m.querySelector('[data-dm=delete]').textContent = 'Delete';
    m.hidden = false;
    m.style.left = `${Math.min(e.clientX, innerWidth - 200)}px`;
    m.style.top = `${Math.min(e.clientY, innerHeight - 240)}px`;
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#deckMenu')) $('deckMenu').hidden = true; });

  async function exportDeck(kind, d = deck()) {
    if (!d) return;
    try {
      const ok = kind === 'pptx' ? await api.decks.exportPptx(d) : await api.decks.exportPdf(d);
      if (ok) toast(`Exported ${d.title} to ${kind === 'pptx' ? 'PowerPoint' : 'PDF'}`);
    } catch (err) {
      toast(`Export failed: ${err.message}`);
    }
  }
  $('exportPptx').onclick = () => exportDeck('pptx');
  $('exportPdf').onclick = () => exportDeck('pdf');

  $('deckMenu').addEventListener('click', (e) => {
    const act = e.target.closest('[data-dm]')?.dataset.dm;
    const d = deck(D.menuFor);
    if (!act || !d) return;
    if (act === 'delete') {
      if (D.deleteArmed !== d.id) { D.deleteArmed = d.id; e.target.textContent = 'Click again to delete'; return; }
      D.decks = D.decks.filter((x) => x !== d);
      if (D.deckId === d.id) selectDeck(null);
      save();
      renderDecks();
      toast(`Deleted ${d.title}`);
    } else if (act === 'present') present(0, d);
    else if (act === 'rename') { $('deckTitle').focus(); $('deckTitle').select(); }
    else if (act === 'duplicate') {
      const copy = JSON.parse(JSON.stringify(d));
      copy.pages.forEach((p) => (p.id = newId()));
      addDeck(`${d.title} (copy)`, copy.pages);
    } else exportDeck(act, d);
    $('deckMenu').hidden = true;
  });
  $('deckTitle').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); });

  // ---------- start ----------

  renderDecks();
  renderPages();
  renderEditor();
  renderSuggestion();

  /** A deck from sermon notes written in the Content Studio. */
  function buildFromNotes(title, notes) {
    const pages = pagesFromNotes(notes, { isReference });
    if (!pages.length) return toast('Nothing to build slides from');
    for (const p of pages) if (p.layout === 'scripture') fillScripture(p);
    addDeck(title || pages[0].title, pages);
    toast(`Built ${pages.length} slides from the sermon note`);
  }

  return { peekNext: () => { const d = D.live && deck(D.live.deckId); const p = d?.pages[D.live.index + 1]; return p ? { label: `${d.title} · page ${D.live.index + 2}`, text: [p.title, ...(p.lines || [])].filter(Boolean).join('\n') } : null; }, list: () => D.decks, presentDeck: (id) => { if (deck(id)) { selectDeck(id); present(0); } }, onLive, onSpeech, handleKey, step, buildFromNotes, refresh: () => { renderDecks(); renderPages(); renderEditor(); } };
}
