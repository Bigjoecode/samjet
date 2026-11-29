// Slides the media team makes every week: announcements pasted from the bulletin
// or a WhatsApp message, the week's celebrants, and one-click quick slides.
// Pages are deck pages: { layout, title, lines }.

const MAX_LINES = 6;

/** WhatsApp and bulletin formatting off: *bold*, _italic_, ~strike~, bullets and numbers. */
function plain(line) {
  return line
    .replace(/^\s*(?:[-–•*▪●◦>](?=\s)|[•▪●◦]|\d{1,2}[.)](?=\s)|\(\d{1,2}\)|[a-z][.)](?=\s))\s*/i, '')
    .replace(/(^|\s)[*_~]+(\S[^*_~]*?\S|\S)[*_~]+(?=\s|[.,!?:;]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}
const isItemStart = (line) => /^\s*(?:[-–•*▪●◦]|\d{1,2}[.)]|\(\d{1,2}\))\s+/.test(line);

/**
 * Pasted announcements -> one page each. Items are separated by blank lines, or
 * each bullet / numbered line starts one. A short first line (or the words
 * before a colon) becomes the title.
 */
export function announcementsFromText(text) {
  const raw = String(text || '').replace(/\r/g, '').split('\n');
  const items = [];
  let cur = [];
  const flush = () => { if (cur.length) items.push(cur); cur = []; };
  for (const line of raw) {
    if (!line.trim()) { flush(); continue; }
    if (isItemStart(line) && cur.length) flush();
    cur.push(line);
  }
  flush();
  // A heading such as "ANNOUNCEMENTS" or "This week:" on its own is not an announcement.
  const pages = [];
  for (const item of items) {
    const lines = item.map(plain).filter(Boolean);
    if (!lines.length) continue;
    if (lines.length === 1 && /^(church\s+)?(announcements?|notices?|this week|news)\b[\s:!.]*$/i.test(lines[0])) continue;
    let title = lines[0];
    let rest = lines.slice(1);
    const colon = title.match(/^([^:]{3,60}):\s*(.+)$/);
    if (colon && !/^\d/.test(colon[2]) || colon && rest.length === 0) {
      title = colon[1].trim();
      rest = [colon[2].trim(), ...rest];
    } else if (title.length > 70) {
      // One long sentence: break it into lines, no title.
      rest = [title, ...rest];
      title = '';
    }
    // Long lines are split at sentence ends so they fit.
    const body = rest.flatMap((l) => (l.length > 90 ? l.split(/(?<=[.!?])\s+/) : [l])).slice(0, MAX_LINES);
    pages.push({ layout: 'text', title: title.slice(0, 120), lines: body });
  }
  return pages;
}

/** "Ada Obi", "Mr & Mrs Bakare", one per line or separated by commas. */
const names = (text) => [...new Set(String(text || '').split(/\n|,|;/).map((n) => plain(n)).filter((n) => n.length > 1))];

/** Birthday and wedding-anniversary celebrants -> pages of up to 8 names each. */
export function celebrationPages({ birthdays = '', anniversaries = '' } = {}) {
  const pages = [];
  const add = (title, list) => {
    for (let i = 0; i < list.length; i += 8) {
      pages.push({ layout: 'text', title, lines: list.slice(i, i + 8) });
    }
  };
  add('Happy Birthday', names(birthdays));
  add('Happy Wedding Anniversary', names(anniversaries));
  return pages;
}

/** Messages a media team puts up often; the church can change the list. */
export const DEFAULT_QUICK = [
  { id: 'welcome', title: 'Welcome', text: 'You are welcome to the house of God' },
  { id: 'seated', title: 'Please be seated', text: '' },
  { id: 'phones', title: 'Please switch off your phones', text: 'or put them on silent' },
  { id: 'offering', title: 'Offering time', text: 'God loves a cheerful giver. 2 Corinthians 9:7' },
  { id: 'prayer', title: 'Let us pray', text: '' },
  { id: 'altar', title: 'Altar call', text: 'Come as you are' },
  { id: 'firsttimers', title: 'First timers, please stand', text: 'We are glad you are here' },
  { id: 'grace', title: 'The Grace', text: 'The grace of our Lord Jesus Christ, the love of God, and the fellowship of the Holy Spirit be with us all. Amen.' },
];

/** A quick slide as a page to put on screen. */
export function quickSlide(q) {
  return { kind: 'page', layout: 'text', title: q.title, lines: q.text ? [q.text] : [], reference: q.title, quick: q.id };
}
