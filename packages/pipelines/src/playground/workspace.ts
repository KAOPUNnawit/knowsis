import { z } from 'zod';

/** Libraries the app ships. A site imports one by its bare name; the app copies it into the workspace, nothing loads from a CDN. */
export const LIBRARIES = ['three'] as const;
export type Library = (typeof LIBRARIES)[number];
export const libraryPath = (name: Library) => `vendor/${name}.js`;

/** The import map's entries for the libraries a site has: each bare name, pointing where `url` puts that library's file. */
export const libraryImports = (files: Record<string, string>, url: (path: string, text: string) => string) =>
  Object.fromEntries(LIBRARIES.filter((name) => libraryPath(name) in files).map((name) => [name, url(libraryPath(name), files[libraryPath(name)]!)]));

export const Turn = z.object({ from: z.enum(['person', 'coder']), text: z.string() });

/**
 * One site being built: its files, the chat, the console errors its preview reported since the coder last looked, and
 * the GitHub repository it last published to, which the next Publish offers.
 */
export const Workspace = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  createdAt: z.string(),
  files: z.record(z.string(), z.string()),
  turns: z.array(Turn),
  errors: z.array(z.string()),
  repo: z.string().optional(),
});
export type Workspace = z.infer<typeof Workspace>;

/** What the coder returns: whole files to write, paths to delete, libraries to add, and one plain sentence for the person. */
export const CoderReply = z.object({
  write: z.array(z.object({ path: z.string(), content: z.string() })),
  remove: z.array(z.string()),
  libraries: z.array(z.enum(LIBRARIES)),
  summary: z.string().min(1),
});
export type CoderReply = z.infer<typeof CoderReply>;

export function newWorkspace(id: string, title: string, now = new Date()): Workspace {
  return { id, title, createdAt: now.toISOString(), files: {}, turns: [], errors: [] };
}

/** The files after the reply: deletions first, so a path in both lists is written. */
export function applyReply(ws: Workspace, reply: CoderReply): Workspace {
  const files = { ...ws.files };
  for (const path of reply.remove) delete files[path];
  for (const { path, content } of reply.write) files[path] = content;
  return { ...ws, files };
}

const MAX_ERRORS = 20;

/** Keeps one console error from the preview. A site that logs the same error every frame must not flood the next request. */
export function recordError(ws: Workspace, text: string): Workspace {
  const message = text.trim().slice(0, 500);
  if (!message || ws.errors.includes(message) || ws.errors.length >= MAX_ERRORS) return ws;
  return { ...ws, errors: [...ws.errors, message] };
}
