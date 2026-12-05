import { describe, expect, it } from 'vitest';
import type { HandoutDoc } from '../handout/render.ts';
import { questionBank } from './question-bank.ts';

const doc: HandoutDoc = {
  title: 'Heme metabolism',
  sourceName: 'heme.pdf',
  pageCount: 10,
  numbering: { source: 'slides', labels: {} },
  topics: [
    {
      title: 'The porphyrias, acute and cutaneous',
      from: 2, to: 3, slides: [2, 3], sections: [],
      items: [
        { stem: 'Which enzyme is deficient in AIP?', options: ['ALA synthase', 'PBG deaminase', 'UROD'], source: 'AC70 · AC72', answer: 'B', explanation: 'PBG deaminase, slide 3.' },
        { stem: 'Lead inhibits which "two" enzymes?', options: ['A', 'B', 'C', 'D', 'E'], source: 'AC74', answer: 'C', explanation: 'Slide 3.' },
        { stem: 'Name the enzyme.', options: null, source: 'Check', answer: 'UROD', explanation: 'Slide 2.' },
        { stem: 'Which two are cutaneous?', options: ['PCT', 'EPP', 'AIP'], source: 'AC71', answer: 'AB', explanation: 'Slide 3.' },
      ],
    },
  ],
  summaries: [
    { title: 'Summary', from: 2, to: 3, sections: [], items: [
      { stem: 'เอนไซม์ใดเป็น rate-limiting step', gloss: '(Which enzyme is rate limiting?)', options: ['ALA synthase', 'ALA dehydratase'], source: 'Check', answer: 'A', explanation: 'Slide 2, as the lecture says, first step.' },
    ] },
  ],
};

describe('question-bank sheet', () => {
  const bank = questionBank(doc);
  const lines = bank.csv.trimEnd().split('\r\n');

  it('writes the game’s columns and one row per Item with two to four options, the answer counted from 1', () => {
    expect(lines[0]).toBe('Category,Text,Choice1,Choice2,Choice3,Choice4,CorrectIndex,ImageId,Explanation');
    expect(lines[1]).toBe('"The porphyrias, acute and cutaneous",Which enzyme is deficient in AIP?,ALA synthase,PBG deaminase,UROD,,2,,"PBG deaminase, slide 3."');
    expect(bank.rows).toBe(2);
  });

  it('keeps a Thai stem with its English gloss, and quotes a cell with a comma', () => {
    expect(lines[2]).toBe('Summary,เอนไซม์ใดเป็น rate-limiting step (Which enzyme is rate limiting?),ALA synthase,ALA dehydratase,,,1,,"Slide 2, as the lecture says, first step."');
  });

  it('lists the Items the game cannot show, with the reason', () => {
    expect(bank.skipped).toEqual([
      { category: 'The porphyrias, acute and cutaneous', stem: 'Lead inhibits which "two" enzymes?', reason: 'it has 5 options and the game shows four' },
      { category: 'The porphyrias, acute and cutaneous', stem: 'Name the enzyme.', reason: 'it has no answer options' },
      { category: 'The porphyrias, acute and cutaneous', stem: 'Which two are cutaneous?', reason: 'its answer is not one of the options' },
    ]);
  });
});
