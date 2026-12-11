import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCompanionJob } from './companion.ts';

const said = { start: 'Could not start: ', fail: 'Failed: ' };
const run = (...replies: Response[]) => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => replies.shift());
  const job = runCompanionJob(new FormData(), () => undefined, said);
  const failure = expect(job).rejects;
  return { failure, poll: () => vi.advanceTimersByTimeAsync(1000) };
};
const crash = () => new Response('Internal Server Error', { status: 500 });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a Companion that refuses', () => {
  it('shows its own words', async () => {
    await run(Response.json({ detail: 'No file at /x.mp4.' }, { status: 400 })).failure.toThrow('Could not start: No file at /x.mp4.');
  });

  it('shows the status when a start fails with a body that is not JSON', async () => {
    await run(crash()).failure.toThrow('Could not start: 500');
  });

  it('shows the status when a poll fails with a body that is not JSON', async () => {
    const { failure, poll } = run(Response.json({ id: 'j1' }), crash());
    const done = failure.toThrow('Failed: 500');
    await poll();
    await done;
  });
});

describe('a transcription the Studio stops', () => {
  it('asks the Companion to stop it, polls no more, and ends as a halt, not a failure', async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? 'GET'} ${url.replace('http://127.0.0.1:8780', '')}`);
      return url.endsWith('/transcribe') ? Response.json({ id: 'j1' }) : Response.json({ status: 'running', progress: 0.2, message: 'Downloading: 20%' });
    });
    const stop = new AbortController();
    const job = runCompanionJob(new FormData(), () => undefined, said, stop.signal);
    const ended = expect(job).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    stop.abort();
    await ended;
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual(['POST /transcribe', 'GET /transcribe/j1', 'POST /transcribe/j1/stop']);
  });
});
