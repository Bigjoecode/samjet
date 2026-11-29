// Phone remote for the media team: Next / Back / Clear / Black / Logo, and
// "show John 3:16". Every command carries the PIN set in SAM Jet.
const $ = (id) => document.getElementById(id);
let pin = '';
try { pin = localStorage.getItem('samjet-pin') || ''; } catch { /* private browsing */ }

async function call(path) {
  const res = await fetch(path, { method: 'POST', headers: { 'X-SamJet-Pin': pin } });
  if (res.status === 401) { askPin('That PIN didn’t work.'); throw new Error('pin'); }
  if (!res.ok) throw new Error(`SAM Jet answered ${res.status}`);
  return res.json();
}

function askPin(msg = '') {
  $('app').hidden = true;
  $('pinBox').hidden = false;
  $('pinMsg').textContent = msg;
  $('pin').focus();
}
async function checkPin() {
  const res = await fetch('/api/check-pin', { headers: { 'X-SamJet-Pin': pin } }).catch(() => null);
  if (res?.ok) { $('pinBox').hidden = true; $('app').hidden = false; return true; }
  askPin(pin ? 'That PIN didn’t work.' : '');
  return false;
}
$('pinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  pin = $('pin').value.trim();
  try { localStorage.setItem('samjet-pin', pin); } catch { /* ignore */ }
  checkPin();
});

async function send(cmd) {
  try {
    await call(`/api/control/${cmd}`);
    navigator.vibrate?.(15);
    $('msg').textContent = '';
  } catch (err) {
    if (err.message !== 'pin') $('msg').textContent = `Couldn’t reach SAM Jet: ${err.message}`;
  }
}
document.querySelectorAll('[data-cmd]').forEach((b) =>
  b.addEventListener('click', async () => {
    try {
      await call(`/api/control/${b.dataset.cmd}`);
      navigator.vibrate?.(15);
      $('msg').textContent = '';
    } catch (err) {
      if (err.message !== 'pin') $('msg').textContent = `Couldn’t reach SAM Jet: ${err.message}`;
    }
  })
);
$('sayForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('say').value.trim();
  if (!text) return;
  await send(`say?text=${encodeURIComponent(text)}`);
  $('say').value = '';
  $('say').blur();
});
$('goForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ref = $('ref2').value.trim();
  if (!ref) return;
  try {
    await call(`/api/control/show?ref=${encodeURIComponent(ref)}`);
    $('ref2').value = '';
    $('ref2').blur();
  } catch (err) {
    if (err.message !== 'pin') $('msg').textContent = `Couldn’t reach SAM Jet: ${err.message}`;
  }
});

// Show what is on screen, live.
const events = new EventSource('/events');
events.addEventListener('show', (e) => {
  const s = JSON.parse(e.data) || {};
  const label = { blank: 'Nothing on screen', black: 'Screen is black', logo: 'Logo' }[s.kind];
  $('ref').textContent = label ? '' : s.reference || '';
  $('text').textContent = label || (s.kind === 'verse' ? s.verses.map((v) => v.text).join(' ') : s.kind === 'lyrics' ? s.lines.join(' / ') : s.kind === 'text' ? s.text : s.kind === 'media' ? s.label : s.title || '');
  // Video buttons while a video is on screen.
  $('videoRow').hidden = !(s.kind === 'media' && s.mediaType === 'video');
});
events.addEventListener('next', (e) => {
  const n = JSON.parse(e.data);
  const what = n ? [n.label, n.plan && !n.label ? n.plan : ''].filter(Boolean).join(' ') : '';
  $('next').hidden = !what;
  $('next').innerHTML = what ? `Next: <b>${esc(what)}</b>` : '';
});
// The service plan: tap an item to start it.
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
events.addEventListener('plan', (e) => {
  const p = JSON.parse(e.data);
  const items = p?.items || [];
  $('planBox').hidden = !items.length;
  $('planNext').hidden = !items.length || p.current >= items.length - 1;
  $('plan').innerHTML = items.map((it, i) => `<li><button type="button" data-i="${i}" class="${i === p.current ? 'current' : ''}"><span class="n">${i + 1}</span>${esc(it.label)}<small>${esc(it.type)}${it.minutes ? ` · ${it.minutes} min` : ''}</small></button></li>`).join('');
});
events.addEventListener('quick', (e) => {
  const list = JSON.parse(e.data) || [];
  $('quickBox').hidden = !list.length;
  $('quick').innerHTML = list.map((q) => `<button type="button" data-id="${esc(q.id)}">${esc(q.title)}</button>`).join('');
});
$('quick').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]');
  if (b) send(`quick?ref=${encodeURIComponent(b.dataset.id)}`);
});
$('plan').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (b) send(`planitem?i=${b.dataset.i}`);
});
checkPin();
