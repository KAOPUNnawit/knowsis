import type { HandoutDoc, ItemView, Section } from '../handout/render.ts';

// The Anki deck of a handout, in the card format of Anki-AI-Prompt-Med-School (prompts/anki/PROMPT.md): one cloze note
// per topic keyed by its slides, one cloze number per section, and the summary pages as the [sum, ...] layer. Every
// word comes from the handout's own data: tape targets become the clozes, and the m.), x.), [USMLE] and drama-list
// lines become the back. Nothing is written by a model here.

export interface AnkiNote {
  key: string;
  /** The front: key, lecture name, bold title, then each section with its clozes. */
  text: string;
  /** The back, the prompt's Extra field: citation, annotation lines, board and episode paragraphs, slide images. */
  extra: string;
  tags: string[];
}

export interface AnkiDeck {
  notes: AnkiNote[];
  /** The slide images the notes show, by PDF page, named as the prompt names them. Empty in text-only mode. */
  media: Array<{ page: number; filename: string }>;
}

// A field is HTML inside a semicolon-separated, double-quoted line: a semicolon or double quote would end it early,
// and a bare angle bracket would start a tag, so these become look-alike characters.
const field = (text: string) => text.trim().replace(/;/g, ',').replace(/"/g, '”').replace(/</g, '＜').replace(/>/g, '＞');
const pad = (n: string) => n.padStart(3, '0');

/** The prompt's media prefix: the first letter of each word, or the first four letters when that gives fewer than three. */
export function mediaPrefix(lecture: string): string {
  const words = lecture.toLowerCase().split(/\s+/).filter(Boolean);
  const initials = words.map((w) => w.replace(/[^a-z0-9]/g, '')[0] ?? '').join('');
  return `${initials.length >= 3 ? initials : (words[0] ?? 'deck').replace(/[^a-z0-9]/g, '').slice(0, 4)}-`;
}

function slideNumber(doc: HandoutDoc, page: number): string {
  const label = doc.numbering.labels[String(page)] ?? String(page);
  return /^\d+$/.test(label) ? label : String(page);
}

/** The key's slide run, higher number first so a range sorts right after the slides it covers: [013-012]. */
function run(doc: HandoutDoc, from: number, to: number): string {
  const a = pad(slideNumber(doc, from));
  const b = pad(slideNumber(doc, to));
  return a === b ? a : `${b}-${a}`;
}

/** Each section's tape targets share one cloze number; a section without targets takes none, so no number is skipped. */
function front(key: string, lecture: string, title: string, sections: Section[]): string {
  let group = 0;
  const body = sections.map((section) => {
    const lines = section.bullets.map((b) => field(b.contrast ? `${b.text} ${b.contrast}` : b.text));
    const number = lines.some((l) => l.includes('[[')) ? ++group : 0;
    const clozed = lines.map((l) => `- ${l.replace(/\[\[(.+?)\]\]/g, (_, target: string) => `{{c${number}::<u>${target}</u>}}`)}`);
    return `<b>${field(section.heading)}</b><br><br>${clozed.join('<br><br>')}`;
  });
  return `${key} ${lecture}:<br><b>${field(title)}</b><br><br>${body.join('<br><br>')}<br>`;
}

const back = (blocks: Array<string | false | null | undefined>) => `<font color='#55aaff'>${blocks.filter(Boolean).join('<br><br>')}</font>`;

function quizLine(item: ItemView): string {
  const at = item.options && /^[A-H]$/.test(item.answer) ? 'ABCDEFGH'.indexOf(item.answer) : -1;
  const answer = at >= 0 && item.options?.[at] ? `${item.answer}. ${item.options[at]}` : item.answer;
  // The handout's summary items already open with Quiz: or Think:, as the prompt writes them.
  const stem = /^(quiz|think)\s*:/i.test(item.stem.trim()) ? item.stem : `Quiz: ${item.stem}`;
  return `${field(stem)} --> ${field(answer)}`;
}

export function ankiDeck(doc: HandoutDoc, options: { images?: boolean } = {}): AnkiDeck {
  const lecture = field(doc.title);
  const prefix = mediaPrefix(doc.title);
  const tag = doc.title.toLowerCase().replace(/[^a-z0-9]/g, '') || 'knowsis';
  const word = doc.numbering.source === 'slides' ? 'slides' : 'pages';
  const cite = (from: number, to: number) => `${lecture} lecture, ${word} ${slideNumber(doc, from)}${to === from ? '' : `–${slideNumber(doc, to)}`}`;
  const media: AnkiDeck['media'] = [];

  const notes: AnkiNote[] = doc.topics.map((topic) => {
    const key = `[${run(doc, topic.from, topic.to)}${topic.usmle ? '|USMLE' : ''}]`;
    const pages = options.images ? topic.slides : [];
    const files = pages.map((page) => `${prefix}${pad(slideNumber(doc, page))}.jpg`);
    pages.forEach((page, i) => media.push({ page, filename: files[i]! }));
    const notesLines = [
      topic.mnemonic && `m.) ${field(topic.mnemonic.replace(/^m\.\)\s*/, ''))}`,
      topic.lookalike && `x.) ${field(topic.lookalike.replace(/^x\.\)\s*/, ''))}`,
    ].filter(Boolean);
    const hook = topic.hook;
    return {
      key,
      text: front(key, lecture, topic.title, topic.sections),
      extra: back([
        cite(topic.from, topic.to),
        notesLines.length > 0 && notesLines.join('<br>'),
        topic.usmle && `[USMLE] ${field(topic.usmle.replace(/^\[USMLE\]\s*/, ''))}`,
        hook && `[${field(hook.show).toUpperCase()}, ss${hook.season}, ep${hook.episode}] ${field(hook.title)}: ${field(hook.summary)}`,
        files.length > 0 && files.map((f) => `<img src='${f}'>`).join(''),
      ]),
      tags: [tag],
    };
  });

  for (const summary of doc.summaries) {
    const key = `[sum, ${run(doc, summary.from, summary.to)}]`;
    notes.push({
      key,
      text: front(key, lecture, summary.title, summary.sections),
      extra: back([cite(summary.from, summary.to), summary.items.slice(0, 3).map(quizLine).join('<br>')]),
      tags: [tag, 'summary'],
    });
  }
  return { notes, media };
}

/** The file the prompt's Path A imports: one line per note, "Text";"Extra";"Tags", slide notes first, summaries last. */
export const ankiFile = (deck: AnkiDeck) => `${deck.notes.map((n) => `"${n.text}";"${n.extra}";"${n.tags.join(' ')}"`).join('\n')}\n`;
