// The members' page: what is on screen now, earlier scripture from today, and
// sermon notes the church has published. Read-only; served on the church network.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

let history = [];
let notes = [];
let now = null;

function itemHtml(h, cls = '') {
  return `<div class="card ${cls}">${cls === 'now' ? '<div class="label">On screen now</div>' : `<div class="time">${time(h.at)}</div>`}
    <div class="ref">${h.kind === 'text' ? 'From the sermon' : `${esc(h.reference)} <span class="time">${esc(h.translation || '')}</span>`}</div>
    <p class="text">${h.kind === 'text' ? `“${esc(h.text)}”` : esc(h.text)}</p>
    ${navigator.share ? `<div class="actions"><button data-share="${esc(h.reference || '')}|${esc(h.text)}">Share</button></div>` : ''}</div>`;
}

function render() {
  $('now').innerHTML = now ? itemHtml(now, 'now') : '';
  const earlier = history.filter((h) => !now || h.reference !== now.reference || h.text !== now.text);
  $('earlier').innerHTML = earlier.length
    ? `<h3 class="time">Earlier today</h3>${earlier.map((h) => itemHtml(h, 'earlier')).join('')}`
    : now ? '' : '<p class="empty">Scripture will appear here as it goes on screen during the service.</p>';
  $('notes').innerHTML = notes.length
    ? notes.map((n) => `<article class="card note"><h2>${esc(n.title)}</h2><div class="time">${new Date(n.at).toLocaleDateString()}</div><div class="body">${noteHtml(n.body)}</div>
        <div class="actions">${navigator.share ? '<button data-sharenote>Share</button>' : ''}<button data-copy>Copy</button></div></article>`).join('')
    : '<p class="empty">Sermon notes appear here when the church publishes them.</p>';
}

