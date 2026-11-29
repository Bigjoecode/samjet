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
  $('text').textContent = label || (s.kind === 'verse' ? s.verses.map((v) => v.text).join(' ') : s.kind === 'lyrics' ? s.lines.join(' / ') : s.kind === 'text' ? s.text : s.title || '');
});
checkPin();
