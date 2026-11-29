// The Help guide inside SAM Jet comes from README.md: each "##" section is a
// topic, searchable. Sections for developers are left out. A small Markdown
// reader turns the text into safe HTML (headings, lists, tables, bold, code).

const SKIP = /^(developing|roadmap|releasing a new version|bible translations)\b/i;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** README text -> [{ id, title, text }] (only the parts for church media teams). */
export function guideSections(markdown) {
  const out = [];
  let cur = null;
  for (const line of String(markdown).replace(/\r/g, '').split('\n')) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      cur = { title: h[1].trim(), lines: [] };
      out.push(cur);
    } else if (/^#\s/.test(line)) {
      cur = null;
    } else if (cur) cur.lines.push(line);
  }
  return out
    .filter((s) => !SKIP.test(s.title))
    // A heading inside a skipped section ("### Bible translations") ends the section for the guide.
    .map((s) => {
      const lines = [];
      for (const l of s.lines) {
        const sub = l.match(/^###\s+(.+)$/);
        if (sub && SKIP.test(sub[1])) break;
        lines.push(l);
      }
      return { id: s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), title: s.title, text: lines.join('\n').trim() };
    })
    .filter((s) => s.text);
}

/** Bold, italic, code and links inside a line (links show their words only). */
function inline(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,:;!?]|$)/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
}

/** A section's Markdown -> HTML. */
export function guideHtml(markdown) {
  const lines = String(markdown).split('\n');
  const html = [];
  let list = null; // 'ul' | 'ol'
  let table = null;
  const closeList = () => { if (list) { html.push(`</${list}>`); list = null; } };
  const closeTable = () => { if (table) { html.push(`<table>${table.join('')}</table>`); table = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^\|/.test(line)) {
      closeList();
      if (/^\|[\s-:|]+\|$/.test(line)) continue; // the --- row
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
      table ||= [];
      table.push(`<tr>${cells.map((c) => (table.length ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`);
      continue;
    }
    closeTable();
    if (!line.trim()) { closeList(); continue; }
    if (/^```/.test(line)) continue;
    const h = line.match(/^###\s+(.+)$/);
    if (h) { closeList(); html.push(`<h4>${inline(h[1])}</h4>`); continue; }
    const ul = line.match(/^\s*[-*]\s+(.+)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) { closeList(); html.push(`<${kind}>`); list = kind; }
      html.push(`<li>${inline((ul || ol)[1])}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  closeTable();
  return html.join('');
}

/** Sections that mention every word of the search, best (title matches) first. */
export function searchGuide(sections, query) {
  const words = String(query).toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return sections;
  return sections
    .map((s) => {
      const title = s.title.toLowerCase();
      const body = s.text.toLowerCase();
      if (!words.every((w) => title.includes(w) || body.includes(w))) return null;
      return { ...s, score: words.filter((w) => title.includes(w)).length * 10 + words.reduce((n, w) => n + body.split(w).length - 1, 0) };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
}
