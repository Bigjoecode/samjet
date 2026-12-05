// Practice with a recording: play one of the pastor's messages into SAM Jet as if
// he were preaching, mark what it detects right or wrong, add what it missed, and
// keep the session to check again after every update (no audio, no cost).
import { Transcriber } from './transcriber.js';
import { recheck, tuningReport, tuningSummary } from '../shared/tuning.js';
import { findReferences, pendingContext } from '../shared/reference-parser.js';

export function initPractice(ctx) {
  const { api, $, esc, toast, state } = ctx;
  let session = null; // the practice running now
  let audio = null;
  let audioCtx = null;
  let viewing = null; // the session open in the tuning window
  let early = []; // detections made before their line was finished

  const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const save = () => session && api.practice.save(session);

  // ---------- playing a recording into live listening ----------

  async function start(file) {
    if (!state.settings.deepgramKey) { toast('Add your Deepgram API key in Settings first: practice listens the same way as on Sunday.'); return; }
    if (state.transcriber && !state.transcriber.stopped) state.transcriber.stop();
    stop(false);
    audio = new Audio(URL.createObjectURL(file));
    audio.preservesPitch = true;
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaElementSource(audio);
    const dest = audioCtx.createMediaStreamDestination();
    source.connect(dest); // what SAM Jet hears
    const speakers = audioCtx.createGain();
    speakers.gain.value = $('prHear').checked ? 1 : 0;
    source.connect(speakers).connect(audioCtx.destination); // what the room hears
    session = { id: `pr${Date.now().toString(36)}`, name: file.name.replace(/\.[^.]+$/, ''), startedAt: Date.now(), version: ctx.version, lines: [] };
    $('practiceBar').hidden = false;
    $('prName').textContent = session.name;
    $('prHear').onchange = () => { speakers.gain.value = $('prHear').checked ? 1 : 0; };
    audio.playbackRate = +$('prSpeed').value || 1;
    audio.ontimeupdate = () => { $('prTime').textContent = `${fmt(audio.currentTime)} / ${Number.isFinite(audio.duration) ? fmt(audio.duration) : '–:––'}`; };
    audio.onended = () => setTimeout(() => stop(true), 3000); // let the last words come back
    state.transcriber = new Transcriber({ apiKey: state.settings.deepgramKey, stream: dest.stream, keyterms: state.settings.listenWords || [], onText: ctx.onText, onStatus: ctx.onStatus, check: api.deepgramCheck });
    try {
      await state.transcriber.start();
      await audio.play();
      $('prPause').textContent = 'Pause';
      toast('Practice: SAM Jet is listening to the recording. Mark each detection ✓ or ✗, and add verses it missed on the transcript lines.');
    } catch (err) {
      toast(`Couldn't play that recording: ${err.message}`);
      stop(false);
    }
  }

  function stop(finished) {
    if (audio) { audio.pause(); URL.revokeObjectURL(audio.src); audio = null; }
    if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
    if (state.transcriber && !state.transcriber.stopped && state.transcriber.givenStream) state.transcriber.stop();
    $('practiceBar').hidden = true;
    if (session) {
      save();
      if (finished) toast(`Practice finished: ${tuningSummary(session).found} detections. Open Tuning to mark them and get the report.`);
      const done = session;
      session = null;
      if (finished) openTuning(done.id);
    }
  }

  $('prFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) start(f); };
  $('prPause').onclick = () => {
    if (!audio) return;
    if (audio.paused) { audio.play(); $('prPause').textContent = 'Pause'; } else { audio.pause(); $('prPause').textContent = 'Play'; }
  };
  $('prSpeed').onchange = (e) => { if (audio) audio.playbackRate = +e.target.value; };
  $('prStop').onclick = () => stop(true);
  $('prTune').onclick = () => openTuning(session?.id);

  // ---------- what the operator screen tells us while practising ----------

  /** A final line was heard: returns its number in the session (or null when not practising). */
  function onLine(text) {
    if (!session) return null;
    session.lines.push({ t: audio ? Math.round(audio.currentTime) : null, text, found: [], missed: [] });
    const line = session.lines.length - 1;
    for (const e of early) { session.lines[line].found.push(e.found); Object.assign(e.tag, { line, i: session.lines[line].found.length - 1 }); }
    early = [];
    save();
    return line;
  }
  /** Something was detected: returns a tag for marking it right or wrong. */
  function onDetection(reference, ref) {
    if (!session) return null;
    const kind = ref.kind === 'quote' ? 'quote' : ref.kind === 'story' ? 'story' : 'spoken';
    if (ref.interim) {
      // Found while the words were still coming in: it goes with the line when it is finished.
      const tag = { id: session.id, line: -1, i: -1 };
      early.push({ tag, found: { ref: reference, kind, confidence: ref.confidence, mark: null, early: true } });
      return tag;
    }
    if (!session.lines.length) return null;
    const line = session.lines.length - 1;
    session.lines[line].found.push({ ref: reference, kind, confidence: ref.confidence, mark: null });
    save();
    return { id: session.id, line, i: session.lines[line].found.length - 1 };
  }
  function mark(tag, value) {
    const s = session?.id === tag.id ? session : viewing?.id === tag.id ? viewing : null;
    const f = s?.lines[tag.line]?.found[tag.i];
    if (!f) return;
    f.mark = f.mark === value ? null : value;
    api.practice.save(s);
  }
  function addMissed(line, text) {
    const ref = findReferences(text, { mode: 'search', counts: state.counts })[0];
    if (!ref) { toast(`“${text}” isn't a reference SAM Jet recognises, e.g. Psalm 119:8`); return null; }
    const s = session;
    if (!s?.lines[line]) return null;
    if (!s.lines[line].missed.includes(ref.label)) s.lines[line].missed.push(ref.label);
    save();
    return ref.label;
  }

  // ---------- the tuning window ----------

  async function openTuning(id) {
    const list = await api.practice.list();
    $('tuneSessions').innerHTML = list.length
      ? list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} · ${new Date(s.startedAt).toLocaleDateString()}</option>`).join('')
      : '<option value="">No practice sessions yet</option>';
    $('tuningDialog').showModal();
    const pick = id && list.some((s) => s.id === id) ? id : list[0]?.id;
    if (pick) { $('tuneSessions').value = pick; await show(pick); } else { viewing = null; $('tuneBody').innerHTML = '<p class="empty">Press <b>Practise with a recording</b> under the transcript and choose one of the pastor’s messages (MP3, M4A, WAV or a video).</p>'; $('tuneSummary').textContent = ''; }
  }
  async function show(id) {
    viewing = session?.id === id ? session : await api.practice.load(id);
    draw();
  }
  function draw(check = null) {
    if (!viewing) return;
    const s = tuningSummary(viewing);
    $('tuneSummary').textContent = `${s.lines} lines · ${s.found} detections: ${s.right} ✓ right, ${s.wrong} ✗ wrong, ${s.unmarked} not marked · ${s.missed} missed${s.caught != null ? ` · caught ${s.caught}%` : ''}${check ? ` · checked again with this version: ${check.nowFound} missed verse${check.nowFound === 1 ? '' : 's'} now found, ${check.stillMissed} still missed, ${check.stillWrong} wrong still showing` : ''}`;
    const byLine = new Map((check?.results || []).map((r) => [r.line, r]));
    $('tuneBody').innerHTML = viewing.lines.map((l, i) => {
      const c = byLine.get(i);
      const found = l.found.map((f, j) => `<span class="tune-chip ${f.mark || ''}">${esc(f.ref)} <small>${f.kind} ${f.confidence}%</small><button type="button" data-mark="right" data-line="${i}" data-i="${j}" title="Right">✓</button><button type="button" data-mark="wrong" data-line="${i}" data-i="${j}" title="Wrong">✗</button></span>`).join('');
      const missed = l.missed.map((m) => `<span class="tune-chip missed">missed: ${esc(m)}${c?.fixed.includes(m) ? ' <b>now found ✓</b>' : ''}<button type="button" data-unmiss="${i}" data-ref="${esc(m)}" title="Remove">×</button></span>`).join('');
      return `<li><time>${l.t != null ? fmt(l.t) : ''}</time><div><p>${esc(l.text)}</p><div class="tune-chips">${found}${missed}<form class="tune-miss" data-line="${i}"><input placeholder="Missed a verse? e.g. Psalm 119:8" /></form></div></div></li>`;
    }).join('') || '<li class="empty">No words were heard in this session.</li>';
  }
  $('tuneSessions').onchange = (e) => show(e.target.value);
  $('tuneBody').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !viewing) return;
    if (b.dataset.mark) {
      const f = viewing.lines[+b.dataset.line].found[+b.dataset.i];
      f.mark = f.mark === b.dataset.mark ? null : b.dataset.mark;
    } else if (b.dataset.unmiss) {
      const l = viewing.lines[+b.dataset.unmiss];
      l.missed = l.missed.filter((m) => m !== b.dataset.ref);
    }
    api.practice.save(viewing);
    draw();
  });
  $('tuneBody').addEventListener('keydown', (e) => e.stopPropagation());
  $('tuneBody').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target.closest('form.tune-miss');
    const text = form?.querySelector('input').value.trim();
    if (!form || !text || !viewing) return;
    const ref = findReferences(text, { mode: 'search', counts: state.counts })[0];
    if (!ref) return toast(`“${text}” isn't a reference SAM Jet recognises, e.g. Psalm 119:8`);
    const l = viewing.lines[+form.dataset.line];
    if (!l.missed.includes(ref.label)) l.missed.push(ref.label);
    api.practice.save(viewing);
    draw();
  });
  // Run detection again on the saved words, with this version (no audio, no cost).
  $('tuneCheck').onclick = () => {
    if (!viewing) return;
    const detect = (text, before) => {
      const pending = before.length ? pendingContext(before.at(-1), { counts: state.counts }) : null;
      return findReferences(text, { mode: 'transcript', counts: state.counts, lastRef: pending || undefined }).map((r) => r.label);
    };
    draw(recheck(viewing, detect));
  };
  $('tuneCopy').onclick = async () => { if (viewing) { await api.copyText(tuningReport(viewing)); toast('Copied the tuning report. Paste it to the SAM Jet team.'); } };
  $('tuneSave').onclick = async () => { if (viewing && (await api.practice.exportReport(viewing.name, tuningReport(viewing)))) toast('Saved the tuning report'); };
  $('tuneDelete').onclick = async () => {
    if (!viewing) return;
    if ($('tuneDelete').textContent !== 'Click again to delete') { $('tuneDelete').textContent = 'Click again to delete'; setTimeout(() => ($('tuneDelete').textContent = 'Delete session'), 3000); return; }
    $('tuneDelete').textContent = 'Delete session';
    await api.practice.remove(viewing.id);
    openTuning();
  };
  $('tuneOpen').onclick = () => openTuning(session?.id);

  return { active: () => !!session, onLine, onDetection, mark, addMissed, openTuning };
}
