// Service report: a summary of a service for the pastor and the church records:
// the order of service with timings, speakers, scriptures, songs (with CCLI
// numbers), slides, videos, music, sermon quotes and what came in from phones.
import { buildReport, dayKey, plural, reportHtml, reportText } from '../shared/service-report.js';

export function initReport(ctx) {
  const { api, $, esc, toast, state } = ctx;
  let report = null;

  const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayName = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const church = () => state.settings.churchName || 'Salvation Gospel Mission International';

  async function open() {
    const days = await api.report.days();
    const today = dayKey();
    if (!days.includes(today)) days.unshift(today);
    $('reportDay').innerHTML = days.map((d) => `<option value="${d}">${d === today ? 'Today, ' : ''}${esc(dayName(d))}</option>`).join('');
    $('reportDialog').showModal();
    await show(today);
  }

  async function show(day) {
    $('reportDay').value = day;
    report = buildReport(await api.report.load(day), { requests: ctx.inbox() || [], day });
    const r = report;
    const sec = (title, items, fmt) => (items.length ? `<section><h3>${esc(title)} <small>${items.length}</small></h3><ul>${items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul></section>` : '');
    const q = r.requests;
    const empty = !r.timeline.length && !r.parts.length && !r.attendance;
    $('reportBody').innerHTML = empty
      ? '<p class="empty">Nothing went on screen this day. The report fills in by itself as you run a service.</p>'
      : `<div class="report-stats">
          <div><b>${r.start ? `${time(r.start)}–${time(r.end)}` : '–'}</b>on screen</div>
          <div><b>${r.scriptures.length}</b>scriptures</div>
          <div><b>${r.attendance ? r.attendance.total : '–'}</b>in church</div>
          <div><b>${r.songs.length}</b>songs</div>
          <div><b>${r.listeningMinutes ? `${r.listeningMinutes} min` : '–'}</b>live listening</div>
        </div>
        ${r.attendance ? `<section><h3>Attendance <small>${r.attendance.total}</small></h3><p>Men ${r.attendance.men} · Women ${r.attendance.women} · Children ${r.attendance.children}</p>
          ${r.attendance.firstTimers.length ? `<p><b>First timers (${r.attendance.firstTimers.length}):</b> ${r.attendance.firstTimers.map((f) => esc(f.name) + (f.from ? ` <span class="hint-inline">${esc(f.from)}</span>` : '')).join(', ')}</p>
          <button type="button" id="welcomeSlide" class="btn gold small">Welcome them on screen</button>` : ''}</section>` : ''}
        ${r.parts.length ? `<section><h3>Order of service</h3><table class="report-parts"><tr><th>Started</th><th>Part</th><th>Planned</th><th>Took</th></tr>${r.parts.map((p) => `<tr><td>${time(p.at)}</td><td>${esc(p.label)}</td><td>${p.planned ? `${p.planned} min` : ''}</td><td class="${p.actual != null && p.planned && p.actual > p.planned + 2 ? 'over' : ''}">${p.actual != null ? `${p.actual} min` : ''}</td></tr>`).join('')}</table></section>` : ''}
        <div class="report-cols">
          ${sec('Speakers', r.speakers, (s) => `${esc(s.name)}${s.role ? ` <span class="hint-inline">${esc(s.role)}</span>` : ''}`)}
          ${sec('Scriptures', r.scriptures, (s) => `${esc(s.reference)} <span class="hint-inline">${esc(s.translation)}</span>`)}
          ${sec('Songs', r.songs, (s) => `${esc(s.title)}${s.ccli ? ` <span class="hint-inline">CCLI ${esc(s.ccli)}</span>` : ''}`)}
          ${sec('Slides', r.decks, (d) => esc(d.title))}
          ${sec('Videos and pictures', r.media, (m) => esc(m.label))}
          ${sec('Background music', r.music, (m) => esc(m.label))}
          ${sec('Quotes from the sermon', r.quotes, (x) => `“${esc(x.text)}”`)}
        </div>
        ${q.prayer + q.question + q.testimony ? `<p class="hint">From members’ phones: ${plural(q.prayer, 'prayer request')}, ${plural(q.question, 'question')}, ${q.testimony === 1 ? '1 testimony' : `${q.testimony} testimonies`} (see the Inbox).</p>` : ''}`;
    for (const id of ['reportCopy', 'reportPdf', 'reportDelete']) $(id).disabled = empty;
    if ($('welcomeSlide')) $('welcomeSlide').onclick = () => { ctx.welcome(r.attendance.firstTimers); $('reportDialog').close(); };
    $('reportDelete').textContent = 'Delete this day';
  }

  $('reportBtn').onclick = open;
  $('reportDay').onchange = (e) => show(e.target.value);
  $('reportCopy').onclick = async () => {
    if (!report) return;
    await navigator.clipboard.writeText(reportText(report, church())).catch(() => {});
    toast('Copied the report. Paste it into WhatsApp, email or the church records.');
  };
  $('reportPdf').onclick = async () => {
    if (!report) return;
    if (await api.studio.exportPdf(`Service report ${report.day}`, reportHtml(report, church()))) toast('Saved the report as a PDF');
  };
  $('reportDelete').onclick = async () => {
    if ($('reportDelete').textContent !== 'Click again to delete') { $('reportDelete').textContent = 'Click again to delete'; return; }
    await api.report.remove($('reportDay').value);
    toast('Deleted that day’s log');
    await show($('reportDay').value);
  };
}
