import { describe, expect, it } from 'vitest';
import { checkLectureLink, youtubeId } from './link.ts';

const URL_ = 'https://www.youtube.com/watch?v=QYNaUkXtS-E';

describe('YouTube links', () => {
  it.each([
    ['https://youtu.be/QYNaUkXtS-E', 'QYNaUkXtS-E'],
    ['https://www.youtube.com/watch?v=QYNaUkXtS-E&t=39m31s', 'QYNaUkXtS-E'],
    ['https://m.youtube.com/live/QYNaUkXtS-E', 'QYNaUkXtS-E'],
    ['https://drive.google.com/file/d/abc/view', undefined],
  ])('reads %s', (link, id) => expect(youtubeId(link)).toBe(id));

  it('tells a private video and a missing one apart before any model runs', async () => {
    const status = (code: number) => (async () => new Response('{}', { status: code })) as unknown as typeof fetch;
    expect(await checkLectureLink(URL_, status(401))).toMatchObject({ ok: false, message: expect.stringContaining('private') });
    expect(await checkLectureLink(URL_, status(404))).toMatchObject({ ok: false, message: expect.stringContaining('no public video') });
    expect(await checkLectureLink('https://drive.google.com/file/d/abc/view')).toMatchObject({ ok: false, message: expect.stringContaining('Companion') });
    const ok = (async () => new Response(JSON.stringify({ title: 'CVS EP.1', author_name: 'Academic MDCU82' }))) as unknown as typeof fetch;
    expect(await checkLectureLink(URL_, ok)).toEqual({ ok: true, videoId: 'QYNaUkXtS-E', url: URL_, title: 'CVS EP.1', channel: 'Academic MDCU82' });
  });
});
