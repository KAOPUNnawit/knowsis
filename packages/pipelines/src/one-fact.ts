/** Model-written text puts one fact on a line. " · " between facts reads as one fact, so no stage lets it through. Code-built labels such as source tags keep the dot. */
const JOINER = ' · ';

export const joinsFacts = (text: string): boolean => text.includes(JOINER);

/** What every problem from `dotProblems` says, so a stage can tell a dot problem from the rest of its problems. */
export const JOINS_FACTS = `joins facts with "${JOINER}"`;

/** The form that passes, so a writer refused for a spaced dot in a formula or a unit knows what to write instead (#330). */
const NOTATION = 'Write a product or a compound unit with × or an unspaced dot, as in "HR × SV" or "mg·kg⁻¹".';

/** The sentences every writer prompt carries; each stage adds how its format splits. */
export const ONE_FACT_RULE = `One fact per line: never put " · " between facts. ${NOTATION}`;

/** One problem sentence per text that joins facts with " · ", naming where it is, how to split it and the form that passes. */
export function dotProblems(texts: Array<{ where: string; text: string }>, split: string): string[] {
  return texts
    .filter(({ text }) => joinsFacts(text))
    .map(({ where, text }) => `${where} ${JOINS_FACTS}: "${text.length > 80 ? `${text.slice(0, 80)}…` : text}". One fact per line; ${split}. ${NOTATION}`);
}
