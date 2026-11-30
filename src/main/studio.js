// Content Studio: turns a saved sermon transcript into sermon notes, a
// newsletter article, a devotional, a tract or a church publication, using
// Claude through the Anthropic API. Runs in the main process so the API key
// never reaches a page.
import Anthropic from '@anthropic-ai/sdk';

export const KINDS = {
  'sermon-note': 'Sermon note',
  newsletter: 'Newsletter',
  devotional: 'Daily devotional',
  tract: 'Tract material',
  publication: 'Church publication',
};

const SYSTEM = `You write church content for a congregation's media team, based on a sermon that was preached at their church.

Ground everything in the sermon transcript you are given:
- Keep to what the preacher actually taught. Do not invent stories, statistics, testimonies or quotes, and never attribute words to the preacher that are not in the transcript.
- When you quote the preacher, copy the sentence from the transcript. Light tidying of speech (removing "um", repeated words) is fine.
- Quote Bible verses only from the verse texts provided with the request. For any other verse, give the reference without quoting it.
- The transcript comes from speech recognition, so expect misheard words; use the meaning, not the mistakes.
- Write in clear, warm English that suits a church setting, matching the style of English the preacher uses.

Format: plain text. Use a line starting with "# " for the title, "## " for section headings and "- " for bullet points. No other markdown, no tables, no emoji. Where the church must fill something in (service times, contact details, names), write it in square brackets, for example [Service times].`;

const INSTRUCTIONS = {
  'sermon-note': () => `Write organised sermon notes a church member could read after the service.
Include: a title; the main scripture(s); the big idea in one sentence; the main points (usually 3 to 6), each with a short explanation and the scriptures the preacher used for it; two to four key quotes from the preacher; the response or application the preacher called for; a short closing prayer.`,
  newsletter: () => `Write a newsletter article about this sermon for church members, including those who missed the service.
Include: a headline; an opening that draws the reader in; a summary of the message in about 300 to 400 words; the main scripture references; one short quote from the preacher; an encouraging close with a practical step for the week; then a short "## This week" section with [Add announcements here].`,
  devotional: (o) => `Write a ${o.days}-day devotional that helps people keep reflecting on this sermon through the week.
For each day write: "## Day N: <title>"; a "Read:" line with one scripture reference (from those preached, or closely related to the sermon's theme); a reflection of 120 to 180 words that builds on one idea from the sermon; one reflection question; and a short prayer. Make the days build on each other rather than repeat.`,
  tract: (o) => `Write an evangelistic tract for someone who does not go to church, built on the message of this sermon.
Use a short, inviting title, short sections with headings, and plain everyday language without church jargon. Explain the good news simply, using the scriptures from the sermon. End with an invitation to visit ${o.church || '[church name]'} with [Service times] and [Address], and a simple prayer the reader could pray.`,
  publication: () => `Write a feature article for the church's magazine or bulletin, based on this sermon.
Include: a title; a one-sentence standfirst; 500 to 700 words under two to four "## " subheadings; one pull quote from the preacher on its own line starting with "> ". Write for a reader who wants to go deeper into the message.`,
};

export function buildPrompt({ kind, transcript, scriptures = [], title = '', church = '', days = 5 }) {
  const verses = scriptures.length
    ? scriptures.map((s) => `${s.reference} (${s.translation}): ${s.text}`).join('\n')
    : 'None were detected.';
  return `${INSTRUCTIONS[kind]({ days, church })}

${title ? `Sermon title or theme: ${title}\n` : ''}${church ? `Church: ${church}\n` : ''}
Bible verses the preacher used, with their text:
<verses>
${verses}
</verses>

The sermon transcript:
<transcript>
${transcript}
</transcript>`;
}

function friendlyError(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'Anthropic refused the API key. Check it in Settings.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'This Anthropic API key is not allowed to use that model.';
  if (err instanceof Anthropic.RateLimitError) return 'Anthropic is busy or the account has reached its limit. Try again in a minute.';
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic. Check the internet connection.';
  if (err instanceof Anthropic.APIUserAbortError) return 'Stopped.';
  if (err instanceof Anthropic.APIError) return `Anthropic returned an error (${err.status}): ${err.message}`;
  return err.message || String(err);
}

const jobs = new Map();

/**
 * Writes one piece of content, sending the text as it arrives through onText.
 * Resolves with { text, stopped } or rejects with a message fit to show.
 */
export async function generate({ jobId, apiKey, request, onText }) {
  const client = new Anthropic({ apiKey });
  // Server-side fallback: if the model declines, the API retries on a fallback model in the same call.
  const stream = client.beta.messages.stream({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: buildPrompt(request) }],
  });
  jobs.set(jobId, stream);
  stream.on('text', (delta) => onText(delta));
  try {
    const message = await stream.finalMessage();
    if (message.stop_reason === 'refusal') throw new Error('Claude declined to write this. Try another transcript or type.');
    const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    return { text, cutOff: message.stop_reason === 'max_tokens' };
  } catch (err) {
    throw new Error(friendlyError(err));
  } finally {
    jobs.delete(jobId);
  }
}

// ---------- live translation of the sermon ----------

