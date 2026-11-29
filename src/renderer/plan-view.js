// Service plan: Sunday's order of service built once (songs, scriptures, decks,
// other parts and reminders, each with a length), then run with one button.
// Starting an item puts it on screen and starts the Timer for that part.
import { findReferences, formatReference } from '../shared/reference-parser.js';
import { getPassage } from '../shared/bible.js';
import { newTimer, startPart } from '../shared/timer.js';

const TYPES = { song: 'Song', scripture: 'Scripture', deck: 'Slides', media: 'Picture, video or music', part: 'Part (timer only)', note: 'Reminder (not shown)' };

export function initPlan(ctx) {
  const { api, $, esc, toast, state } = ctx;
  let plan = state.settings.plan || [];
  let current = -1;
  const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  const save = () => ctx.applySettings({ plan });
  const label = (it) => {
    if (it.type === 'song') return ctx.songs()?.find((s) => s.id === it.ref)?.title || 'Song (removed)';
    if (it.type === 'deck') return ctx.decks()?.find((d) => d.id === it.ref)?.title || 'Deck (removed)';
    if (it.type === 'media') return ctx.media()?.find((m) => m.id === it.ref)?.label || 'Picture or video (removed)';
    if (it.type === 'scripture' && !it.title) {
      const ref = findReferences(it.ref || '', { mode: 'search', counts: state.counts })[0];
      if (ref) return formatReference(ref);
    }
    return it.title || it.ref || TYPES[it.type];
  };

  function render() {
    $('planList').innerHTML = plan.length
      ? plan.map((it, i) => `<li data-i="${i}" class="${i === current ? 'current' : ''}">
          <span class="sl-num">${i + 1}</span>
          <div class="plan-item"><b>${esc(label(it))}</b><small>${TYPES[it.type]}${it.minutes ? ` · ${it.minutes} min` : ''}${it.note ? ` · ${esc(it.note)}` : ''}</small></div>
          <button type="button" class="icon-btn" data-p="go" title="Start this item">&#9654;</button>
          <button type="button" class="icon-btn" data-p="up" title="Move up">&uarr;</button>
          <button type="button" class="icon-btn" data-p="down" title="Move down">&darr;</button>
          <button type="button" class="icon-btn" data-p="remove" title="Remove">&times;</button></li>`).join('')
      : '<li class="empty">No plan yet. Add Sunday’s items below in order: songs, scriptures, slides, and parts like the offering or announcements.</li>';
    $('planNextBtn').hidden = !plan.length;
    const next = plan[current + 1];
    $('planNextBtn').textContent = next ? `Next: ${label(next)} ›` : 'End of the plan';
    $('planNextBtn').disabled = !next;
    // The phone remote shows the plan and can start any item.
    api.sendPlan?.({ current, items: plan.map((it) => ({ label: label(it), type: TYPES[it.type], kind: it.type, minutes: it.minutes || 0 })) });
  }

  // Fills the "add" form for the chosen type.
  function renderAddForm() {
    const type = $('planType').value;
    let field = '';
    if (type === 'song') field = `<select id="planRef">${(ctx.songs() || []).filter((s) => !s.draft).sort((a, b) => a.title.localeCompare(b.title)).map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join('')}</select>`;
    else if (type === 'deck') field = `<select id="planRef">${(ctx.decks() || []).map((d) => `<option value="${d.id}">${esc(d.title)}</option>`).join('')}</select>`;
    else if (type === 'media') field = `<select id="planRef">${(ctx.media() || []).map((m) => `<option value="${m.id}">${esc(m.label)}</option>`).join('')}</select>`;
    else if (type === 'scripture') field = '<input id="planRef" placeholder="John 3:16, ps 23" />';
    else field = `<input id="planRef" placeholder="${type === 'note' ? 'e.g. Call ushers forward' : 'e.g. Offering, Announcements'}" />`;
    $('planRefBox').innerHTML = field;
    $('planRef').addEventListener('keydown', (e) => e.stopPropagation());
  }

  $('planType').onchange = renderAddForm;
  $('planAdd').onclick = () => {
    const type = $('planType').value;
    const value = $('planRef')?.value.trim();
    if (!value) return toast(type === 'song' ? 'Add songs to the library first' : type === 'deck' ? 'Make a deck first' : type === 'media' ? 'Add pictures or videos in the Media tab first' : 'Type what this item is');
    if (type === 'scripture' && !findReferences(value, { mode: 'search', counts: state.counts })[0]) return toast('That is not a reference SAM Jet recognises, e.g. John 3:16');
    const minutes = Math.max(0, Math.round(+$('planMinutes').value || 0));
    const it = { id: newId(), type, minutes };
    if (type === 'song' || type === 'deck' || type === 'media') it.ref = value;
    else if (type === 'scripture') { it.ref = value; it.title = formatReference(findReferences(value, { mode: 'search', counts: state.counts })[0]); }
    else it.title = value;
    plan.push(it);
    save();
    render();
    $('planRef').value = '';
  };

  function start(i) {
    const it = plan[i];
    if (!it) return;
    current = i;
    if (it.type !== 'note') ctx.logEntry?.({ kind: 'plan', label: label(it), minutes: it.minutes || 0, planId: it.id });
    if (it.minutes) ctx.setTimer(startPart(newTimer([{ name: label(it), seconds: it.minutes * 60 }]), 0, Date.now()));
    if (it.type === 'song') { ctx.showTab('songs'); ctx.presentSong(it.ref); }
    else if (it.type === 'deck') { ctx.showTab('slides'); ctx.presentDeck(it.ref); }
    else if (it.type === 'media') { ctx.showTab('media'); ctx.presentMedia(it.ref); }
    else if (it.type === 'scripture') {
      const ref = findReferences(it.ref, { mode: 'search', counts: state.counts })[0];
      const p = ref && getPassage(state.bible, ref.verseStart ? ref : { ...ref, verseStart: 1, verseEnd: 1 });
      if (p) { ctx.showTab('scriptures'); ctx.goLive(p); }
    } else if (it.type === 'part') ctx.goLive({ kind: 'blank' });
    if (it.type === 'note') toast(`Reminder: ${it.title}`);
    else toast(`Now: ${label(it)}`);
    render();
  }

  $('planList').addEventListener('click', (e) => {
    const act = e.target.closest('[data-p]')?.dataset.p;
    const li = e.target.closest('li[data-i]');
    if (!act || !li) return;
    const i = +li.dataset.i;
    if (act === 'go') return start(i);
    if (act === 'remove') { plan.splice(i, 1); if (current >= i) current--; }
    if (act === 'up' && i > 0) [plan[i - 1], plan[i]] = [plan[i], plan[i - 1]];
    if (act === 'down' && i < plan.length - 1) [plan[i + 1], plan[i]] = [plan[i], plan[i + 1]];
    save();
    render();
  });
  $('planNextBtn').onclick = () => start(current + 1);
  $('planClear').onclick = () => {
    if ($('planClear').textContent !== 'Click again to clear') { $('planClear').textContent = 'Click again to clear'; return; }
    $('planClear').textContent = 'Clear plan';
    plan = [];
    current = -1;
    save();
    render();
  };
  $('planRestart').onclick = () => { current = -1; render(); toast('The plan starts again from the top'); };
  // Saved plans: Sunday service, midweek service, night vigil... Loading one copies it into today's plan.
  let saved = state.settings.savedPlans || [];
  function renderSaved() {
    $('savedPlans').innerHTML = saved.length ? saved.map((p) => `<option value="${p.id}">${esc(p.name)} (${p.items.length} items)</option>`).join('') : '<option value="">No saved plans yet</option>';
    $('planLoad').disabled = $('planDelete').disabled = !saved.length;
  }
  $('planSaveAs').onclick = () => {
    if (!plan.length) return toast('Add some items to the plan first');
    $('planSaveRow').hidden = false;
    $('planName').value = saved.find((p) => p.id === $('savedPlans').value)?.name || '';
    $('planName').focus();
  };
  $('planName').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); $('planSaveOk').click(); } });
  $('planSaveOk').onclick = () => {
    const name = $('planName').value.trim();
    if (!name) return toast('Give the plan a name, e.g. Sunday service');
    const items = plan.map((it) => ({ ...it, id: newId() }));
    const same = saved.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (same) same.items = items;
    else saved.push({ id: newId(), name, items });
    ctx.applySettings({ savedPlans: saved });
    $('planSaveRow').hidden = true;
    renderSaved();
    $('savedPlans').value = (same || saved.at(-1)).id;
    toast(same ? `Updated the saved plan “${name}”` : `Saved “${name}”. Choose it here next time.`);
  };
  $('planLoad').onclick = () => {
    const p = saved.find((x) => x.id === $('savedPlans').value);
    if (!p) return;
    plan = p.items.map((it) => ({ ...it, id: newId() }));
    current = -1;
    save();
    render();
    toast(`Using “${p.name}”. Change anything for today; the saved plan stays as it was.`);
  };
  $('planDelete').onclick = () => {
    const p = saved.find((x) => x.id === $('savedPlans').value);
    if (!p) return;
    if ($('planDelete').textContent !== 'Click again to delete') { $('planDelete').textContent = 'Click again to delete'; setTimeout(() => ($('planDelete').textContent = 'Delete'), 3000); return; }
    $('planDelete').textContent = 'Delete';
    saved = saved.filter((x) => x !== p);
    ctx.applySettings({ savedPlans: saved });
    renderSaved();
    toast(`Deleted the saved plan “${p.name}”`);
  };

  $('planBtn').onclick = () => { renderAddForm(); render(); renderSaved(); $('planSaveRow').hidden = true; $('planDialog').showModal(); };

  render();
  return { start, next: () => start(current + 1), render };
}
