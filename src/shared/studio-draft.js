// Drafts made without AI, for when no Anthropic API key is set: the sermon's
// verses and strongest lines, laid out for each kind of content, ready to edit.
import { suggestExcerpts } from './excerpts.js';

export function draftWithoutAI({ kind, transcriptLines, scriptures = [], title = '', church = '', days = 5, date = new Date() }) {
  const lines = suggestExcerpts(transcriptLines, { limit: 8 });
  const when = date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const heading = title || 'Sunday message';
  const refs = scriptures.map((s) => s.reference);
  const verse = (s) => `${s.reference}: “${s.text}”`;
  const out = [];

  if (kind === 'sermon-note') {
    out.push(`# ${heading}`, `${when}`, '');
    if (scriptures.length) out.push('## Scriptures', ...scriptures.map((s) => `- ${verse(s)}`), '');
    out.push('## Key points', ...(lines.length ? lines.slice(0, 5).map((l) => `- ${l}`) : ['- [Add the main points]']), '');
    out.push('## Response', '- [What the preacher asked us to do this week]', '', '## Prayer', '[Closing prayer]');
  } else if (kind === 'devotional') {
    out.push(`# ${heading}: a ${days}-day devotional`, '');
    for (let d = 0; d < days; d++) {
      const s = scriptures[d % Math.max(1, scriptures.length)];
      const thought = lines[d % Math.max(1, lines.length)];
      out.push(`## Day ${d + 1}`, s ? `Read: ${s.reference}` : 'Read: [Scripture]', '', thought ? `From Sunday's message: “${thought}”` : '[Reflection]', '', 'Reflect: [Question]', '', 'Pray: [Prayer]', '');
    }
  } else if (kind === 'newsletter') {
    out.push(`# ${heading}`, '', `On ${when} we heard a message${refs.length ? ` from ${refs.slice(0, 3).join(', ')}` : ''}.`, '');
    if (lines[0]) out.push(`“${lines[0]}”`, '');
    out.push('[Summary of the message]', '', '## This week', '[Add announcements here]');
  } else if (kind === 'tract') {
    out.push(`# ${lines[0] || heading}`, '', ...(scriptures.slice(0, 3).map(verse)), '', '[The good news in plain words]', '', `## Come and visit`, `${church || '[Church name]'}`, '[Service times]', '[Address]');
  } else {
    out.push(`# ${heading}`, '[One-sentence summary]', '');
    if (lines[0]) out.push(`> ${lines[0]}`, '');
    out.push('[Article]', '', ...(refs.length ? ['## Scriptures', ...refs.map((r) => `- ${r}`)] : []));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