/** One passage of what the preacher said, translated for members' phones and subtitles. */
export async function translateLive({ apiKey, text, language }) {
  const client = new Anthropic({ apiKey });
  try {
    const message = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      // If the model declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' }, // short and quick: people are reading along live
      system: `You translate a church sermon live, a sentence or two at a time, for members to read on their phones and as subtitles.
Translate the text into ${language}. Keep the preacher's meaning and tone, simple and natural for church members. Keep Bible references (e.g. John 3:16) and names as they are.
The text comes from speech recognition and may have small mistakes; translate what was clearly meant. Reply with the translation only.`,
      messages: [{ role: 'user', content: String(text).slice(0, 2000) }],
    });
    if (message.stop_reason === 'refusal') return '';
    return message.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  } catch (err) {
    throw new Error(friendlyError(err));
  }
}

// ---------- Bible stories and allusions while listening ----------

const STORY_SCHEMA = {
  type: 'object',
  properties: {
    passages: {
      type: 'array',
      items: {
        type: 'object',
        properties: { reference: { type: 'string' }, why: { type: 'string' }, confidence: { type: 'integer' } },
        required: ['reference', 'why', 'confidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['passages'],
  additionalProperties: false,
};

/**
 * The passages a preacher is talking about without naming them: a Bible story,
 * an event, a parable or a teaching retold in their own words.
 */
export async function findAllusions({ apiKey, text, recent = [], context = '' }) {
  const client = new Anthropic({ apiKey });
  try {
    const message = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      // If the model declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: STORY_SCHEMA } },
      system: `You help a church media team during a live sermon. You get the latest words of the sermon from speech recognition (it can mishear words).
Name the Bible passages the preacher is clearly talking about without giving a reference: a Bible story or event, what a Bible person did, a parable, or a verse or teaching retold in their own words. Preachers sometimes retell a story loosely or get a detail wrong; give the passage they mean (for example, "Moses killed an Israelite" means Exodus 2:11-12, where Moses killed an Egyptian).
Use standard references such as "Exodus 2:11-12", short ranges, only the 66 books of the Protestant canon. In "why", say in a few words what the preacher said that points to it.
Confidence is 0-100: how sure you are the preacher means this passage. Only include passages at 50 or above. When the words are not about a particular passage, return no passages; that is the usual case.
A single word or image ("bitterness", "water", "light", "the sheep") is not a story: the words must tell what happened or who did it. If the preacher is reading or explaining a passage he has named (it is in the media team's list), words from it are that passage, not a different story.`,
      messages: [{ role: 'user', content: `Already on the media team's list, leave these out: ${recent.slice(0, 12).join('; ') || 'none'}\n\n${context ? `Said just before (for context only):\n${String(context).slice(-1500)}\n\n` : ''}The latest words of the sermon (name passages for these):\n${String(text).slice(0, 3000)}` }],
    });
    if (message.stop_reason === 'refusal') return [];
    const out = JSON.parse(message.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
    return (out.passages || []).slice(0, 4).map((p) => ({ reference: String(p.reference || ''), why: String(p.why || '').slice(0, 200), confidence: Math.max(0, Math.min(100, Math.round(+p.confidence || 0))) }));
  } catch (err) {
    if (err instanceof SyntaxError) return [];
    throw new Error(friendlyError(err));
  }
}

// ---------- verses on a topic ----------

const TOPIC_SYSTEM = `You help a church media team find Bible passages on a topic during a service or while preparing one.
Give the passages a preacher would most likely turn to for the topic, best first. Prefer well-known passages and short ranges (one to about six verses).
Use standard English book names and chapter:verse references, for example "Romans 8:28" or "Psalm 23:1-4". Only the 66 books of the Protestant canon.
For each passage, say in one short sentence why it fits the topic. Do not quote the verse text: the church's own Bible shows it.`;

const TOPIC_SCHEMA = {
  type: 'object',
  properties: {
    passages: {
      type: 'array',
      items: {
        type: 'object',
        properties: { reference: { type: 'string' }, why: { type: 'string' } },
        required: ['reference', 'why'],
        additionalProperties: false,
      },
    },
  },
  required: ['passages'],
  additionalProperties: false,
};

/** Bible passages on a topic ("faith in hard times"): [{ reference, why }]. */
export async function findVerses({ apiKey, topic, count = 10 }) {
  const client = new Anthropic({ apiKey });
  try {
    const message = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      // If the model declines, the API retries on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      // A quick lookup: low effort keeps it fast; the answer comes back as JSON.
      output_config: { effort: 'low', format: { type: 'json_schema', schema: TOPIC_SCHEMA } },
      system: TOPIC_SYSTEM,
      messages: [{ role: 'user', content: `Topic: ${String(topic).slice(0, 300)}
Give up to ${count} passages.` }],
    });
    if (message.stop_reason === 'refusal') throw new Error('Claude declined this topic. Try other words.');
    const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const passages = JSON.parse(text).passages;
    return Array.isArray(passages) ? passages.slice(0, 20).map((p) => ({ reference: String(p.reference || ''), why: String(p.why || '') })) : [];
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error('The answer could not be read. Try again.');
    throw new Error(friendlyError(err));
  }
}

export function cancel(jobId) {
  jobs.get(jobId)?.abort();
}
