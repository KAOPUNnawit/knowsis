import { readFileSync } from 'node:fs';
import { checkReply, newWorkspace } from '@knowsis/pipelines';
import { describe, expect, it } from 'vitest';
import { TEMPLATES, loadTemplate } from './templates.ts';

const provenance = readFileSync(new URL('../../../prompts/PROVENANCE.md', import.meta.url), 'utf8');

describe('the Playground gallery', () => {
  it('offers a 3D maze, a quiz show, flashcards and an escape room', () => {
    expect(TEMPLATES.map((card) => card.id)).toEqual(['maze', 'quiz-show', 'flashcards', 'escape-room']);
  });

  for (const card of TEMPLATES) {
    describe(card.title, () => {
      it('holds files that follow every rule for a site, so the coder can keep changing them', async () => {
        const { files, libraries } = await loadTemplate(card);
        expect(Object.keys(files)).toContain('index.html');
        const write = Object.entries(files).map(([path, content]) => ({ path, content }));
        expect(checkReply(newWorkspace('t', card.title), { write, remove: [], libraries, summary: card.blurb })).toEqual([]);
        for (const [path, text] of Object.entries(files)) expect(text, path).not.toMatch(/fonts\.(?:googleapis|gstatic)|cdn\.|unpkg|jsdelivr/);
      });

      it('opens with a message that keeps the coder to the person’s notes and ends where the notes go', () => {
        expect(card.prompt).toMatch(/\bnever make up\b|\bonly\b/i);
        expect(card.prompt).toMatch(/My notes:\n\n$/);
      });

      it('is named in the provenance file', () => {
        expect(provenance).toContain(`playground/${card.id}`);
      });
    });
  }
});
