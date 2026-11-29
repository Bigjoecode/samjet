// Prayer team page: prayer requests, questions and testimonies sent from members'
// phones, as they arrive. Marking one "prayed for" marks it done in SAM Jet's Inbox.
// Needs the PIN; the live update only says "something changed", never the words.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KIND = { prayer: 'Prayer request', question: 'Question', testimony: 'Testimony' };
let pin = '';
try { pin = localStorage.getItem('samjet-pin') || ''; } catch { /* private browsing */ }
let items = [];
let filter = 'open';

function askPin(msg = '') {
  $('app').hidden = true;
  $('pinBox').hidden = false;
  $('pinMsg').textContent = msg;
  $('pin').focus();
}

async function load() {
  const res = await fetch('/api/requests', { headers: { 'X-SamJet-Pin': pin } }).catch(() => null);
  if (!res) { $('msg').textContent = 'Couldn’t reach SAM Jet. Is this phone on the church Wi-Fi?'; return; }
  if (res.status === 401) return askPin(pin ? 'That PIN didn’t work.' : '');
  items = await res.json();
  $('pinBox').hidden = true;
  $('app').hidden = false;
  $('msg').textContent = '';
  draw();
}

function draw() {
  const open = items.filter((r) => !r.done).length;
  $('count').textContent = open ? `${open} not prayed yet` : 'All prayed for';
  const list = items.filter((r) => (filter === 'open' ? !r.done : filter === 'all' ? true : r.kind === filter));
  $('list').innerHTML = list.length
    ? list.map((r) => `<div class="card ${r.done ? 'done' : ''}"><div class="meta"><span class="kind ${r.kind}">${KIND[r.kind] || 'Request'}</span><b>${esc(r.name || 'No name given')}</b><span>${new Date(r.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>
        <p class="text">${esc(r.text)}</p><button type="button" class="mark ${r.done ? 'done' : ''}" data-id="${esc(r.id)}">${r.done ? 'Prayed for ✓' : r.kind === 'prayer' ? 'Mark prayed for' : 'Mark done'}</button></div>`).join('')
    : `<p class="empty">${filter === 'open' ? 'Nothing waiting. New requests appear here by themselves.' : 'Nothing here.'}</p>`;
}

document.querySelectorAll('nav [data-f]').forEach((b) => b.addEventListener('click', () => {
  filter = b.dataset.f;
  document.querySelectorAll('nav [data-f]').forEach((x) => x.classList.toggle('on', x === b));
  draw();
}));
$('list').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  const r = items.find((x) => x.id === b.dataset.id);
  if (!r) return;
  r.done = !r.done;
  draw();
  navigator.vibrate?.(15);
  const res = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SamJet-Pin': pin }, body: JSON.stringify({ id: r.id, done: r.done }) }).catch(() => null);
  if (!res?.ok) { r.done = !r.done; draw(); $('msg').textContent = 'That didn’t save. Try again.'; }
});
$('pinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  pin = $('pin').value.trim();
  try { localStorage.setItem('samjet-pin', pin); } catch { /* ignore */ }
  load();
});

// New requests (or changes from the Inbox) arrive as a nudge; the words come with the PIN.
const events = new EventSource('/events');
events.addEventListener('requests', () => { if (!$('app').hidden) load(); });
load();
