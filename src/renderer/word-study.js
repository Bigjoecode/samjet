// Word study tab: Strong's Greek and Hebrew dictionary, searched by the operator
// or opened when the preacher says "the Greek word here is ...".
import { lookupWords, prepareLexicon, spokenWordStudy } from '../shared/lexicon.js';

const STOP = new Set('that this with from unto them they their there which shall have hath were when what will your yours also into upon then than been said says even more over such some only made make every therefore because before after again'.split(' '));

export function initWordStudy(ctx) {
  const { api, $, esc, toast, state } = ctx;
  let lex = null;
  let loading = null;
  let results = [];

  function load() {
    loading ||= api.loadLexicon().then((data) => (lex = prepareLexicon(data)));
    return loading;
  }

  const LANG = { G: 'Greek', H: 'Hebrew' };
  // A word-study slide: the word, its transliteration, and what it means.
  const slideFor = (e) => ({
    kind: 'page',
    layout: 'text',
    title: `${e.l}  ·  ${e.x}`,
    lines: [e.d, `KJV: ${e.k}`, `${LANG[e.id[0]]} · Strong's ${e.id}`].filter((l) => l && !/^KJV: $/.test(l)),
    reference: `Word study ${e.id} ${e.x}`,
    wordStudy: e.id,
  });

  function render() {
    const ol = $('wordResults');
    if (!lex) { ol.innerHTML = '<li class="empty">Loading the dictionary…</li>'; return; }
    if (!results.length) {
      ol.innerHTML = `<li class="empty">${$('wordSearch').value.trim() ? 'No words found. Try another spelling, an English word or a number like G26.' : 'Search a Greek or Hebrew word (agape, chesed), an English word (grace), or a Strong’s number (G26, H430). When the preacher says “the Greek word here is…”, it opens here.'}</li>`;
      return;
    }
    ol.innerHTML = results
      .map((e, i) => `<li data-i="${i}" class="word">
        <div class="item-row"><span class="w-lemma" lang="${e.id[0] === 'G' ? 'grc' : 'he'}">${esc(e.l)}</span><span class="w-xlit">${esc(e.x)}</span><span class="badge">${LANG[e.id[0]]} ${esc(e.id)}</span></div>
        ${e.p ? `<div class="w-pron">say “${esc(e.p)}”</div>` : ''}
        <div class="w-def">${esc(e.d)}</div>
        ${e.k ? `<div class="w-kjv"><b>KJV:</b> ${esc(e.k)}</div>` : ''}
        ${e.v ? `<div class="w-der">${esc(e.v)}</div>` : ''}
        <div class="item-actions"><button class="btn ghost" data-w="queue">+ Queue</button><button class="btn ghost" data-w="live">&#9654; Present</button></div>
      </li>`)
      .join('');
  }

  async function search(q, opts = {}) {
    await load();
    results = lookupWords(lex, q, opts);
    render();
    return results;
  }

  // Words from the verse on screen, ready to look up with one click.
  function renderVerseWords() {
    const box = $('wordChips');
    const live = state.live.kind === 'verse' ? state.live : state.preview?.kind === 'verse' ? state.preview : null;
    if (!live) { box.innerHTML = ''; return; }
    const words = [...new Set(live.verses.map((v) => v.text).join(' ').toLowerCase().match(/[a-z]{4,}/g) || [])].filter((w) => !STOP.has(w) && !/(eth|est)$/.test(w)).slice(0, 14);
    box.innerHTML = `<span class="hint-inline">${esc(live.reference)}:</span>` + words.map((w) => `<button type="button" class="chip" data-word="${esc(w)}">${esc(w)}</button>`).join('');
  }

  $('wordSearch').addEventListener('input', () => {
    clearTimeout(search.t);
    search.t = setTimeout(() => search($('wordSearch').value, { lang: $('wordLang').value || null }), 200);
  });
  $('wordSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('wordLang').onchange = () => search($('wordSearch').value, { lang: $('wordLang').value || null });
  $('wordChips').addEventListener('click', (e) => {
    const w = e.target.closest('[data-word]')?.dataset.word;
    if (!w) return;
    $('wordSearch').value = w;
    // The verse is in English, so find the Greek or Hebrew words translated that way.
    const live = state.live.kind === 'verse' ? state.live : state.preview;
    search(w, { lang: live?.bookIndex >= 39 ? 'G' : 'H' });
  });
  $('wordResults').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    const act = e.target.closest('[data-w]')?.dataset.w;
    if (!li || !act) return;
    const slide = slideFor(results[+li.dataset.i]);
    if (act === 'live') ctx.goLive(slide);
    else ctx.addToQueue(slide);
  });

  /** Called with every final line of the sermon. */
  async function onSpeech(text) {
    const ask = spokenWordStudy(text);
    if (!ask) return;
    const found = await search(ask.word, { lang: ask.lang });
    $('wordSearch').value = ask.word;
    ctx.showPane('words');
    toast(found.length ? `Word study: ${found[0].x} (${found[0].id})` : `The preacher mentioned the ${LANG[ask.lang]} word “${ask.word}”. Not found in Strong's.`);
  }

  load().then(render);
  return { onSpeech, refresh: renderVerseWords };
}
