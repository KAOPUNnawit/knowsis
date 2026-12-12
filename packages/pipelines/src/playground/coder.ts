import type { Answer, Gateway, Part } from '@knowsis/ai';
import { checkReply } from './rules.ts';
import { CoderReply, LIBRARIES, type Library, type Workspace, applyReply, libraryPath } from './workspace.ts';

const SYSTEM = `You build and change one small static website, a game or a study tool, for a person who describes it in plain English. Reply with the files to write, the paths to delete, the libraries to add and one plain sentence saying what you did.

The site runs in a sandboxed preview that has no network at all.
- Files: index.html, plus .css, .js and .svg files in at most two folders. Write every file you change in full; files you do not list stay as they are.
- index.html loads its own stylesheets and scripts with relative <link> and <script src> tags, scripts at the end of <body>, without defer or async. Scripts are plain scripts that share globals. The site's own files never import each other.
- No CDN, no URL of any kind, no fetch or XMLHttpRequest, no web fonts, no eval. Use system fonts. Images are .svg files or data: URLs.
- The site stays on its one page: no links to other pages, no changes to location, no meta refresh, no alert, confirm or prompt, and no localStorage, sessionStorage, IndexedDB or cookies. Keep state in variables.
- A library is imported only by its bare name, from a <script type="module">, and only after you list it under libraries. Available: three (three.js r187), as in: import * as THREE from 'three';
- Keep the site responsive, so it works on a phone as well as a desktop, and keep the code short and readable.
- The preview reports its console errors to you in the next request. Fix their cause.

Accuracy: use only the facts, questions and answers the person gives you. Never invent a medical fact, an exam question, an answer key or a citation. If the person gave none, build the structure with clearly marked placeholder entries and say so in your sentence.`;

function request(ws: Workspace, message: string): Part[] {
  const files = Object.entries(ws.files).filter(([path]) => !path.startsWith('vendor/')).map(([path, text]) => `--- ${path} ---\n${text}`).join('\n\n');
  const libraries = LIBRARIES.filter((name) => libraryPath(name) in ws.files).join(', ') || 'none';
  const chat = ws.turns.slice(-6).map((turn) => `${turn.from === 'person' ? 'Person' : 'You'}: ${turn.text}`).join('\n');
  const errors = ws.errors.map((error) => `- ${error}`).join('\n');
  return [
    {
      type: 'text',
      text: [
        `Current files:\n${files || '(none yet)'}`,
        `Libraries already in the workspace: ${libraries}.`,
        ...(chat ? [`Recent chat:\n${chat}`] : []),
        ...(errors ? [`Console errors the preview reported since your last reply:\n${errors}`] : []),
        `The person says:\n${message}`,
      ].join('\n\n'),
    },
  ];
}

/**
 * One chat turn. The coder's reply is checked in code, and broken rules go back once. A reply that still breaks them is not applied,
 * so every stored workspace keeps the rules. `library` copies a vendored library in from the app's own origin. When `signal`
 * aborts, the call in flight is given up and the turn rejects: a reply that arrives after it is never applied or repaired.
 */
export async function codeTurn(
  gateway: Gateway,
  ws: Workspace,
  message: string,
  library: (name: Library) => Promise<string>,
  signal?: AbortSignal,
): Promise<{ workspace: Workspace; problems: string[]; replies: Answer<CoderReply>[] }> {
  const base = request(ws, message);
  const replies: Answer<CoderReply>[] = [];
  let reply: CoderReply | undefined;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const repair: Part[] = reply
      ? [{ type: 'text', text: `Your last reply broke these rules:\n- ${problems.join('\n- ')}\n\nYour last reply:\n${JSON.stringify(reply)}\n\nReturn the whole reply again, corrected.` }]
      : [];
    const answer = await gateway.generate({ role: 'coder', task: 'playground.code', schema: CoderReply, system: SYSTEM, content: [...base, ...repair], ...(signal ? { signal } : {}) });
    signal?.throwIfAborted();
    replies.push(answer);
    reply = answer.data;
    problems = checkReply(ws, reply);
    if (problems.length === 0) break;
  }
  if (!reply || problems.length > 0) return { workspace: ws, problems, replies };
  const applied = applyReply(ws, reply);
  const added = await Promise.all(
    reply.libraries.filter((name) => !(libraryPath(name) in applied.files)).map(async (name) => [libraryPath(name), await library(name)] as const),
  );
  signal?.throwIfAborted();
  const turns = [...ws.turns, { from: 'person' as const, text: message }, { from: 'coder' as const, text: reply.summary }];
  return { workspace: { ...applied, files: { ...applied.files, ...Object.fromEntries(added) }, turns, errors: [] }, problems: [], replies };
}