// The Content Studio's simple format: "# " title, "## " headings, "- " bullets, "> " quotes.
function noteHtml(body) {
  let html = '';
  let list = false;
  for (const line of String(body).split('\n')) {
    const li = line.match(/^-\s+(.*)/);
    if (li && !list) { html += '<ul>'; list = true; }
    if (!li && list) { html += '</ul>'; list = false; }
    if (li) html += `<li>${esc(li[1])}</li>`;
    else if (/^# /.test(line)) continue; // the title is shown already
    else if (/^## /.test(line)) html += `<h3>${esc(line.slice(3))}</h3>`;
    else if (/^> /.test(line)) html += `<blockquote>${esc(line.slice(2))}</blockquote>`;
    else if (line.trim()) html += `<p>${esc(line)}</p>`;
  }
  return html + (list ? '</ul>' : '');
}

async function load() {
  try {
    const data = await (await fetch('/live/today', { cache: 'no-store' })).json();
    if (data.church) { $('church').textContent = data.church; document.title = data.church; }
    history = data.history || [];
    notes = data.notes || [];
    render();
  } catch { /* offline for a moment; try again shortly */ }
}

// Live updates as the media team puts scripture on screen.
const events = new EventSource('/events');
events.addEventListener('show', (e) => {
  const s = JSON.parse(e.data);
  if (s && (s.kind === 'verse' || s.kind === 'text')) {
    now = { kind: s.kind, reference: s.reference, translation: s.translation, text: s.kind === 'text' ? s.text : s.verses.map((v) => v.text).join(' '), at: Date.now() };
    if (history[0]?.reference !== now.reference) history.unshift(now);
  } else {
    now = null;
  }
  render();
});
setInterval(load, 60000); // pick up newly published notes

// ---------- order of service (from the service plan; reminders stay private) ----------

// How each part is described to members (the media team's wording is for the desk).
const MEMBER_KIND = { song: 'Song', scripture: 'Scripture reading', deck: '', media: '', part: '' };
let order = { current: -1, items: [] };
function drawOrder() {
  const items = order.items.map((it, i) => ({ ...it, i })).filter((it) => it.kind !== 'note');
  $('tabOrder').hidden = !items.length;
  $('orderList').innerHTML = items.map((it, n) => `<li class="${it.i === order.current ? 'now' : it.i < order.current ? 'done' : ''}"><span class="n">${n + 1}</span><div><b>${esc(it.label)}</b><small>${[it.i === order.current ? 'Now' : MEMBER_KIND[it.kind] || '', it.minutes ? `${it.minutes} min` : ''].filter(Boolean).join(' · ')}</small></div></li>`).join('');
}
events.addEventListener('plan', (e) => { order = JSON.parse(e.data) || { current: -1, items: [] }; drawOrder(); });

// ---------- live words (and their translation) ----------

let liveWords = [];
let wordsView = 'text'; // 'text' (as spoken) or 'translated'
function drawWords() {
  const langs = [...new Set(liveWords.filter((w) => w.translated).map((w) => w.lang))];
  $('tabWords').hidden = !liveWords.length;
  $('wordsLang').hidden = !langs.length;
  if (langs.length) $('wordsLang').innerHTML = `<button data-v="text" class="${wordsView === 'text' ? 'on' : ''}">As spoken</button>${langs.map((l) => `<button data-v="translated" data-l="${esc(l)}" class="${wordsView === 'translated' ? 'on' : ''}">${esc(l)}</button>`).join('')}`;
  const list = wordsView === 'translated'
    ? liveWords.filter((w) => w.translated).sort((a, b) => +a.id.slice(1) - +b.id.slice(1)).map((w) => w.translated)
    : liveWords.filter((w) => w.text).map((w) => w.text);
  if (!list.length) return;
  const box = $('wordsList');
  box.innerHTML = list.slice(-40).map((t) => `<p>${esc(t)}</p>`).join('');
  if ($('wordsFollow').checked) box.scrollTop = box.scrollHeight;
}
$('wordsLang').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b) return;
  wordsView = b.dataset.v;
  drawWords();
});
events.addEventListener('wordsall', (e) => { liveWords = JSON.parse(e.data) || []; drawWords(); });
events.addEventListener('words', (e) => {
  const w = JSON.parse(e.data);
  if (!w) return;
  const i = liveWords.findIndex((x) => x.id === w.id);
  if (i >= 0) liveWords[i] = w; else liveWords.push(w);
  liveWords = liveWords.slice(-120);
  drawWords();
});

function tab(name) {
  for (const [t, sec] of [['tabVerses', 'verses'], ['tabOrder', 'order'], ['tabWords', 'words'], ['tabNotes', 'notes'], ['tabAsk', 'ask']]) {
    $(t).classList.toggle('on', sec === name);
    $(sec).hidden = sec !== name;
  }
  if (name === 'notes') load();
}
$('tabVerses').onclick = () => tab('verses');
$('tabNotes').onclick = () => tab('notes');
$('tabWords').onclick = () => { tab('words'); drawWords(); };
$('tabOrder').onclick = () => { tab('order'); drawOrder(); };
$('tabAsk').onclick = () => tab('ask');
$('askForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try {
    const res = await fetch('/live/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: $('askKind').value, name: $('askName').value, text: $('askText').value }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not send.');
    $('askText').value = '';
    $('askMsg').textContent = 'Sent. Thank you. The church team will see it.';
  } catch (err) {
    $('askMsg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});
document.addEventListener('click', async (e) => {
  const share = e.target.closest('[data-share]')?.dataset.share;
  if (share) { const [ref, text] = share.split('|'); navigator.share?.({ title: ref, text: `${text} (${ref})` }).catch(() => {}); return; }
  const article = e.target.closest('.note');
  if (!article) return;
  const n = notes[[...$('notes').children].indexOf(article)];
  if (e.target.closest('[data-copy]')) { await navigator.clipboard?.writeText(n.body).catch(() => {}); e.target.textContent = 'Copied'; }
  if (e.target.closest('[data-sharenote]')) navigator.share?.({ title: n.title, text: n.body }).catch(() => {});
});
load();
