import type { Answer, Gateway } from '@knowsis/ai';
import { z } from 'zod';
import { ONE_FACT_RULE } from '../one-fact.ts';

/** One row of data/dramas/episodes.tsv. */
export const DramaRow = z.object({
  id: z.string(),
  show: z.string(),
  season: z.number().int(),
  episode: z.number().int(),
  title: z.string(),
  topic: z.string(),
  case: z.string(),
  summary: z.string(),
  link: z.string(),
});
export type DramaRow = z.infer<typeof DramaRow>;

export function parseDramas(tsv: string): DramaRow[] {
  const [head, ...lines] = tsv.trim().split(/\r?\n/);
  const columns = head!.split('\t');
  const at = (cells: string[], name: string) => cells[columns.indexOf(name)]?.trim() ?? '';
  return lines
    .map((line) => line.split('\t'))
    .map((cells) => {
      const show = at(cells, 'show');
      const season = Number(at(cells, 'season'));
      const episode = Number(at(cells, 'episode'));
      return {
        id: `${show} S${season}E${episode}`,
        show,
        season,
        episode,
        title: at(cells, 'title'),
        topic: at(cells, 'topic'),
        case: at(cells, 'case'),
        summary: at(cells, 'summary'),
        link: at(cells, 'link'),
      };
    })
    .filter((row) => row.show && row.topic && Number.isFinite(row.season) && Number.isFinite(row.episode));
}

const normalise = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9ก-๙]+/g, ' ').trim();

/** The terms a row's topic names: "Acute intermittent porphyria; lead poisoning (Mark)" gives two terms. */
function terms(row: DramaRow): string[] {
  return row.topic
    .replace(/\([^)]*\)/g, ' ')
    .split(/[;,/]| and | leading to /i)
    .map(normalise)
    .filter((t) => t.length >= 5);
}

/**
 * Candidate rows per topic: a row qualifies only when a term from its topic column appears in that topic's own text
 * (its pages and the bullets written for it). A shared word is not enough; the whole term must appear.
 */
export function hookCandidates(rows: DramaRow[], topicTexts: string[]): DramaRow[][] {
  const texts = topicTexts.map((t) => ` ${normalise(t)} `);
  return texts.map((text) => rows.filter((row) => terms(row).some((term) => text.includes(` ${term} `))));
}

export const HookPicks = z.object({
  hooks: z.array(z.object({ topic: z.number().int(), episode: z.string().min(1), summary: z.string().min(1) })),
});
export type HookPick = z.infer<typeof HookPicks>['hooks'][number];
export const PlacedHook = HookPicks.shape.hooks.element.extend({ row: DramaRow });
export type PlacedHook = z.infer<typeof PlacedHook>;

const SYSTEM = `You add "Netflix-based learning" lines to a lecture handout: a medical drama episode about the same disease as the page.
Use only the candidate episodes given for each topic, by their exact episode id. Never use an episode from memory.
Use an episode only when its topic names the disease, condition, organism, cell type or process that the page teaches, or what its mechanism directly produces. A shared word is not a match; read the case and summary to confirm. Prefer an episode where the condition is the main patient's final diagnosis.
At most one episode per topic, and each episode once in the whole handout. Most topics have none, and that is correct.
For each episode you use, write one short sentence of 15 to 30 words from the episode's summary and case: name the patient or characters, the clinical situation or dilemma, and how it connects to the disease. Never add a plot point the summary does not state. ${ONE_FACT_RULE}`;

/** Picks at most one Hook per topic from the candidates, then keeps only picks that match a candidate row exactly. */
export async function pickHooks(
  gateway: Gateway,
  input: { titles: string[]; candidates: DramaRow[][] },
): Promise<{ hooks: PlacedHook[]; answers: Answer<z.infer<typeof HookPicks>>[] }> {
  const offered = input.candidates.map((rows, i) => ({ topic: i + 1, rows })).filter((t) => t.rows.length > 0);
  if (offered.length === 0) return { hooks: [], answers: [] };
  const text = offered
    .map(
      (t) =>
        `Topic ${t.topic}: ${input.titles[t.topic - 1]}\n${t.rows
          .map((r) => `- episode id "${r.id}" · ${r.title} · topic: ${r.topic} · case: ${r.case} · summary: ${r.summary}`)
          .join('\n')}`,
    )
    .join('\n\n');
  const answer = await gateway.generate({
    role: 'writer',
    task: 'handout.hooks',
    schema: HookPicks,
    system: SYSTEM,
    content: [{ type: 'text', text: `${text}\n\nReturn the episodes you use, with the topic number, the episode id and the sentence.` }],
  });
  const used = new Set<string>();
  const placed = new Set<number>();
  const hooks: PlacedHook[] = [];
  for (const pick of answer.data.hooks) {
    const row = input.candidates[pick.topic - 1]?.find((r) => r.id === pick.episode.trim());
    const words = pick.summary.trim().split(/\s+/).length;
    if (!row || used.has(row.id) || placed.has(pick.topic) || words < 8 || words > 40) continue;
    used.add(row.id);
    placed.add(pick.topic);
    hooks.push({ ...pick, summary: pick.summary.trim(), row });
  }
  return { hooks, answers: [answer] };
}
