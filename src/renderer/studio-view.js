// Content Studio: saved sermon transcripts, and content written from them
// (sermon notes, newsletters, devotionals, tracts, publications).
import { draftWithoutAI } from '../shared/studio-draft.js';

const KINDS = {
  'sermon-note': { label: 'Sermon note', icon: '&#128221;' },
  newsletter: { label: 'Newsletter', icon: '&#9993;' },
  devotional: { label: 'Daily devotional', icon: '&#128197;' },
  tract: { label: 'Tract material', icon: '&#10084;' },
  publication: { label: 'Church publication', icon: '&#128240;' },
};

export async function initStudio(ctx) {
  const { api, $, esc, toast, state } = ctx;
  const stored = await api.studio.load();
  const S = {
    transcripts: stored.transcripts || [],
    contents: stored.contents || [],
    tab: 'contents',
    view: null, // { type: 'create', kind } | { type: 'content', id } | { type: 'transcript', id }
    session: null, // the sermon being recorded now
    job: null,
  };
  const newId = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const fmtDate = (t) => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  let saveTimer;
  function save(now = false) {
    clearTimeout(saveTimer);
    const write = () => api.studio.save({ transcripts: S.transcripts, contents: S.contents });
    if (now) return write();
    saveTimer = setTimeout(write, 800);
  }

  // ---------- recording transcripts ----------

  function startSession() {
    if (S.session && Date.now() - S.session.lastAt < 30 * 60000) return; // carry on after a short break
    S.session = { id: newId('tr'), title: '', startedAt: Date.now(), lastAt: Date.now(), lines: [], refs: [] };
    S.transcripts.unshift(S.session);
  }
  function recordLine(text) {
    if (!S.session) startSession();
    S.session.lines.push({ at: Date.now(), text });
    S.session.lastAt = Date.now();
    save();
    if ($('studio').open && S.tab === 'transcripts') renderList();
  }
  function noteReference(passage) {
    if (!S.session) startSession();
    if (!S.session.refs.some((r) => r.reference === passage.reference)) {
      S.session.refs.push({ reference: passage.reference, translation: passage.translation, text: passage.verses.map((v) => v.text).join(' '), bookIndex: passage.bookIndex, chapter: passage.chapter, verseStart: passage.verseStart, verseEnd: passage.verseEnd });
      save();
    }
  }
  function endSession() {
    if (!S.session) return;
    // Drop empty sessions (listening was started but nobody spoke).
    if (!S.session.lines.length) S.transcripts = S.transcripts.filter((t) => t !== S.session);
    save(true);
  }
  const transcriptTitle = (t) => t.title || `Sermon, ${fmtDate(t.startedAt)}`;
  const words = (t) => t.lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);

  // ---------- list ----------

  function renderList() {
    const q = $('stSearch').value.trim().toLowerCase();
    const ol = $('stList');
    if (S.tab === 'contents') {
      const list = S.contents.filter((c) => !q || `${c.title} ${c.body}`.toLowerCase().includes(q));
      ol.innerHTML = list.length
        ? `<li class="st-head"><span>Title</span><span>Date created</span></li>` + list.map((c) => `<li data-c="${c.id}" class="${S.view?.id === c.id ? 'selected' : ''}"><span><b>${esc(c.title)}</b><small>${KINDS[c.kind]?.label || ''}${c.ai ? ' · written with AI' : ''}${c.published ? ' · published' : ''}</small></span><span>${fmtDate(c.createdAt)}</span></li>`).join('')
        : `<li class="empty">${S.contents.length ? 'Nothing matches.' : 'No content yet. Pick a type above to get started.'}</li>`;
    } else {
      const list = S.transcripts.filter((t) => !q || `${transcriptTitle(t)} ${t.lines.map((l) => l.text).join(' ')}`.toLowerCase().includes(q));
      ol.innerHTML = list.length
        ? `<li class="st-head"><span>Sermon</span><span>Words</span></li>` + list.map((t) => `<li data-t="${t.id}" class="${S.view?.id === t.id ? 'selected' : ''}"><span><b>${esc(transcriptTitle(t))}</b><small>${t === S.session ? 'Recording now · ' : ''}${t.refs.length} verse${t.refs.length === 1 ? '' : 's'}</small></span><span>${words(t)}</span></li>`).join('')
        : `<li class="empty">${S.transcripts.length ? 'Nothing matches.' : 'Transcripts are saved here each time SAM Jet listens to a sermon.'}</li>`;
    }
  }

  // ---------- right-hand panel ----------

  function renderEditor() {
    const box = $('stEditor');
    const v = S.view;
    if (!v) {
      box.innerHTML = `<div class="st-empty"><p><b>Pick a type on the left</b> to write from a sermon, or open something you made before.</p><p class="hint">Transcripts are saved each time SAM Jet listens. ${state.settings.anthropicKey ? 'Writing uses Claude through your Anthropic API key.' : 'Add an Anthropic API key in Settings to write with AI. Without one, SAM Jet makes a draft from the sermon’s verses and strongest lines.'}</p></div>`;
      return;
    }
    if (v.type === 'create') {
      const options = S.transcripts.filter((t) => t.lines.length).map((t) => `<option value="${t.id}">${esc(transcriptTitle(t))} (${words(t)} words)</option>`).join('');
      box.innerHTML = `<div class="st-form">
        <h2 class="st-kind">${KINDS[v.kind].icon} ${KINDS[v.kind].label}</h2>
        ${options ? `<label>From the sermon <select id="stFrom">${options}</select></label>` : '<p class="warn">There are no sermon transcripts yet. Start listening during a sermon (or type lines into the test box) and the transcript is saved here.</p>'}
        <label>Title or theme <span class="hint-inline">optional</span><input id="stTitle" maxlength="120" placeholder="e.g. The Captain of Our Salvation" /></label>
        ${v.kind === 'devotional' ? '<label>Length <select id="stDays"><option value="3">3 days</option><option value="5" selected>5 days</option><option value="7">7 days</option></select></label>' : ''}
        <label>Church name <input id="stChurch" maxlength="80" value="${esc(state.settings.churchName || 'Salvation Gospel Mission International')}" /></label>
        <div class="btnrow">
          <button type="button" class="btn gold" id="stWrite" ${options ? '' : 'disabled'}>${state.settings.anthropicKey ? '&#10022; Write with AI' : '&#10022; Write with AI (add a key in Settings)'}</button>
          <button type="button" class="btn ghost" id="stDraft" ${options ? '' : 'disabled'}>Draft without AI</button>
        </div>
        <p class="hint">AI writing keeps to what was preached and quotes Bible verses only from the verses detected in the sermon. Always read it through before sharing.</p>
      </div>`;
      $('stWrite').onclick = () => create(true);
      $('stDraft').onclick = () => create(false);
      $('stTitle').addEventListener('keydown', (e) => e.stopPropagation());
      return;
    }
    if (v.type === 'content') {
      const c = S.contents.find((x) => x.id === v.id);
      if (!c) { S.view = null; return renderEditor(); }
      const busy = S.job?.contentId === c.id;
      box.innerHTML = `<div class="st-doc">
        <div class="st-doc-head">
          <input id="stDocTitle" value="${esc(c.title)}" maxlength="120" />
          <span class="badge">${KINDS[c.kind]?.label || ''}</span>
        </div>
        <div class="btnrow st-actions">
          ${busy ? '<button type="button" class="btn danger small" id="stStop">Stop writing</button>' : ''}
          <button type="button" class="btn ghost small" id="stCopy" ${busy ? 'disabled' : ''}>Copy</button>
          <button type="button" class="btn ghost small" id="stTxt" ${busy ? 'disabled' : ''}>Save as text</button>
          <button type="button" class="btn ghost small" id="stPdf" ${busy ? 'disabled' : ''}>Save as PDF</button>
          ${c.kind === 'sermon-note' ? `<button type="button" class="btn ghost small" id="stSlides" ${busy ? 'disabled' : ''}>Make slides</button>` : ''}
          <button type="button" class="btn ${c.published ? 'gold' : 'ghost'} small" id="stPublish" ${busy ? 'disabled' : ''} title="Show on the members' phone page (Outputs → Phones)">${c.published ? 'Published ✓' : 'Publish to members'}</button>
          <button type="button" class="btn ghost small" id="stAgain" ${busy ? 'disabled' : ''}>Write again</button>
          <span class="spacer"></span>
          <button type="button" class="btn ghost small danger-text" id="stDelete" ${busy ? 'disabled' : ''}>Delete</button>
        </div>
        <p id="stStatus" class="hint">${busy ? 'Writing…' : c.cutOff ? 'This ran out of room and may be cut short.' : c.ai ? 'Written with AI from the sermon. Read it through and change anything before sharing.' : 'A draft from the sermon’s verses and strongest lines. Fill in the [square brackets].'}</p>
        <textarea id="stBody" spellcheck="true" ${busy ? 'readonly' : ''}>${esc(c.body)}</textarea>
      </div>`;
      const body = $('stBody');
      body.addEventListener('keydown', (e) => e.stopPropagation());
      body.addEventListener('input', () => { c.body = body.value; save(); });
      $('stDocTitle').addEventListener('keydown', (e) => e.stopPropagation());
      $('stDocTitle').addEventListener('input', (e) => { c.title = e.target.value || 'Untitled'; save(); renderList(); });
      if (busy) $('stStop').onclick = () => api.studio.cancel(S.job.jobId);
      $('stCopy').onclick = async () => { await navigator.clipboard.writeText(c.body); toast('Copied'); };
      $('stTxt').onclick = async () => (await api.studio.exportText(c.title, c.body)) && toast('Saved');
      $('stPdf').onclick = async () => (await api.studio.exportPdf(c.title, toHtml(c))) && toast('Saved as PDF');
      if ($('stSlides')) $('stSlides').onclick = () => { ctx.makeSlides(c.title, notesForSlides(c.body)); $('studio').close(); };
      $('stAgain').onclick = () => { S.view = { type: 'create', kind: c.kind }; renderEditor(); };
      $('stPublish').onclick = () => {
        c.published = !c.published;
        c.publishedAt = Date.now();
        save(true);
        renderList();
        renderEditor();
        toast(c.published ? 'Published: members can read it on their phones (Outputs → Phones)' : 'Taken off the members’ page');
      };
      $('stDelete').onclick = () => {
        if ($('stDelete').textContent !== 'Click again to delete') { $('stDelete').textContent = 'Click again to delete'; return; }
        S.contents = S.contents.filter((x) => x !== c);
        S.view = null;
        save(true);
        renderList();
        renderEditor();
      };
      return;
    }
    if (v.type === 'transcript') {
      const t = S.transcripts.find((x) => x.id === v.id);
      if (!t) { S.view = null; return renderEditor(); }
      const mins = Math.max(1, Math.round((t.lastAt - t.startedAt) / 60000));
      box.innerHTML = `<div class="st-doc">
        <div class="st-doc-head"><input id="stTrTitle" value="${esc(t.title)}" placeholder="${esc(transcriptTitle(t))}" maxlength="120" /></div>
        <p class="hint">${fmtDate(t.startedAt)} · about ${mins} minute${mins === 1 ? '' : 's'} · ${words(t)} words${t === S.session ? ' · recording now' : ''}</p>
        ${t.refs.length ? `<div class="chips">${t.refs.map((r) => `<span class="chip">${esc(r.reference)}</span>`).join('')}</div>` : ''}
        <div class="btnrow st-actions">
          ${Object.entries(KINDS).map(([k, x]) => `<button type="button" class="btn ghost small" data-make="${k}">${x.label}</button>`).join('')}
          <span class="spacer"></span>
          <button type="button" class="btn ghost small danger-text" id="stTrDelete">Delete</button>
        </div>
        <div class="st-transcript">${t.lines.map((l) => `<p><time>${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>${esc(l.text)}</p>`).join('')}</div>
      </div>`;
      $('stTrTitle').addEventListener('keydown', (e) => e.stopPropagation());
      $('stTrTitle').addEventListener('input', (e) => { t.title = e.target.value.trim(); save(); renderList(); });
      box.querySelectorAll('[data-make]').forEach((b) => (b.onclick = () => { S.view = { type: 'create', kind: b.dataset.make, from: t.id }; renderEditor(); if ($('stFrom')) $('stFrom').value = t.id; }));
      $('stTrDelete').onclick = () => {
        if ($('stTrDelete').textContent !== 'Click again to delete') { $('stTrDelete').textContent = 'Click again to delete'; return; }
        S.transcripts = S.transcripts.filter((x) => x !== t);
        if (S.session === t) S.session = null;
        S.view = null;
        save(true);
        renderList();
        renderEditor();
      };
    }
  }

  // ---------- writing ----------

  async function create(withAI) {
    const t = S.transcripts.find((x) => x.id === $('stFrom').value);
    if (!t) return;
    const kind = S.view.kind;
    const title = $('stTitle').value.trim();
    const church = $('stChurch').value.trim();
    const days = +($('stDays')?.value || 5);
    if (church && church !== state.settings.churchName) ctx.applySettings({ churchName: church });
    if (withAI && !state.settings.anthropicKey) {
      toast('Add your Anthropic API key in Settings first');
      return ctx.openSettings();
    }
    const c = { id: newId('c'), kind, title: title || `${KINDS[kind].label}: ${transcriptTitle(t)}`, body: '', createdAt: Date.now(), transcriptId: t.id, ai: withAI };
    S.contents.unshift(c);
    S.tab = 'contents';
    syncTabs();
    S.view = { type: 'content', id: c.id };
    if (!withAI) {
      c.body = draftWithoutAI({ kind, transcriptLines: t.lines.map((l) => l.text), scriptures: t.refs, title, church, days, date: new Date(t.startedAt) });
      save(true);
      renderList();
      return renderEditor();
    }
    const jobId = newId('job');
    S.job = { jobId, contentId: c.id };
    renderList();
    renderEditor();
    try {
      const res = await api.studio.generate(jobId, { kind, transcript: t.lines.map((l) => l.text).join('\n'), scriptures: t.refs, title, church, days });
      c.body = res.text;
      c.cutOff = res.cutOff;
      toast(`${KINDS[kind].label} written`);
    } catch (err) {
      const msg = String(err.message || err).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
      if (!c.body.trim()) S.contents = S.contents.filter((x) => x !== c);
      toast(msg);
      if (!c.body.trim()) S.view = { type: 'create', kind };
      setTimeout(() => $('stStatus') && ($('stStatus').textContent = msg), 0);
    } finally {
      S.job = null;
      save(true);
      renderList();
      renderEditor();
    }
  }
  // The text arrives a piece at a time while Claude writes.
  api.on('studio:chunk', ({ jobId, text }) => {
    if (S.job?.jobId !== jobId) return;
    const c = S.contents.find((x) => x.id === S.job.contentId);
    if (!c) return;
    c.body += text;
    const body = $('stBody');
    if (body && S.view?.id === c.id) {
      const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 30;
      body.value = c.body;
      if (atEnd) body.scrollTop = body.scrollHeight;
    }
  });

  // Sermon notes -> the outline format the Slides tab builds decks from.
  function notesForSlides(body) {
    return body
      .split('\n')
      .map((l) => l.replace(/^#\s+/, '').replace(/^##\s+/, '# ').replace(/^>\s*/, ''))
      .join('\n');
  }
  function toHtml(c) {
    const e = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    let html = '';
    let inList = false;
    for (const line of c.body.split('\n')) {
      const li = line.match(/^-\s+(.*)/);
      if (li && !inList) { html += '<ul>'; inList = true; }
      if (!li && inList) { html += '</ul>'; inList = false; }
      if (li) html += `<li>${e(li[1])}</li>`;
      else if (/^# /.test(line)) html += `<h1>${e(line.slice(2))}</h1>`;
      else if (/^## /.test(line)) html += `<h2>${e(line.slice(3))}</h2>`;
      else if (/^> /.test(line)) html += `<blockquote>${e(line.slice(2))}</blockquote>`;
      else if (line.trim()) html += `<p>${e(line)}</p>`;
    }
    if (inList) html += '</ul>';
    return `<!doctype html><meta charset="utf-8"><title>${e(c.title)}</title><style>body{font:12pt/1.55 Georgia,serif;color:#111;margin:0}h1{font-size:22pt;margin:0 0 10pt}h2{font-size:14pt;margin:18pt 0 6pt;color:#0a1a3f}blockquote{border-left:3pt solid #e2b64a;margin:12pt 0;padding:4pt 12pt;font-style:italic}li{margin:3pt 0}footer{margin-top:24pt;color:#777;font-size:9pt}</style>${html}<footer>${e(state.settings.churchName || '')}</footer>`;
  }

  // ---------- events ----------

  function syncTabs() {
    document.querySelectorAll('[data-st]').forEach((b) => b.classList.toggle('active', b.dataset.st === S.tab));
  }
  document.querySelectorAll('[data-st]').forEach((b) => (b.onclick = () => { S.tab = b.dataset.st; syncTabs(); renderList(); }));
  document.querySelectorAll('[data-kind]').forEach((b) => (b.onclick = () => { S.view = { type: 'create', kind: b.dataset.kind }; renderList(); renderEditor(); }));
  $('stList').addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]')?.dataset.c;
    const t = e.target.closest('[data-t]')?.dataset.t;
    if (c) S.view = { type: 'content', id: c };
    else if (t) S.view = { type: 'transcript', id: t };
    else return;
    renderList();
    renderEditor();
  });
  $('stSearch').addEventListener('input', renderList);
  $('stSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('stClose').onclick = () => $('studio').close();
  $('stExportSite').onclick = async () => {
    const published = S.contents.filter((c) => c.published).length;
    if (!published) return toast('Publish something to members first (open a piece and press Publish to members)');
    const res = await api.exportSite(Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label])));
    if (res) toast(`Website saved with ${res.pages} page${res.pages === 1 ? '' : 's'}. Upload the folder to any web host to share it beyond the church Wi-Fi.`);
  };
  $('studioBtn').onclick = () => { renderList(); renderEditor(); $('studio').showModal(); };

  return {
    recordLine, noteReference, startSession, endSession,
    // For the sermon library.
    transcripts: () => S.transcripts,
    contents: () => S.contents,
    rename(id, title) { const t = S.transcripts.find((x) => x.id === id); if (t) { t.title = title.slice(0, 120); save(true); } },
    open(id) { const t = S.transcripts.find((x) => x.id === id); if (!t) return; S.tab = 'transcripts'; S.view = { type: 'transcript', id }; renderList(); renderEditor(); $('studio').showModal(); },
  };
}
