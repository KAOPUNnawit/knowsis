/* Stage data for PFT Labyrinth Escape.
   Every number is transcribed from the report shown in the Case item; the route through the maze is computed from
   these numbers by the rules in logic.js. `expect` is the route the numbers should take.
   v.ratio  = FEV1/FVC actual (pre-bronchodilator), %
   v.fvc    = FVC % predicted (pre)
   v.fef    = FEF25-75% % predicted (pre)
   v.fev1   = [pre, post] FEV1 in litres;  v.fvcL = [pre, post] FVC in litres
   A stage shows its report either as `images` ({ src, cap }) or as a `table` ({ head, rows }). */
window.STAGES = [
  {
    id: 'example', star: true,
    title: 'Example stage · replace it with your own case',
    tag: 'Placeholder', source: 'No case yet. Ask the coder to build the stages from your own files',
    blurb: 'Placeholder numbers, not a real patient.',
    table: { head: ['', 'Value'], rows: [['FEV1/FVC (%)', '80'], ['FVC (% predicted)', '100'], ['FEF 25-75% (% predicted)', '100']] },
    v: { ratio: 80, fvc: 100, fef: 100, fev1: [1, 1], fvcL: [1, 1] },
    expect: { path: ['ratio', 'fvc', 'fef', 'norm'], end: 'norm' },
    final: 'Placeholder exit',
    why: ['Placeholder: this stage explains no case. Replace it with a case from your own files.'],
    dx: 'Placeholder'
  }
];
