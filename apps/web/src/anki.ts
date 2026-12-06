import type { AnkiDeck } from '@knowsis/engines';
import { base64 } from './files.ts';

// AnkiConnect is the add-on's HTTP server inside the running Anki app (prompts/anki/PROMPT.md, stage 3.3).
const ANKI_CONNECT = 'http://127.0.0.1:8765';
export const ANKI_CONNECT_CODE = '2055492159';

export class AnkiUnreachable extends Error {}

async function anki<T>(action: string, params?: object): Promise<T> {
  let response: Response;
  try {
    // A text body keeps this a simple request, so the browser sends no preflight AnkiConnect would have to answer.
    response = await fetch(ANKI_CONNECT, { method: 'POST', body: JSON.stringify({ action, version: 6, ...(params ? { params } : {}) }) });
  } catch {
    throw new AnkiUnreachable(
      `Anki did not answer. Open Anki with the AnkiConnect add-on (code ${ANKI_CONNECT_CODE}). If it is open, add ${location.origin} to AnkiConnect's webCorsOriginList (Tools, Add-ons, AnkiConnect, Config) and restart Anki.`,
    );
  }
  const { result, error } = (await response.json()) as { result: T; error: string | null };
  if (error) throw new Error(`AnkiConnect said: ${error}`);
  return result;
}

/**
 * Adds the deck's notes to an Anki deck through AnkiConnect, with their slide images, as the Anki prompt's stage 3.3
 * does: read the Cloze note type's field names, store the images, add the notes without duplicates, then flag the
 * summary notes turquoise. Resolves with how many notes went in and the keys of the ones Anki refused.
 */
export async function sendToAnki(
  deckName: string,
  deck: AnkiDeck,
  image: (page: number) => Promise<Uint8Array>,
  onStep: (text: string) => void,
): Promise<{ added: number; refused: string[] }> {
  onStep('Looking for Anki…');
  await anki('version');
  const [front, back] = await anki<string[]>('modelFieldNames', { modelName: 'Cloze' });
  if (!front || !back) throw new Error('The Cloze note type in Anki needs its two fields, Text and Back Extra.');
  await anki('createDeck', { deck: deckName });
  for (const [i, file] of deck.media.entries()) {
    onStep(`Copying slide ${i + 1} of ${deck.media.length} into Anki…`);
    await anki('storeMediaFile', { filename: file.filename, data: base64(await image(file.page)) });
  }
  onStep('Adding the notes…');
  const ids = await anki<Array<number | null>>('addNotes', {
    notes: deck.notes.map((n) => ({
      deckName,
      modelName: 'Cloze',
      fields: { [front]: n.text, [back]: n.extra },
      tags: n.tags,
      options: { allowDuplicate: false, duplicateScope: 'deck' },
    })),
  });
  const cards = await anki<number[]>('findCards', { query: `deck:"${deckName.replace(/"/g, '')}" tag:summary` });
  for (const card of cards) await anki('setSpecificValueOfCard', { card, keys: ['flags'], newValues: [6] });
  return { added: ids.filter((id) => id !== null).length, refused: deck.notes.filter((_, i) => ids[i] === null).map((n) => n.key) };
}

