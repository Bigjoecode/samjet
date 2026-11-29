// A small website of the church's published sermon notes, to put online
// anywhere (any web host, Netlify Drop, GitHub Pages). SAM Jet writes the files;
// it does not upload them.
//
//   buildSite({ church, notes }) -> { 'index.html': '...', '<slug>.html': '...', 'style.css': '...' }

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function slug(title, used = new Set()) {
  const base = String(title).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'note';
  let s = base;
  for (let n = 2; used.has(s); n++) s = `${base}-${n}`;
  used.add(s);
  return s;
}

// The Content Studio's format: "# " title, "## " headings, "- " bullets, "> " quotes.
export function noteToHtml(body) {
  let html = '';
  let list = false;
  for (const line of String(body).split('\n')) {
    const li = line.match(/^-\s+(.*)/);
    if (li && !list) { html += '<ul>'; list = true; }
    if (!li && list) { html += '</ul>'; list = false; }
    if (li) html += `<li>${esc(li[1])}</li>`;
    else if (/^# /.test(line)) continue;
    else if (/^## /.test(line)) html += `<h2>${esc(line.slice(3))}</h2>`;
    else if (/^> /.test(line)) html += `<blockquote>${esc(line.slice(2))}</blockquote>`;
    else if (line.trim()) html += `<p>${esc(line)}</p>`;
  }
  return html + (list ? '</ul>' : '');
}

const STYLE = `:root{--bg:#f7f5ef;--card:#fff;--text:#16181d;--muted:#5d6475;--line:#e3e0d6;--accent:#9a6b00;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0a0d14;--card:#141a2d;--text:#e8ebf3;--muted:#8b93ab;--line:#222a42;--accent:#e2b64a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:18px/1.6 Georgia,'Times New Roman',serif}
main{max-width:720px;margin:0 auto;padding:28px 16px 60px}header{font-family:system-ui,'Segoe UI',sans-serif;margin-bottom:24px}
header a{color:var(--muted);text-decoration:none;font-size:15px}h1{font-size:28px;line-height:1.2;margin:6px 0}
h2{font-size:20px;color:var(--accent);margin:28px 0 6px}.date,.kind{color:var(--muted);font:14px system-ui,sans-serif}
ul.notes{list-style:none;padding:0}ul.notes li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 18px;margin:12px 0}
ul.notes a{color:var(--text);font-weight:700;text-decoration:none;font-size:19px}blockquote{margin:16px 0;padding:6px 16px;border-left:3px solid var(--accent);font-style:italic}
footer{margin-top:40px;color:var(--muted);font:13px system-ui,sans-serif}`;

const page = (title, church, inner) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><link rel="stylesheet" href="style.css"></head>
<body><main>${inner}<footer>${esc(church)}</footer></main></body></html>
`;

export function buildSite({ church = 'Our church', notes = [], kinds = {} }) {
  const used = new Set(['index', 'style']);
  const sorted = [...notes].sort((a, b) => b.at - a.at);
  const files = { 'style.css': STYLE };
  const items = sorted.map((n) => {
    const file = `${slug(n.title, used)}.html`;
    const date = new Date(n.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    files[file] = page(`${n.title} · ${church}`, church, `<header><a href="index.html">&larr; ${esc(church)}</a><h1>${esc(n.title)}</h1><div class="date">${esc(kinds[n.kind] || '')} · ${esc(date)}</div></header>${noteToHtml(n.body)}`);
    return `<li><a href="${file}">${esc(n.title)}</a><div class="date">${esc(kinds[n.kind] || '')} · ${esc(date)}</div></li>`;
  });
  files['index.html'] = page(church, church, `<header><h1>${esc(church)}</h1><div class="date">Sermon notes and devotionals</div></header>${items.length ? `<ul class="notes">${items.join('')}</ul>` : '<p>Nothing published yet.</p>'}`);
  return files;
}
