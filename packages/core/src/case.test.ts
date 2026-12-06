import { describe, expect, it } from 'vitest';
import { CaseDoc } from './index.ts';

const base = {
  key: 'cvs1-case1',
  title: 'Case',
  course: 'CVS I',
  lede: 'Read the case.',
  address: 'https://example.github.io/case/',
  cover: { t: 10, say: 'QR up.' },
  sections: [{ k: 'A', name: 'The case' }],
  flow: { nodes: { a: { t: 'Occlusion', col: '1 / 3' } }, rows: [['a']], edges: [], order: ['a'] },
  slides: [
    { id: 's1', kind: 'poll', sec: 0, t: 20, tag: 'Q', say: 'Say.', q: 'Which?', o: ['x', 'y'], a: 1, why: ['Because.'] },
    { id: 's2', kind: 'trace', sec: 0, t: 20, tag: 'T', say: 'Say.', title: 'Trace', traces: [{ t: 'x', path: ['a'], line: 'a', note: 'b' }] },
  ],
};
const problems = (doc: unknown) => {
  const parsed = CaseDoc.safeParse(doc);
  return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
};
const withSlide = (patch: object, at = 0) => ({ ...base, slides: base.slides.map((s, i) => (i === at ? { ...s, ...patch } : s)) });

describe('CaseDoc', () => {
  it('takes a case', () => {
    expect(problems(base)).toEqual([]);
  });

  it('names what is wrong where a model drew the flowchart or the answers badly', () => {
    expect(problems(withSlide({ traces: [{ t: 'x', path: ['b'], line: 'a', note: 'b' }] }, 1))).toEqual(['slides.1.traces.0.path.0: there is no flow node b']);
    expect(problems(withSlide({ a: 2 }))).toEqual(['slides.0.a: the answer is not one of the options']);
    expect(problems(withSlide({ id: 'start' }))).toEqual(['slides.0.id: the id start is taken']);
    expect(problems(withSlide({ sec: 1 }))).toEqual(['slides.0.sec: there is no such section']);
    expect(problems(withSlide({ bonus: true }))).toEqual(['slides.1.bonus: More practice slides come last']);
  });

  it('keeps anything that could carry a script out of the names, files and address it puts in the page', () => {
    expect(problems({ ...base, address: 'javascript:alert(1)//' })).toHaveLength(1);
    expect(problems({ ...base, key: 'a b' })).toHaveLength(1);
    expect(problems(withSlide({ id: 'a" onclick="x' }))).toHaveLength(1);
    expect(problems({ ...base, flow: { ...base.flow, nodes: { a: { t: 'x', col: '1 / 3; background: red' } } } })).toHaveLength(1);
    const figure = { block: 'two', figure: { file: 'javascript:alert(1)', caption: 'c', source: 's' }, right: { block: 'note', text: 't' } };
    expect(problems({ ...base, slides: [{ id: 'c', kind: 'concept', sec: 0, t: 5, tag: 'C', say: 's', title: 't', body: [figure] }] })).toHaveLength(1);
  });
});
