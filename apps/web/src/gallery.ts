import { z } from 'zod';
import raw from '../../../data/gallery.json';

/** The kinds of finished material the Gallery shows, with the word on a card and on the filter. */
export const KINDS = {
  handout: { one: 'Handout', many: 'Handouts' },
  deck: { one: 'Deck', many: 'Decks' },
  case: { one: 'Case', many: 'Cases' },
  game: { one: 'Game', many: 'Games' },
} as const;
export type Kind = keyof typeof KINDS;

const Id = z.string().regex(/^[a-z0-9-]+$/, 'an id is lower-case letters, digits and hyphens');
const Text = z.string().trim().min(1);
/** An https address on a named host with no sign-in part, so a link cannot pose as another site. */
function isHttps(address: string): boolean {
  if (/\s/.test(address) || !URL.canParse(address)) return false;
  const url = new URL(address);
  return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.');
}
const Collection = z.object({
  id: Id,
  title: Text,
  holds: Text,
  /** null until the owner gives the folder's address; a collection without one is not shown. */
  url: z.string().regex(/^https:\/\/drive\.google\.com\/drive\/(u\/\d+\/)?folders\/[\w-]+(\?[\w=&-]*)?$/, 'a collection opens a Google Drive folder').nullable(),
});
const Example = z.object({
  id: Id,
  kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]),
  title: Text,
  line: Text,
  url: z.string().refine(isHttps, 'an example opens an https address'),
});
const Gallery = z.object({ collections: z.array(Collection), examples: z.array(Example).min(1, 'the Gallery needs an example') }).superRefine((g, ctx) => {
  const ids = [...g.collections, ...g.examples].map((x) => x.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) ctx.addIssue({ code: 'custom', message: `the id "${id}" is used twice` });
});
export type Gallery = z.infer<typeof Gallery>;

/** data/gallery.json as the Gallery reads it. main.ts loads this file, so a bad one stops the Studio as it starts and names the field. */
export function parseGallery(data: unknown): Gallery {
  const parsed = Gallery.safeParse(data);
  if (!parsed.success) throw new Error(`data/gallery.json: ${parsed.error.issues.map((i) => [i.path.join('.'), i.message].filter(Boolean).join(': ')).join('; ')}`);
  return parsed.data;
}

export const GALLERY = parseGallery(raw);
