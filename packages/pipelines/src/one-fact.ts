/** Model-written text puts one fact on a line. " · " between facts reads as one fact, so no stage lets it through. Code-built labels such as source tags keep the dot. */
const JOINER = ' · ';

export const joinsFacts = (text: string): boolean => text.includes(JOINER);

/** The sentence every writer prompt carries; each stage adds how its format splits. */
export const ONE_FACT_RULE = `One fact per line: never put " · " between facts.`;

/** One problem sentence per text that joins facts with " · ", naming where it is and how to split it. */
export function dotProblems(texts: Array<{ where: string; text: string }>, split: string): string[] {
  return texts
    .filter(({ text }) => joinsFacts(text))
    .map(({ where, text }) => `${where} joins facts with " · ": "${text.length > 80 ? `${text.slice(0, 80)}…` : text}". One fact per line; ${split}.`);
}
