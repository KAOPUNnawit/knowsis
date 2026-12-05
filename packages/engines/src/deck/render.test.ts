import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIXTURE } from './deck.fixture.ts';
import { type DeckDoc, renderDeck } from './render.ts';

const student = renderDeck(FIXTURE, 'student');
const tutor = renderDeck(FIXTURE, 'tutor');
const script = (html: string) => html.slice(html.indexOf('<script>'), html.lastIndexOf('</script>'));

describe('deck Engine', () => {
  it('names the deck after this course everywhere the source deck named its own', () => {
    for (const html of [student, tutor]) {
      for (const theirs of ['NS I', 'nsdeck', 'nstutor', 'ns-peer-82', 'kaopunnawit', 'Peer Support 82</b><small>Anatomy']) expect(html).not.toContain(theirs);
      expect(html).toContain('<b>Peer support 82</b>');
    }
    expect(student).toContain('<small>Regulation of blood pressure · 1 topic</small>');
    expect(student).toContain("localStorage.getItem(DECK.key + ':deck:' + k)");
    expect(tutor).toContain("localStorage.getItem(DECK.key + ':deck:pos')");
    expect(tutor).toContain('new BroadcastChannel(DECK.key)');
    expect(student).toContain('window.DECK = {"key":"cvs1-fixture"');
  });

  it('gives the student deck its Reset progress button and the tutor deck its notes, script and PDF links', () => {
    expect(student).toContain('id="resetBtn">Reset progress</button>');
    expect(tutor).not.toContain('resetBtn');
    expect(tutor).toContain('window.TUTOR_NOTES = {"R-C1":{"b":["เปรียบเหมือน thermostat ของความดัน"],"d":["BP -> sinus -> NTS -> vagus"]}}');
    expect(tutor).toContain('"say":{"R-C1":"Follow the arrows.","R1":"Which nerve is it?"}');
    expect(tutor).toContain('href=\\"cvs1-regulation-tutor.pdf\\" download>Tutor PDF<\\/a>');
    expect(student).not.toContain('TUTOR_SCRIPT');
  });

  it('keeps a tutor diagram from ending or swallowing the page script', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    hostile.tutor!.notes!['R-C1']!.d = 'A <!-- B\n<script> C\n</script> D';
    const html = renderDeck(hostile, 'tutor');
    expect(script(html)).not.toMatch(/<!--|<\/script/);
    expect(html).toContain('"d":["A <\\!-- B","<script> C","<\\/script> D"]');
  });

  it('keeps each card line’s block syntax and escapes the text after it', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    const card = hostile.sections[0]!.items[0] as Extract<DeckDoc['sections'][0]['items'][0], { t: 'c' }>;
    card.lines = ['> A → {{B}}', '- <img src=x onerror=alert(1)> and <b>bold</b>', '@F1'];
    const html = renderDeck(hostile, 'student');
    expect(html).toContain('S_("R-C1", ["> A → {{B}}","- &lt;img src=x onerror=alert(1)&gt; and <b>bold<\\/b>","@F1"]);');
  });

  it('never lets model text close the script or add a tag', () => {
    const hostile: DeckDoc = structuredClone(FIXTURE);
    hostile.title = 'Regulation </script><script>alert(1)</script>';
    const q = hostile.sections[0]!.items[1] as Extract<DeckDoc['sections'][0]['items'][0], { t: 'q' }>;
    q.q = '<iframe src=//x></iframe> which nerve?';
    const html = renderDeck(hostile, 'student');
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(script(html)).not.toMatch(/<iframe|<script>alert/);
  });

  it('refuses a figure or link that is not a web address, an image or a relative path, and a key with spaces', () => {
    const bad: DeckDoc = structuredClone(FIXTURE);
    (bad.sections[0]!.items[0] as { figures: Array<{ src: string }> }).figures[0]!.src = 'javascript:alert(1)';
    expect(() => renderDeck(bad, 'student')).toThrow(/must be a web address/);
    expect(() => renderDeck({ ...FIXTURE, key: 'cvs 1' }, 'student')).toThrow(/letters, digits and hyphens/);
  });

  it('reads the engine files exactly as copied from ns-peer-tutoring at ff3df6e', () => {
    const pinned: Record<string, string> = {
      'base.css': '410e5f7f8ec7a52ad083b89a9a68e8cb1075e837097d1fbc11cf7225d62a7a58',
      'deck-app.js': '86220dd1ed974095993fc755c7ca7f61d6b123fbfc58a764dfff8ec46a3c319d',
      'deck-body.html': 'd0d5a6e4cf8a09382f14101ab765cffc48c9f5ab79dac96d9cad9208b50bd815',
      'deck.css': 'e69676afc10bcdd2d8d360311f62b45f4ec79da47e34f089b3f062f15200dc39',
      'lib.js': '614bb5357c1d5b07abff87fba8f673a0715138089580067416e51d381d6501aa',
      'lite-engine.js': '2071cad5f9fe8044f42b9e5466ec1ebcaa8b200690d46d8c5f9238e6370dfac0',
      'notes-app.js': 'e12f58e9f6b4de0fbac57e8c9ff3894662ea5d2c7079831694bb710f26f9534d',
      'notes-body.html': 'de744a93ccab3cad5f3bb11dc6d61064610446e77a771bcb01298c8467de11a4',
      'notes.css': 'cde520975b04b5fecad2eaaf8f8a7ef4e89aa6f82adbff962286bf33f82f992b',
    };
    const dir = new URL('../../../../prompts/peer-tutoring/engine/', import.meta.url);
    const actual = Object.fromEntries(Object.keys(pinned).map((f) => [f, createHash('sha256').update(readFileSync(new URL(f, dir))).digest('hex')]));
    expect(actual).toEqual(pinned);
  });
});
