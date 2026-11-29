// Outputs, Themes and Alerts windows, and the output status under On screen.
import { BUILT_IN, SHOWS, outputsFrom } from '../shared/themes.js';
import { renderAlert } from './alert-view.js';

export async function initOutputs(ctx) {
  const { api, $, esc, toast, state } = ctx;
  let status = { open: [], stage: false, clients: 0, server: null };
  let displays = [];

  const outputs = () => outputsFrom(state.settings);
  const themes = () => [...BUILT_IN, ...(state.settings.themes || [])];
  const server = () => ({ port: 4316, network: false, osc: false, oscPort: 8000, ...(state.settings.server || {}) });
  const urlFor = (id) => `http://localhost:${status.server?.port || server().port}/output/${id}`;

  // The main (first) output's theme is also what the operator's monitors show.
  async function saveOutputs(list) {
    await ctx.applySettings({ outputs: list, theme: list[0]?.themeId || 'full', lyricsTheme: list[0]?.lyricsThemeId || '' });
    renderOutputs();
    renderStatus();
  }

  // ---------- status ----------

  function renderStatus() {
    const total = outputs().length;
    const open = status.open.length;
    const parts = [`${open} of ${total} screen${total === 1 ? '' : 's'} open`];
    if (status.clients) parts.push(`${status.clients} in OBS or a browser`);
    $('outputState').textContent = parts.join(' · ');
    ctx.onStageState?.(status.stage);
  }
  api.on('output:state', (st) => {
    status = st;
    renderStatus();
    if ($('outputsDialog').open) renderOutputs();
    if (st.open.length || st.stage) api.sendTimer(state.timer);
  });

  // ---------- outputs window ----------

  async function refreshDisplays() {
    displays = await api.listDisplays();
    if ($('outputsDialog').open) renderOutputs();
  }
  api.on('displays:changed', refreshDisplays);

  function renderOutputs() {
    const list = outputs();
    const themeOpts = themes().map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
    const showOpts = Object.entries(SHOWS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    const screenOpts = `<option value="auto">Second screen (automatic)</option><option value="none">No screen (OBS / browser only)</option>${displays.map((d) => `<option value="${d.id}">${esc(d.label)}</option>`).join('')}`;
    $('outputRows').innerHTML = list
      .map((o, i) => {
        const open = status.open.includes(o.id);
        return `<tr data-i="${i}">
          <td><input data-f="name" value="${esc(o.name)}" maxlength="40" /></td>
          <td><select data-f="displayId">${screenOpts}</select></td>
          <td><select data-f="shows">${showOpts}</select></td>
          <td><select data-f="themeId" title="The look of scripture, slides and everything else">${themeOpts}</select>
            <label class="songs-theme">Songs <select data-f="lyricsThemeId" title="The look of song lyrics on this output"><option value="">Same theme</option>${themeOpts}</select></label></td>
          <td class="out-opts"><label class="toggle small" title="Play the sound of videos from this output"><input type="checkbox" data-f="sound" ${o.sound ? 'checked' : ''} /> <span>Sound</span></label>
            ${o.shows === 'stage' ? `<label class="toggle small" title="Chords over the lyrics, for the musicians"><input type="checkbox" data-f="chords" ${o.chords ? 'checked' : ''} /> <span>Chords</span></label>` : ''}
            <label class="subs" title="The preacher's live words along the bottom (Settings → Live words)">Subtitles <select data-f="subtitles"><option value="off">Off</option><option value="original">As spoken</option><option value="translated">Translated</option></select></label></td>
          <td><div class="url"><code title="${esc(urlFor(o.id))}">${esc(urlFor(o.id).replace('http://', ''))}</code><button type="button" class="icon-btn" data-a="copy" title="Copy the address">&#10697;</button></div></td>
          <td class="open-btn"><button type="button" class="btn small ${open ? '' : 'gold'}" data-a="${open ? 'close' : 'open'}" ${o.displayId === 'none' ? 'disabled' : ''}>${open ? 'Close' : 'Open'}</button>
            ${list.length > 1 ? '<button type="button" class="icon-btn" data-a="remove" title="Remove this output">&times;</button>' : ''}</td>
        </tr>`;
      })
      .join('');
    [...$('outputRows').children].forEach((tr, i) => {
      const o = list[i];
      tr.querySelector('[data-f=displayId]').value = o.displayId == null ? 'auto' : String(o.displayId);
      tr.querySelector('[data-f=shows]').value = o.shows;
      tr.querySelector('[data-f=themeId]').value = themes().some((t) => t.id === o.themeId) ? o.themeId : 'full';
      tr.querySelector('[data-f=subtitles]').value = o.subtitles || 'off';
      tr.querySelector('[data-f=lyricsThemeId]').value = themes().some((t) => t.id === o.lyricsThemeId) ? o.lyricsThemeId : '';
    });
  }

  $('outputRows').addEventListener('change', async (e) => {
    const field = e.target.dataset.f;
    const tr = e.target.closest('tr');
    if (!field || !tr) return;
    const list = outputs();
    const o = list[+tr.dataset.i];
    if (field === 'sound' || field === 'chords') o[field] = e.target.checked;
    else if (field === 'displayId') o.displayId = e.target.value === 'auto' ? null : e.target.value === 'none' ? 'none' : +e.target.value;
    else if (field === 'lyricsThemeId' || field === 'subtitles') o[field] = e.target.value;
    else o[field] = e.target.value.trim() || o[field];
    await saveOutputs(list);
    // Move an open window to its new screen straight away.
    if (field === 'displayId' && status.open.includes(o.id)) {
      if (o.displayId === 'none') api.closeOutput(o.id);
      else api.openOutput(o.id);
    }
  });
  $('outputRows').addEventListener('keydown', (e) => e.stopPropagation());
  $('outputRows').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-a]')?.dataset.a;
    const tr = e.target.closest('tr');
    if (!act || !tr) return;
    const list = outputs();
    const o = list[+tr.dataset.i];
    if (act === 'open') api.openOutput(o.id);
    else if (act === 'close') api.closeOutput(o.id);
    else if (act === 'copy') { await navigator.clipboard.writeText(urlFor(o.id)).catch(() => {}); toast(`Copied ${urlFor(o.id)}`); }
    else if (act === 'remove') {
      api.closeOutput(o.id);
      list.splice(+tr.dataset.i, 1);
      await saveOutputs(list);
    }
  });
  $('addOutput').onclick = async () => {
    const list = outputs();
    let n = list.length + 1;
    while (list.some((o) => o.id === `out${n}`)) n++;
    const first = list.length === 1;
    list.push({ id: first ? 'livestream' : `out${n}`, name: first ? 'Livestream' : `Output ${n}`, displayId: 'none', themeId: first ? 'stream' : 'full', shows: 'all' });
    if (list.filter((o) => o.id === 'livestream').length > 1) list.at(-1).id = `out${n}`;
    await saveOutputs(list);
  };

  function renderServer() {
    const cfg = server();
    $('srvPort').value = cfg.port;
    $('srvNetwork').checked = cfg.network;
    $('srvOsc').checked = cfg.osc;
    $('srvOscPort').value = cfg.oscPort;
    $('srvExample').textContent = `http://localhost:${status.server?.port || cfg.port}/api/control/next`;
    $('srvStatus').textContent = status.server
      ? `Web outputs are on at port ${status.server.port}${status.server.network ? ', open to the church network' : ', on this computer only'}.${cfg.osc ? ` OSC listens on UDP ${cfg.oscPort}.` : ''}`
      : 'The web server is not running. Choose another port and press Apply.';
  }
  $('srvApply').onclick = async () => {
    const cfg = {
      ...server(), // keeps the PIN
      port: Math.max(1024, Math.min(65535, Math.round(+$('srvPort').value || 4316))),
      network: $('srvNetwork').checked,
      osc: $('srvOsc').checked,
      oscPort: Math.max(1024, Math.min(65535, Math.round(+$('srvOscPort').value || 8000))),
    };
    await ctx.applySettings({ server: cfg });
    const res = await api.restartServer();
    status.server = res.server;
    renderServer();
    renderOutputs();
    if (res.errors.length) $('srvStatus').textContent = res.errors.join(' ');
    else toast('Livestream and remote settings applied');
  };
  for (const id of ['srvPort', 'srvOscPort']) $(id).addEventListener('keydown', (e) => e.stopPropagation());

  $('outputsBtn').onclick = async () => {
    $('fontScale').value = state.settings.fontScale;
    status = await api.outputStatus();
    await refreshDisplays();
    renderOutputs();
    renderServer();
    renderPhones();
    $('outputsDialog').showModal();
  };
  $('fontScale').oninput = (e) => ctx.applySettings({ fontScale: +e.target.value });

  // ---------- phones: members' page and media team remote ----------

  async function renderPhones() {
    const box = $('phones');
    const st = await api.outputStatus();
    if (!st.server?.network) {
      box.innerHTML = '<p class="hint">Members can follow the scripture on their phones, and the media team can use a phone as a remote. Turn on <b>Allow other computers on the church network</b> above and press <b>Apply</b>, then connect the phones to the same Wi-Fi as this computer.</p>';
      return;
    }
    const host = st.addresses[0];
    if (!host) { box.innerHTML = '<p class="warn">This computer isn’t on a network. Connect it to the church Wi-Fi or router.</p>'; return; }
    const base = `http://${host}:${st.server.port}`;
    const pin = String(server().pin || '');
    const [qrLive, qrRemote, qrBand, qrUshers, qrPrayer] = await Promise.all([api.makeQr(`${base}/live`), api.makeQr(`${base}/remote`), api.makeQr(`${base}/band`), api.makeQr(`${base}/ushers`), api.makeQr(`${base}/prayer`)]);
    box.innerHTML = `<div class="phone-card"><img src="${qrLive}" alt="" /><div><b>Members: follow along</b><code>${esc(base)}/live</code><p class="hint">Scripture as it goes on screen, and sermon notes you publish from the Studio.</p>
        <button type="button" class="btn small gold" id="qrOnScreen">Show this QR on screen</button></div></div>
      <div class="phone-card"><img src="${qrRemote}" alt="" /><div><b>Media team: phone remote</b><code>${esc(base)}/remote</code><p class="hint">PIN <b class="pin">${esc(pin)}</b> <button type="button" class="btn ghost small" id="newPin">New PIN</button></p></div></div>
      <div class="phone-card"><img src="${qrBand}" alt="" /><div><b>Band: words and chords</b><code>${esc(base)}/band</code><p class="hint">The song on screen with its chords, and the part coming next, for musicians’ phones and tablets.</p></div></div>
      <div class="phone-card"><img src="${qrUshers}" alt="" /><div><b>Ushers: attendance and first timers</b><code>${esc(base)}/ushers</code><p class="hint">Count men, women and children, and add first timers’ names. It goes into the service report, and <b>Report → Welcome them on screen</b> puts up a welcome. Same PIN as the remote.</p></div></div>
      <div class="phone-card"><img src="${qrPrayer}" alt="" /><div><b>Prayer team</b><code>${esc(base)}/prayer</code><p class="hint">Prayer requests, questions and testimonies from members’ phones as they arrive; mark each one prayed for. Same PIN as the remote.</p></div></div>
      ${st.addresses.length > 1 ? `<p class="hint">If phones can’t connect, try this computer’s other address: ${st.addresses.slice(1).map(esc).join(', ')}</p>` : ''}`;
    $('qrOnScreen').onclick = () => {
      ctx.goLive({ kind: 'page', layout: 'image', image: qrLive, title: `Follow along on your phone: ${base}/live`, lines: [], reference: 'Follow along QR code' });
      toast('The QR code is on screen');
    };
    $('newPin').onclick = async () => {
      await ctx.applySettings({ server: { ...server(), pin: String(1000 + Math.floor(Math.random() * 9000)) } });
      renderPhones();
      toast('New PIN set. Phones will ask for it again.');
    };
  }

  // ---------- alerts ----------

  let alertTimer;
  function setAlert(alert) {
    state.alert = alert;
    api.sendAlert(alert);
    $('alertsBtn').classList.toggle('on', !!alert);
    $('alStatus').textContent = alert ? `Showing now${alert.until ? ` for ${Math.round((alert.until - Date.now()) / 1000)} seconds` : ' until you clear it'}.` : '';
    clearTimeout(alertTimer);
    if (alert?.until) alertTimer = setTimeout(() => state.alert === alert && setAlert(null), alert.until - Date.now());
  }
  $('alShow').onclick = () => {
    const text = $('alText').value.trim().replace(/\s+/g, ' ');
    if (!text) return toast('Type the message first');
    const secs = +$('alFor').value;
    setAlert({ id: Date.now(), text, style: $('alStyle').value, position: $('alPos').value, scroll: $('alScroll').checked, until: secs ? Date.now() + secs * 1000 : null });
    toast('Alert showing on every screen');
  };
  $('alClear').onclick = () => { setAlert(null); toast('Alert cleared'); };
  $('alText').addEventListener('keydown', (e) => e.stopPropagation());
  $('alertsBtn').onclick = () => $('alertsDialog').showModal();
  setInterval(() => renderAlert($('liveAlert'), state.live.kind === 'black' ? null : state.alert), 300);

  // ---------- start ----------

  status = await api.outputStatus();
  await refreshDisplays();
  renderStatus();
}
