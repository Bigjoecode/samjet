// Ushers' page: today's attendance and first timers, saved to SAM Jet for the
// service report and the welcome slide. Needs the PIN, like the phone remote.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let pin = '';
try { pin = localStorage.getItem('samjet-pin') || ''; } catch { /* private browsing */ }
let firstTimers = [];
let dirty = false;

function askPin(msg = '') {
  $('app').hidden = true;
  $('pinBox').hidden = false;
  $('pinMsg').textContent = msg;
  $('pin').focus();
}

async function load() {
  const res = await fetch('/api/ushers', { headers: { 'X-SamJet-Pin': pin } }).catch(() => null);
  if (!res) { askPin('Couldn’t reach SAM Jet. Is this phone on the church Wi-Fi?'); return; }
  if (res.status === 401) { askPin(pin ? 'That PIN didn’t work.' : ''); return; }
  const d = await res.json();
  $('pinBox').hidden = true;
  $('app').hidden = false;
  for (const k of ['men', 'women', 'children']) $(k).value = d[k] || 0;
  firstTimers = d.firstTimers || [];
  if (d.at) $('msg').textContent = `Last saved at ${new Date(d.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  draw();
}

function draw() {
  const n = (k) => Math.max(0, Math.round(+$(k).value || 0));
  $('total').textContent = n('men') + n('women') + n('children');
  $('ftList').innerHTML = firstTimers.map((f, i) => `<li><span>${esc(f.name)}${f.from ? ` <small>${esc(f.from)}</small>` : ''}</span><button type="button" data-i="${i}" aria-label="Remove ${esc(f.name)}">&times;</button></li>`).join('');
}
const changed = () => { dirty = true; $('msg').textContent = 'Not saved yet'; $('msg').className = 'msg'; draw(); };

document.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => {
  const input = $(b.dataset.k);
  input.value = Math.max(0, (+input.value || 0) + +b.dataset.d);
  navigator.vibrate?.(10);
  changed();
}));
for (const k of ['men', 'women', 'children']) $(k).addEventListener('input', changed);
$('ftForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('ftName').value.trim();
  if (!name) return;
  firstTimers.push({ name, from: $('ftFrom').value.trim() });
  $('ftName').value = '';
  $('ftFrom').value = '';
  $('ftName').focus();
  changed();
});
$('ftList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (!b) return;
  firstTimers.splice(+b.dataset.i, 1);
  changed();
});
$('save').addEventListener('click', async () => {
  const body = { men: $('men').value, women: $('women').value, children: $('children').value, firstTimers };
  const res = await fetch('/api/ushers', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SamJet-Pin': pin }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) { $('msg').textContent = 'Couldn’t reach SAM Jet. Try again.'; return; }
  if (res.status === 401) return askPin('That PIN didn’t work.');
  dirty = false;
  $('msg').textContent = 'Saved ✓';
  $('msg').className = 'msg ok';
  navigator.vibrate?.(30);
});
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
$('pinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  pin = $('pin').value.trim();
  try { localStorage.setItem('samjet-pin', pin); } catch { /* ignore */ }
  load();
});
load();
