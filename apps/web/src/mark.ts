import favicon from '../public/favicon.svg?raw';

/** The mark, read from the tab icon's file, so the sidebar, the tab and the share image show one drawing. */
export const MARK = {
  viewBox: /viewBox="([^"]+)"/.exec(favicon)![1]!,
  /** Every shape in the file: what follows its style block. */
  shapes: favicon.slice(favicon.indexOf('</style>') + '</style>'.length, favicon.lastIndexOf('</svg>')).trim(),
};
