import type { Answer, Gateway, Part, PdfPage } from '@knowsis/ai';
import { z } from 'zod';
import { type LectureSource, NO_SUCH_PAGES, hasPages } from '../handout/source.ts';
import { ONE_FACT_RULE, dotProblems } from '../one-fact.ts';

/** Step 0 of the deck prompt: one section per lecture and one per lab, each a run of one file's pages. */
export const SectionPlan = z.object({
  sections: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Z]$/),
        short: z.string().min(1),
        title: z.string().min(1),
        kind: z.enum(['Lecture', 'Lab']),
        blurb: z.string().min(1),
        /** The id of the file the section comes from. */
        source: z.string().min(1),
        from: z.number().int(),
        to: z.number().int(),
      }),
    )
    .min(1),
});
export type SectionPlan = z.infer<typeof SectionPlan>;
export type Section = SectionPlan['sections'][number];

/** The section rules as code. Returns each broken rule as a sentence the planner can act on; empty means the plan holds. */
export function checkSectionPlan(plan: SectionPlan, sources: LectureSource[]): string[] {
  const problems: string[] = [];
  const ids = plan.sections.map((s) => s.id);
  const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (repeated.length) problems.push(`Section ids repeat (${[...new Set(repeated)].join(', ')}). Give each section its own letter.`);
  for (const s of plan.sections) {
    const source = sources.find((f) => f.id === s.source);
    const who = `section ${s.id} ("${s.short}")`;
    if (!source) {
      problems.push(`${who} names the file ${s.source}, which is not one of the files.`);
      continue;
    }
    if (s.from > s.to) problems.push(`${who} runs backwards, from page ${s.from} to ${s.to}.`);
    if (s.from < 1 || s.to > source.pageCount) problems.push(`${who} covers pages ${s.from}–${s.to}, but ${source.name} has ${source.pageCount} pages.`);
    const overlap = plan.sections.find((o) => o !== s && o.source === s.source && o.from <= s.to && s.from <= o.to);
    if (overlap && ids.indexOf(overlap.id) > ids.indexOf(s.id)) problems.push(`${who} and section ${overlap.id} share pages of ${source.name}.`);
  }
  // The short name and the title are names; the blurb is a line the student reads.
  problems.push(...dotProblems(plan.sections.map((s) => ({ where: `section ${s.id} ("${s.short}"): the blurb`, text: s.blurb })), 'write it as one line, with ", " between the things it covers'));
  for (const source of sources) {
    if (!plan.sections.some((s) => s.source === source.id)) problems.push(`No section covers ${source.name}. Build from every file.`);
  }
  return problems;
}

const SYSTEM = `You plan a question-first peer-tutoring deck from course materials: lecture handouts and lab manuals or lab sheets.
Use only the attached files. Accuracy outranks coverage.

Split the scope into sections: one per lecture and one per lab. A file usually holds one lecture or one lab; split a file only when it clearly holds several. For each section give:
- id: one capital letter, unique, in the order of the files (for example R, F, T).
- short: a short name of one to three words; title: the section's full title; kind: Lecture or Lab; blurb: one line on what it covers. ${ONE_FACT_RULE}
- source: the id of the file it comes from; from and to: the run of PDF pages it covers, counting that file's first page as 1.
Leave out nothing examinable.`;

/** Step 0: the planner Role returns the section plan; code checks it and sends broken rules back, at most twice. A plan that still names a file or pages that are not there stops the Stage. */
export async function planSections(
  gateway: Gateway,
  input: { sources: LectureSource[]; pdf: (sourceId: string) => Promise<Uint8Array>; image: (sourceId: string, page: number) => Promise<Uint8Array> },
): Promise<{ plan: SectionPlan; problems: string[]; answers: Answer<SectionPlan>[] }> {
  const base: Part[] = [];
  for (const source of input.sources) {
    const pages: PdfPage[] = [];
    for (const p of source.pages) pages.push({ page: p.page, text: p.text, image: await input.image(source.id, p.page) });
    base.push({ type: 'text', text: `File ${source.id}: "${source.name}", ${source.pageCount} pages.` });
    base.push({ type: 'pdf', data: await input.pdf(source.id), name: source.name, pages });
  }
  const answers: Answer<SectionPlan>[] = [];
  let plan: SectionPlan | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const repair: Part[] = plan
      ? [{ type: 'text', text: `Your last plan broke these rules:\n- ${problems.join('\n- ')}\n\nYour last plan:\n${JSON.stringify(plan)}\n\nReturn the whole corrected plan.` }]
      : [{ type: 'text', text: 'Return the section plan.' }];
    const answer = await gateway.generate({ role: 'planner', task: 'deck.plan', schema: SectionPlan, system: SYSTEM, content: [...base, ...repair] });
    answers.push(answer);
    plan = answer.data;
    problems = checkSectionPlan(plan, input.sources);
    if (problems.length === 0) break;
  }
  if (!plan!.sections.every((s) => hasPages(input.sources.find((f) => f.id === s.source), s.from, s.to))) throw new Error(NO_SUCH_PAGES);
  const unique = uniqueIds(plan!);
  return { plan: unique, problems: unique === plan ? problems : checkSectionPlan(unique, input.sources), answers };
}

/** A section letter still repeated after the repairs moves to the first letter no section uses, so each id names one section. */
function uniqueIds(plan: SectionPlan): SectionPlan {
  const taken = new Set(plan.sections.map((s) => s.id));
  const seen = new Set<string>();
  let renamed = false;
  const sections = plan.sections.map((s) => {
    const free = seen.has(s.id) ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !taken.has(l)) : undefined;
    seen.add(s.id);
    if (!free) return s;
    taken.add(free);
    renamed = true;
    return { ...s, id: free };
  });
  return renamed ? { ...plan, sections } : plan;
}
