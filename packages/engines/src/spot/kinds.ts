// The kinds of box a spot-test connection map draws, apart from the Engine that draws them: the spot-test Pipeline's
// schema names them, and a list of Jobs reads that schema without loading the Engines (#361).

/** What a box of a connection map stands for: its name in the colour key, its line and its fill. */
export const KINDS = {
  artery: ['artery', '#b3261e', '#fdecea'],
  vein: ['vein', '#1f5f8b', '#e6f0f8'],
  nerve: ['nerve', '#a67c00', '#fdf5dc'],
  ganglion: ['ganglion', '#8a6d00', '#f5e3a0'],
  lymph: ['lymph', '#2e7d4f', '#e5f4ea'],
  sinus: ['dural sinus', '#5b4bb3', '#ecebfa'],
  structure: ['structure / target', '#6b7280', '#f3f4f7'],
  opening: ['opening', '#8a6d3b', '#fbf4e6'],
  space: ['space / chamber', '#3d6f8a', '#e8f1f5'],
  airway: ['airway', '#0e7c86', '#e3f4f4'],
} as const;
export type MapKind = keyof typeof KINDS;
export const MAP_KINDS = Object.keys(KINDS) as [MapKind, ...MapKind[]];
