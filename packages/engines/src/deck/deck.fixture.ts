import type { DeckDoc } from './render.ts';

/** A one-section deck for the Engine's tests and the browser fixture page. */
export const FIXTURE: DeckDoc = {
  key: 'cvs1-fixture',
  brand: 'Peer support 82',
  course: 'CVS I · Physiology',
  title: 'CVS I: Regulation of blood pressure',
  subtitle: 'Regulation of blood pressure · 1 topic',
  sections: [
    {
      id: 'R',
      short: 'Regulation',
      title: 'Short-term regulation of blood pressure',
      kind: 'Lecture',
      blurb: 'The baroreceptor reflex.',
      items: [
        {
          t: 'c',
          id: 'R-C1',
          title: 'Baroreceptor reflex',
          src: 'Regulation slides',
          figures: [{ src: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNjAiIGhlaWdodD0iOTAiPjxyZWN0IHdpZHRoPSIxNjAiIGhlaWdodD0iOTAiIGZpbGw9IiNlZWYiLz48dGV4dCB4PSIxMCIgeT0iNTAiIGZvbnQtc2l6ZT0iMTQiPlJlZmxleCBhcmM8L3RleHQ+PC9zdmc+', width: 160, height: 90, caption: 'Baroreceptor reflex arc', source: 'Regulation slides, p.12' }],
          lines: [
            '> BP ↑ → wall stretch → carotid sinus ({{CN IX}}) + aortic arch (CN X) → {{NTS}}',
            '> Then: vagus ↑ → HR ↓ · sympathetic ↓ → BP back down',
            '! Carotid sinus = {{baroreceptor}} · carotid body = chemoreceptor',
          ],
        },
        { t: 'q', id: 'R1', src: 'AC77', core: true, q: 'Which nerve carries the carotid sinus afferents?', o: ['Vagus nerve', 'Glossopharyngeal nerve', 'Facial nerve', 'Hypoglossal nerve'], a: 1, ex: 'The carotid sinus nerve is a branch of CN IX.' },
        { t: 'tf', id: 'R2', src: 'Lab quiz', core: false, q: 'The carotid body is a baroreceptor.', a: false, ex: 'It is a chemoreceptor.' },
        { t: 'open', id: 'R3', src: 'AC75', core: true, q: 'Why does standing up not drop blood pressure for long?', ans: 'The baroreceptor reflex raises heart rate and vascular tone within seconds.' },
      ],
    },
  ],
  thai: {
    sec: { R: { big: 'ความดันขึ้น → baroreceptor ส่งสัญญาณ → ปรับกลับ', traps: ['carotid <b>body</b> ไม่ใช่ baroreceptor'] } },
    concept: { 'R-C1': ['BP ↑ → HR ↓'] },
    question: { R1: ['Carotid sinus nerve มาจาก <b>CN IX</b>'] },
    explain: { 'R-C1': ['<b>Baroreflex</b> BP ↑ → vagus ↑ → HR ↓'] },
  },
  tutor: {
    notes: { 'R-C1': { b: ['เปรียบเหมือน thermostat ของความดัน'], d: 'BP -> sinus -> NTS -> vagus' } },
    plan: [['Video 1', ['R'], 'The baroreceptor reflex.', '10 min']],
    sec: { R: { open: 'Today we follow one reflex.', u: ['Stretch drives the reflex.'], say: { 'R-C1': 'Follow the arrows.', R1: 'Which nerve is it?' } } },
  },
  links: [{ href: 'https://example.github.io/cvs1-deck/', caption: 'Scan to open the interactive deck', label: 'example.github.io/cvs1-deck' }],
  pdfs: { acBased: 'cvs1-regulation-ac-based-learning.pdf', tutor: 'cvs1-regulation-tutor.pdf' },
};
