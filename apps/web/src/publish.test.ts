import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';

// publish.ts keeps the token in localStorage, which Node does not have.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
const { publishToPages, siteZip } = await import('./publish.ts');

// Bytes that are not UTF-8 text: a PNG signature, a lone continuation byte, 0xFF and NUL.
const BYTES = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x80, 0xff, 0x00, 0xfe);
const files = [
  { path: 'index.html', content: '<h1>Café</h1>' },
  { path: 'vendor/three.js', content: 'export const REVISION = "187";' },
  { path: 'deck/slides.pdf', content: BYTES },
];

describe('publishing to GitHub Pages', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('creates the repository with the description it is given and saves text and bytes exactly', async () => {
    const calls: Array<{ method: string; path: string; body?: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
      const path = new URL(url).pathname;
      calls.push({ method: init.method, path, ...(init.body ? { body: JSON.parse(init.body) as Record<string, unknown> } : {}) });
      const reply = (status: number, json: unknown) => new Response(JSON.stringify(json), { status });
      if (path === '/repos/ploy/maze' && init.method === 'GET') return reply(404, {});
      if (path === '/user/repos') return reply(201, { default_branch: 'main' });
      if (path.includes('/contents/')) return init.method === 'GET' ? reply(404, {}) : reply(201, {});
      if (path.endsWith('/pages/builds/latest')) return reply(200, { status: 'built' });
      return reply(201, {});
    });

    const steps: string[] = [];
    const status = await publishToPages('t', { owner: 'ploy', repo: 'maze', description: 'A site made with Knowsis', files }, (text) => steps.push(text));

    expect(status).toBe('built');
    expect(calls.find((c) => c.path === '/user/repos')?.body).toMatchObject({ name: 'maze', description: 'A site made with Knowsis', private: false });
    const saved = new Map(calls.filter((c) => c.method === 'PUT').map((c) => [c.path.split('/contents/')[1]!, Buffer.from(c.body!.content as string, 'base64')]));
    expect([...saved.keys()]).toEqual(['index.html', 'vendor/three.js', 'deck/slides.pdf']);
    expect(saved.get('index.html')!.toString('utf8')).toBe('<h1>Café</h1>');
    expect(saved.get('deck/slides.pdf')!.equals(Buffer.from(BYTES))).toBe(true);
  });

  it('skips uploading files whose git blob SHA matches what GitHub already holds', async () => {
    const gitSha = (data: Uint8Array) => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    const unchanged = new TextEncoder().encode('<h1>Café</h1>');
    const puts: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { method: string }) => {
      const path = new URL(url).pathname;
      const reply = (status: number, json: unknown) => new Response(JSON.stringify(json), { status });
      if (path === '/repos/ploy/deck' && init.method === 'GET') return reply(200, { default_branch: 'main' });
      if (path === '/repos/ploy/deck/contents/index.html' && init.method === 'GET') return reply(200, { sha: gitSha(unchanged) });
      if (path === '/repos/ploy/deck/contents/tutor.html' && init.method === 'GET') return reply(200, { sha: 'old-sha' });
      if (path.includes('/contents/') && init.method === 'PUT') {
        puts.push(path.split('/contents/')[1]!);
        return reply(200, {});
      }
      if (path.endsWith('/pages')) return reply(409, {});
      if (path.endsWith('/pages/builds/latest')) return reply(200, { status: 'built' });
      return reply(500, {});
    });

    await publishToPages('t', { owner: 'ploy', repo: 'deck', description: 'Deck', files: [{ path: 'index.html', content: '<h1>Café</h1>' }, { path: 'tutor.html', content: '<p>new</p>' }] }, () => undefined);
    expect(puts).toEqual(['tutor.html']);
  });

  it('explains GitHub rate limits on 403 and 429 separately from missing token permissions', async () => {
    for (const [status, body, expected] of [
      [403, { message: 'You have exceeded a secondary rate limit.' }, /slow down after many files/],
      [429, {}, /slow down after many files/],
      [403, { message: 'Resource not accessible by personal access token' }, /Administration, Contents and Pages/],
    ] as const) {
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
      await expect(publishToPages('t', { owner: 'ploy', repo: 'deck', description: 'Deck', files }, () => undefined)).rejects.toThrow(expected);
    }
  });
});

describe('the ZIP', () => {
  it('holds each file as given, bytes included, and says how to run it from a static server', () => {
    const zip = unzipSync(siteZip(files, 'site'));
    expect(Object.keys(zip).sort()).toEqual(['README.md', 'deck/slides.pdf', 'index.html', 'vendor/three.js']);
    expect(strFromU8(zip['index.html']!)).toBe('<h1>Café</h1>');
    expect(Buffer.from(zip['deck/slides.pdf']!).equals(Buffer.from(BYTES))).toBe(true);
    const readme = strFromU8(zip['README.md']!);
    expect(readme).toContain('# Put this site on GitHub Pages');
    expect(readme).toContain('upload index.html, vendor/three.js, and deck/slides.pdf. Keep each file in its folder.');
    expect(readme).toContain('python3 -m http.server');
    expect(readme).toContain('/<repository>/index.html.');
  });

  it('keeps the handout’s steps as they were', () => {
    const readme = strFromU8(unzipSync(siteZip([{ path: 'heme-handout.html', content: '<p>x</p>' }, { path: 'heme-fact-check.md', content: 'x' }], 'handout'))['README.md']!);
    expect(readme).toBe(`# Put this handout on GitHub Pages

1. On github.com, make a new public repository.
2. Choose Add file, then Upload files, and upload heme-handout.html and heme-fact-check.md.
3. In Settings, open Pages. Under Build and deployment, choose Deploy from a branch, then main and / (root), and Save.
4. After a minute, open https://<your GitHub name>.github.io/<repository>/heme-handout.html.

The handout shows the lecturer's slides. Publish it only with permission.
`);
  });

  it('gives the deck ZIP its permission note and folder-at-a-time steps when it holds many slides', () => {
    const many = [
      { path: 'index.html', content: '<p>student</p>' },
      { path: 'tutor.html', content: '<p>tutor</p>' },
      ...Array.from({ length: 12 }, (_, i) => ({ path: `img/f1-${i + 1}.jpg`, content: BYTES })),
    ];
    const readme = strFromU8(unzipSync(siteZip(many, 'deck'))['README.md']!);
    expect(readme).toContain('# Put this deck on GitHub Pages');
    expect(readme).toContain('every file and folder in this ZIP except README.md (GitHub takes 100 files at a time, so upload a folder at a time). Keep each file in its folder.');
    expect(readme).toContain("The deck shows the lecturers' slides. Publish it only with permission.");
  });
});
