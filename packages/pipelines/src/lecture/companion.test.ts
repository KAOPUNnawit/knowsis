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
  /** A Companion that runs a job until a stop has reached it and `ends` more polls have passed. */
  const companion = ({ ends = 0, answer = (id: string, _?: RequestInit): Response | Promise<Response> => Response.json({ id }) } = {}) => {
    const asked: string[] = [];
    let stopped: number | undefined;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = url.replace('http://127.0.0.1:8780', '');
      asked.push(`${init?.method ?? 'GET'} ${path}`);
      if (path === '/transcribe') return answer(String((init?.body as FormData).get('id')), init);
      if (path.endsWith('/stop')) return Response.json({ status: 'running' }, { status: (stopped = asked.length) && 200 });
      const ended = stopped !== undefined && asked.length - stopped > ends;
      return Response.json(ended ? { status: 'stopped', progress: 0.2, message: 'Stopped by you.' } : { status: 'running', progress: 0.2, message: 'Downloading: 20%' });
    });
    return asked;
  };

  it('asks the Companion to stop it, waits until it says the job ended, and ends as a halt, not a failure', async () => {
    vi.useFakeTimers();
    const asked = companion({ ends: 2, answer: () => Response.json({ id: 'j1' }) });
    const said: string[] = [];
    const stop = new AbortController();
    const job = runCompanionJob(new FormData(), (_, message) => said.push(message), undefined, stop.signal);
    let settled = false;
    const ended = expect(job.finally(() => (settled = true))).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    stop.abort();
    // The Companion ends it at the end of its current step; until it says so, the job has not ended.
    await vi.advanceTimersByTimeAsync(2000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    await ended;
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual(['POST /transcribe', 'GET /transcribe/j1', 'POST /transcribe/j1/stop', 'GET /transcribe/j1', 'GET /transcribe/j1', 'GET /transcribe/j1']);
    expect(said).toEqual(['Downloading: 20%']);
  });

  it('names the job itself, so a Stop while the file is still being sent reaches the Companion', async () => {
    vi.useFakeTimers();
    // The upload is still on the way: no answer comes, and the abort ends it as a real fetch's does.
    const sending = (_: string, init?: RequestInit) => new Promise<Response>((_, fail) => init?.signal?.addEventListener('abort', () => fail(init.signal!.reason)));
    const asked = companion({ answer: sending });
    const form = new FormData();
    const stop = new AbortController();
    const ended = expect(runCompanionJob(form, () => undefined, undefined, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(500);
    stop.abort();
    await vi.advanceTimersByTimeAsync(1000);
    await ended;
    const id = form.get('id');
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(asked).toEqual(['POST /transcribe', `POST /transcribe/${id}/stop`, `GET /transcribe/${id}`]);
  });

  it('gives no transcript when the Stop lands while the answer that the job is done is being read', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const done = { status: 'done', progress: 1, message: 'Done', segments: [{ start: 0, end: 1, text: 'never' }] };
    vi.stubGlobal('fetch', async (url: string) =>
      url.endsWith('/transcribe') ? Response.json({ id: 'j1' }) : { ok: true, json: async () => (stop.abort(), done) },
    );
    const ended = expect(runCompanionJob(new FormData(), () => undefined, undefined, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    await ended;
  });

  it('ends at once, saying so, when the Knowsis App has no way to stop it, and asks it nothing more', async () => {
    vi.useFakeTimers();
    // Knowsis App 0.1.1 has no stop route: FastAPI answers 404 in its own words, and the App transcribes on to the end.
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = url.replace('http://127.0.0.1:8780', '');
      asked.push(`${init?.method ?? 'GET'} ${path}`);
      if (path === '/transcribe') return Response.json({ id: 'j1' });
      if (path.endsWith('/stop')) return Response.json({ detail: 'Not Found' }, { status: 404 });
      return Response.json({ status: 'running', progress: 0.2, message: 'Transcribing 20%' });
    });
    const stop = new AbortController();
    let settled = false;
    const job = runCompanionJob(new FormData(), () => undefined, undefined, stop.signal).finally(() => (settled = true));
    job.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    stop.abort();
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(true);
    await expect(job).rejects.toMatchObject({ name: 'CompanionCannotStop' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual(['POST /transcribe', 'GET /transcribe/j1', 'POST /transcribe/j1/stop']);
  });

  it('ends at once when the Companion is gone after a Stop', async () => {
    vi.useFakeTimers();
    companion();
    const stop = new AbortController();
    const ended = expect(runCompanionJob(new FormData(), () => undefined, undefined, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    stop.abort();
    await vi.advanceTimersByTimeAsync(1000);
    await ended;
  });
});
