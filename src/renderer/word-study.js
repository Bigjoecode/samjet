// Word study tab: Strong's Greek and Hebrew dictionary, searched by the operator
// or opened when the preacher says "the Greek word here is ...".
import { lookupWords, prepareLexicon, spokenWordStudy } from '../shared/lexicon.js';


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
  // The verse on screen in the original Greek or Hebrew: each word with its
  // English meaning. Clicking a word opens its Strong's entry.
  const books = new Map();
  let verseWords = [];
  async function renderVerseWords() {
    const box = $('wordChips');
    const live = state.live.kind === 'verse' ? state.live : state.preview?.kind === 'verse' ? state.preview : null;
    if (!live) { box.innerHTML = '<span class="hint-inline">Put a verse in Preview or on screen to see its Greek or Hebrew words here.</span>'; return; }
    if (!books.has(live.bookIndex)) books.set(live.bookIndex, api.loadInterlinear(live.bookIndex).catch(() => ({})));
    const book = await books.get(live.bookIndex);
    const lang = live.bookIndex >= 39 ? 'Greek' : 'Hebrew';
    verseWords = [];
    const rows = [];
    for (let v = live.verseStart; v <= Math.min(live.verseEnd, live.verseStart + 2); v++) {
      const ws = book[`${live.chapter}:${v}`] || [];
      rows.push(`<div class="il-verse">${live.verses.length > 1 ? `<sup>${v}</sup>` : ''}${ws
        .map((w) => {
          verseWords.push(w);
          return `<button type="button" class="il-word" data-iw="${verseWords.length - 1}" title="${esc(w[1])}${w[3] ? ` · Strong's ${lang[0]}${w[3]}` : ''}"><span class="il-orig" lang="${lang === 'Greek' ? 'grc' : 'he'}">${esc(w[0])}</span><span class="il-gloss">${esc(w[2])}</span></button>`;
        })
        .join('')}</div>`);
    }
    box.innerHTML = verseWords.length
      ? `<div class="il-head">${esc(live.reference)} in ${lang}. Click a word for its meaning.</div><div class="il ${lang === 'Hebrew' ? 'rtl' : ''}">${rows.join('')}</div>`
      : `<span class="hint-inline">No ${lang} words found for ${esc(live.reference)}.</span>`;
  }

  $('wordSearch').addEventListener('input', () => {
    clearTimeout(search.t);
    search.t = setTimeout(() => search($('wordSearch').value, { lang: $('wordLang').value || null }), 200);
  });
  $('wordSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('wordLang').onchange = () => search($('wordSearch').value, { lang: $('wordLang').value || null });
  $('wordChips').addEventListener('click', async (e) => {
    const i = e.target.closest('[data-iw]')?.dataset.iw;
    if (i == null) return;
    const w = verseWords[+i];
    const live = state.live.kind === 'verse' ? state.live : state.preview;
    const id = `${live?.bookIndex >= 39 ? 'G' : 'H'}${w[3]}`;
    $('wordChips').querySelectorAll('.il-word').forEach((b) => b.classList.toggle('on', b.dataset.iw === i));
    if (!w[3]) { toast(`“${w[2]}” has no Strong's entry`); return; }
    $('wordSearch').value = id;
    await search(id);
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
