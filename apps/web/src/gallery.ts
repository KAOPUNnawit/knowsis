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
const Collection = z.object({
  id: Id,
  title: z.string().min(1),
  holds: z.string().min(1),
  /** null until the owner gives the folder's address; a collection without one is not shown. */
  url: z.string().regex(/^https:\/\/drive\.google\.com\/drive\/(u\/\d+\/)?folders\/[\w-]+(\?[\w=&-]*)?$/, 'a collection opens a Google Drive folder').nullable(),
});
const Example = z.object({
  id: Id,
  kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]),
  title: z.string().min(1),
  line: z.string().min(1),
  url: z.string().regex(/^https:\/\/[^\s/]+\/\S*$/, 'an example opens an https address'),
});
const Gallery = z.object({ collections: z.array(Collection), examples: z.array(Example) }).superRefine((g, ctx) => {
  const ids = [...g.collections, ...g.examples].map((x) => x.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) ctx.addIssue({ code: 'custom', message: `the id "${id}" is used twice` });
});
export type Gallery = z.infer<typeof Gallery>;

/** data/gallery.json as the Gallery reads it. A bad file stops the app and names the field. */
export function parseGallery(data: unknown): Gallery {
  const parsed = Gallery.safeParse(data);
  if (!parsed.success) throw new Error(`data/gallery.json: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return parsed.data;
}

export const GALLERY = parseGallery(raw);
