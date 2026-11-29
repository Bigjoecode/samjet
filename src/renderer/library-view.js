// Sermon library: every sermon SAM Jet has heard. Who preached, the scriptures,
// the transcript and the recording, and a search across the words of all of them.
import { buildLibrary, searchSermons } from '../shared/sermon-library.js';

export function initLibrary(ctx) {
  const { api, $, esc, toast } = ctx;
  let lib = [];
  let current = null; // the sermon open on the right
  let hits = [];

  const transcripts = () => ctx.studio()?.transcripts() || [];
  const fmtDay = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const titleOf = (e) => e.title || `Sermon, ${fmtDay(e.startedAt)}`;

  async function open() {
    const { recordings, logs } = await api.library.load();
    lib = buildLibrary({ transcripts: transcripts(), logs, recordings, contents: ctx.studio()?.contents() || [] });
    $('libraryDialog').showModal();
    $('libSearch').value = '';
    hits = [];
    renderList();
    show(current && lib.some((e) => e.id === current.id) ? current.id : lib[0]?.id);
  }

  function renderList() {
    const q = $('libSearch').value.trim();
    if (q) {
      hits = searchSermons(transcripts(), q);
      const byId = new Map(lib.map((e) => [e.id, e]));
      $('libList').innerHTML = hits.length
        ? hits.map((h, i) => `<li data-h="${i}" class="lib-hit"><b>${esc(titleOf(byId.get(h.id) || { startedAt: h.at }))}</b><small>${fmtDay(h.at)}, ${fmtTime(h.at)}</small><p>${mark(esc(h.snippet), q)}</p></li>`).join('')
        : `<li class="empty">No sermon has “${esc(q)}”.</li>`;
      $('libCount').textContent = `${hits.length} place${hits.length === 1 ? '' : 's'} found`;
      return;
    }
    $('libCount').textContent = `${lib.length} sermon${lib.length === 1 ? '' : 's'}`;
    $('libList').innerHTML = lib.length
      ? lib.map((e) => `<li data-id="${esc(e.id)}" class="${current?.id === e.id ? 'selected' : ''}"><b>${esc(titleOf(e))}</b><small>${fmtDay(e.startedAt)}${e.preacher ? ` · ${esc(e.preacher.name)}` : ''}${e.minutes ? ` · ${e.minutes} min` : ''}</small><small>${e.scriptures.slice(0, 3).map(esc).join(', ')}${e.scriptures.length > 3 ? '…' : ''}${e.recordings.length ? ' · 🎧 recording' : ''}</small></li>`).join('')
      : '<li class="empty">Sermons appear here once SAM Jet has listened to one. Turn on recording in Settings to keep the audio too.</li>';
  }
  // Highlights the words searched for.
  function mark(html, q) {
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return words.length ? html.replace(new RegExp(`(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : html;
  }

  function show(id, focusAt = null) {
    current = lib.find((e) => e.id === id) || null;
    for (const li of $('libList').querySelectorAll('li[data-id]')) li.classList.toggle('selected', li.dataset.id === id);
    const box = $('libDetail');
    if (!current) { box.innerHTML = '<p class="empty-state">Choose a sermon on the left.</p>'; return; }
    const e = current;
    const t = transcripts().find((x) => x.id === e.id);
    const q = $('libSearch').value.trim();
    box.innerHTML = `
      ${t ? `<input id="libTitle" class="lib-title" value="${esc(e.title)}" placeholder="${esc(titleOf(e))}" maxlength="120" title="Give the sermon a title" />` : `<h3>${esc(titleOf(e))}</h3>`}
      <p class="hint">${fmtDay(e.startedAt)}, ${fmtTime(e.startedAt)}${e.minutes ? ` · ${e.minutes} minute${e.minutes === 1 ? '' : 's'}` : ''}${e.words ? ` · ${e.words.toLocaleString()} words` : ''}${e.preacher ? ` · <b>${esc(e.preacher.name)}</b>${e.preacher.role ? ` (${esc(e.preacher.role)})` : ''}` : ''}</p>
      ${e.scriptures.length ? `<div class="lib-refs">${e.scriptures.map((r) => `<button type="button" class="btn ghost small" data-ref="${esc(r)}" title="Open it in the Scriptures screen">${esc(r)}</button>`).join('')}</div>` : ''}
      <div class="btnrow">
        ${e.recordings.map((r) => `<button type="button" class="btn gold small" data-rec="${esc(r)}">&#127911; Play the recording</button><button type="button" class="btn ghost small" data-recshow="${esc(r)}">Show the file</button>`).join('')}
        ${t ? '<button type="button" id="libCopy" class="btn ghost small">Copy the transcript</button><button type="button" id="libStudio" class="btn ghost small">Write notes or a devotional from it</button>' : ''}
      </div>
      ${e.contents.length ? `<p class="hint">Written from it: ${e.contents.map((c) => `${esc(c.title)}${c.published ? ' (published)' : ''}`).join(', ')}</p>` : ''}
      ${t ? `<div id="libText" class="lib-text">${t.lines.map((l) => `<p data-at="${l.at}"><time>${fmtTime(l.at)}</time> ${q ? mark(esc(l.text), q) : esc(l.text)}</p>`).join('')}</div>` : '<p class="hint">There is no transcript for this one: SAM Jet recorded the audio but no words were heard.</p>'}`;
    if (focusAt != null) {
      const p = [...box.querySelectorAll('#libText p')].find((x) => +x.dataset.at >= focusAt);
      if (p) { p.classList.add('focus'); p.scrollIntoView({ block: 'center' }); }
    }
    $('libTitle')?.addEventListener('keydown', (ev) => ev.stopPropagation());
    $('libTitle')?.addEventListener('change', (ev) => {
      ctx.studio()?.rename(e.id, ev.target.value.trim());
      e.title = ev.target.value.trim();
      renderList();
    });
  }

  $('libList').addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    if (li.dataset.h != null) {
      const h = hits[+li.dataset.h];
      if (h) show(h.id, h.at);
    } else if (li.dataset.id) show(li.dataset.id);
  });
  $('libDetail').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b || !current) return;
    if (b.dataset.rec) { if (!(await api.library.recording(b.dataset.rec))) toast('That recording is no longer in the recordings folder'); }
    else if (b.dataset.recshow) api.library.recording(b.dataset.recshow, true);
    else if (b.dataset.ref) { $('libraryDialog').close(); ctx.openReference(b.dataset.ref); }
    else if (b.id === 'libCopy') {
      const t = transcripts().find((x) => x.id === current.id);
      if (!t) return;
      await api.copyText(`${titleOf(current)}\n${fmtDay(current.startedAt)}${current.preacher ? `, ${current.preacher.name}` : ''}\n\n${t.lines.map((l) => l.text).join('\n')}`);
      toast('Copied the transcript');
    } else if (b.id === 'libStudio') { $('libraryDialog').close(); ctx.studio()?.open(current.id); }
  });
  let timer;
  $('libSearch').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { renderList(); if (!$('libSearch').value.trim()) show(current?.id); }, 200); });
  $('libSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('libraryBtn').onclick = open;
}
