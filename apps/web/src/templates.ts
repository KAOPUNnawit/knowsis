import type { Template } from '@knowsis/pipelines';

// Each template is a folder in prompts/playground/: PROMPT.md, the first message for the coder, and site/, its files.
const prompts = import.meta.glob<string>('../../../prompts/playground/*/PROMPT.md', { query: '?raw', import: 'default', eager: true });
const sites = import.meta.glob<string>('../../../prompts/playground/*/site/**', { query: '?raw', import: 'default' });
const folder = (id: string) => `../../../prompts/playground/${id}/`;

export type TemplateCard = Omit<Template, 'files'>;
const cards: Array<Omit<TemplateCard, 'prompt'>> = [
  { id: 'maze', title: 'PFT labyrinth', blurb: 'A 3D maze for spirometry. At each junction you pick the value to read, then the corridor it sends you down.', libraries: ['three'] },
  { id: 'quiz-show', title: 'Quiz show', blurb: 'Questions against a clock, with a score, a streak and a 50:50. It starts with placeholder questions.', libraries: [] },
  { id: 'flashcards', title: 'Flashcards', blurb: 'Tap-to-flip cards in decks, with shuffle and a known pile. It starts with sample nervous system cards.', libraries: [] },
  { id: 'escape-room', title: 'Escape room', blurb: 'Search the room, solve a puzzle for each key and open the door. It starts with placeholder puzzles.', libraries: [] },
];

export const TEMPLATES: TemplateCard[] = cards.map((card) => ({ ...card, prompt: prompts[`${folder(card.id)}PROMPT.md`]! }));

/** The template's files, read only when the person opens it. */
export async function loadTemplate(card: TemplateCard): Promise<Template> {
  const prefix = `${folder(card.id)}site/`;
  const files = await Promise.all(
    Object.entries(sites)
      .filter(([path]) => path.startsWith(prefix))
      .map(async ([path, read]) => [path.slice(prefix.length), await read()] as const),
  );
  return { ...card, files: Object.fromEntries(files) };
}
