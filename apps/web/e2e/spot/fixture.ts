// Served by the dev server for spot-test.spec.ts: a made-up spot test whose stations each have a map or a table.
import { type SpotTestStation, renderSpotTest } from '@knowsis/engines';

const station = (number: number, title: string, rows = 0): SpotTestStation => ({
  number,
  id: 'none',
  chapter: 'Placeholder chapter',
  questions: [{ number, stem: 'Identify A', options: ['First', 'Second'], answer: 'A', explanation: 'A placeholder.' }],
  board: rows
    ? { title, columns: ['Part', 'Look'], rows: Array.from({ length: rows }, () => ['A part', 'how it looks']) }
    : { title, nodes: ['One', 'Two', title].map((name) => ({ name, kind: 'nerve' })), links: [{ from: 0, to: 2, type: 'branch' }] },
  lecture: [],
});

document.open();
document.write(renderSpotTest({ title: 'Placeholder test', course: 'Block', stations: [station(1, 'Drawn the second way'), station(2, 'Never drawn true'), station(3, 'A long table', 60), station(4, 'Along an edge'), station(5, 'Crossing lines')] }, () => undefined));
document.close();
