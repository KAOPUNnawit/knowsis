import { type Library, type Workspace, libraryPath, newWorkspace } from './workspace.ts';

/** A premade site: its files, the libraries it imports and the first message that turns it into the person's own. The message is never sent for them. */
export interface Template {
  id: string;
  title: string;
  blurb: string;
  libraries: Library[];
  prompt: string;
  files: Record<string, string>;
}

/** A new workspace holding the template's files and the libraries it imports, with one coder turn saying where the site came from. */
export async function openTemplate(template: Template, id: string, library: (name: Library) => Promise<string>): Promise<Workspace> {
  const vendored = await Promise.all(template.libraries.map(async (name) => [libraryPath(name), await library(name)] as const));
  return {
    ...newWorkspace(id, template.title),
    files: { ...template.files, ...Object.fromEntries(vendored) },
    turns: [{ from: 'coder', text: `This is the ${template.title} template. ${template.blurb}` }],
  };
}
