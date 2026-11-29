// Outputs, Themes and Alerts windows, and the output status under On screen.
import { BUILT_IN, SHOWS, findTheme, normalizeTheme, outputsFrom } from '../shared/themes.js';
import { getPassage } from '../shared/bible.js';
import { renderSlide } from './slide.js';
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
    await ctx.applySettings({ outputs: list, theme: list[0]?.themeId || 'full' });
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
          <td><select data-f="themeId">${themeOpts}</select></td>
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
    });
  }

  $('outputRows').addEventListener('change', async (e) => {
    const field = e.target.dataset.f;
    const tr = e.target.closest('tr');
    if (!field || !tr) return;
    const list = outputs();
    const o = list[+tr.dataset.i];
    if (field === 'displayId') o.displayId = e.target.value === 'auto' ? null : e.target.value === 'none' ? 'none' : +e.target.value;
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
    $('outputsDialog').showModal();
  };
  $('fontScale').oninput = (e) => ctx.applySettings({ fontScale: +e.target.value });

  // ---------- themes window ----------

  let themeId = null;
  let sample = 'verse';
  const SAMPLES = {
    verse: () => (state.bible ? getPassage(state.bible, { bookIndex: 42, chapter: 3, verseStart: 16, verseEnd: 16 }) : { kind: 'blank' }),
    lyrics: () => ({ kind: 'lyrics', index: 1, lines: ['Lift your voice and sing it louder', 'Mercy falls like summer rain', 'Every heart that hears it rises', 'Nothing ever stays the same'] }),
    page: () => ({ kind: 'page', layout: 'points', title: 'He leads the way', lines: ['He goes before us', 'He knows the road ahead', 'He never leaves the weak behind'] }),
  };

  function renderThemes() {
    const list = themes();
    if (!list.some((t) => t.id === themeId)) themeId = outputs()[0]?.themeId || 'full';
    const usedBy = (id) => outputs().filter((o) => o.themeId === id).map((o) => o.name);
    $('themeList').innerHTML = list
      .map((t) => `<li data-id="${esc(t.id)}" class="${t.id === themeId ? 'selected' : ''}"><div class="item-row"><span class="item-ref">${esc(t.name)}</span>${t.builtIn ? '<span class="badge">Built-in</span>' : ''}</div><div class="item-text">${esc(usedBy(t.id).join(', ') || 'Not used')}</div></li>`)
      .join('');
    const t = findTheme(state.settings.themes, themeId);
    const builtIn = BUILT_IN.some((b) => b.id === themeId);
    $('themeForm').classList.toggle('locked', builtIn);
    $('themeLocked').hidden = !builtIn;
    $('themeDelete').disabled = builtIn;
    $('thName').value = t.name;
    $('thLayout').value = t.layout;
    $('thBg').value = t.background.type;
    $('thBgColor').value = t.background.color;
    $('thBgColor2').value = t.background.color2;
    $('thBgColor2Label').hidden = t.background.type !== 'gradient';
    $('thBgImageLabel').hidden = t.background.type !== 'image';
    $('thBgColours').hidden = t.background.type === 'transparent';
    $('thFont').value = t.font;
    $('thText').value = t.textColor;
    $('thAccent').value = t.accentColor;
    $('thScale').value = t.textScale;
    $('thLeft').checked = t.align === 'left';
    $('thShadow').checked = t.shadow;
    $('thBox').checked = t.box;
    drawThemePreview();
  }
  function drawThemePreview() {
    const t = findTheme(state.settings.themes, themeId);
    renderSlide($('themePreview'), SAMPLES[sample](), { ...state.settings, look: t });
    // Show a checkerboard behind a transparent theme, like OBS would show video.
    $('themePreview').style.backgroundImage = t.background.type === 'transparent' ? 'repeating-conic-gradient(#2a3150 0 25%, #1a1f33 0 50%)' : '';
    $('themePreview').style.backgroundSize = t.background.type === 'transparent' ? '24px 24px' : '';
  }

  let themeSave;
  function editTheme(fn) {
    const saved = [...(state.settings.themes || [])];
    const i = saved.findIndex((t) => t.id === themeId);
    if (i < 0) return;
    const t = normalizeTheme(saved[i]);
    fn(t);
    saved[i] = t;
    state.settings = { ...state.settings, themes: saved };
    renderThemes();
    clearTimeout(themeSave);
    themeSave = setTimeout(() => ctx.applySettings({ themes: saved }), 250);
  }
  const bind = (id, fn, evt = 'input') => $(id).addEventListener(evt, (e) => editTheme((t) => fn(t, e.target)));
  bind('thName', (t, el) => (t.name = el.value.trim() || 'My theme'));
  bind('thLayout', (t, el) => (t.layout = el.value), 'change');
  bind('thBg', (t, el) => (t.background.type = el.value), 'change');
  bind('thBgColor', (t, el) => (t.background.color = el.value));
  bind('thBgColor2', (t, el) => (t.background.color2 = el.value));
  bind('thFont', (t, el) => (t.font = el.value), 'change');
  bind('thText', (t, el) => (t.textColor = el.value));
  bind('thAccent', (t, el) => (t.accentColor = el.value));
  bind('thScale', (t, el) => (t.textScale = +el.value));
  bind('thLeft', (t, el) => (t.align = el.checked ? 'left' : 'center'), 'change');
  bind('thShadow', (t, el) => (t.shadow = el.checked), 'change');
  bind('thBox', (t, el) => (t.box = el.checked), 'change');
  $('thName').addEventListener('keydown', (e) => e.stopPropagation());
  $('thBgImage').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const url = await shrink(file);
    editTheme((t) => { t.background.type = 'image'; t.background.image = url; });
  };

  $('themeList').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (li) { themeId = li.dataset.id; renderThemes(); }
  });
  document.querySelectorAll('[data-sample]').forEach((b) =>
    b.addEventListener('click', () => {
      sample = b.dataset.sample;
      document.querySelectorAll('[data-sample]').forEach((x) => x.classList.toggle('active', x === b));
      drawThemePreview();
    })
  );
  $('themeCopy').onclick = async () => {
    const base = findTheme(state.settings.themes, themeId);
    const copy = { ...base, background: { ...base.background }, id: `t${Date.now().toString(36)}`, name: `${base.name.replace(/ \(.*\)$/, '')} copy`, builtIn: false };
    delete copy.builtIn;
    themeId = copy.id;
    await ctx.applySettings({ themes: [...(state.settings.themes || []), copy] });
    renderThemes();
    $('thName').select();
  };
  $('themeDelete').onclick = async () => {
    if (BUILT_IN.some((b) => b.id === themeId)) return;
    if ($('themeDelete').textContent !== 'Click again to delete') {
      $('themeDelete').textContent = 'Click again to delete';
      setTimeout(() => ($('themeDelete').textContent = 'Delete'), 3000);
      return;
    }
    $('themeDelete').textContent = 'Delete';
    const list = outputs().map((o) => (o.themeId === themeId ? { ...o, themeId: 'full' } : o));
    await ctx.applySettings({ themes: (state.settings.themes || []).filter((t) => t.id !== themeId), outputs: list, theme: list[0].themeId });
    themeId = null;
    renderThemes();
  };
  $('themesBtn').onclick = () => {
    themeId = outputs()[0]?.themeId || 'full';
    renderThemes();
    $('themesDialog').showModal();
  };

  async function shrink(file, max = 1920) {
    const url = URL.createObjectURL(file);
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    return c.toDataURL('image/jpeg', 0.85);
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
