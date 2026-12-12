import { afterEach, describe, expect, it, vi } from 'vitest';

const { readPlan } = vi.hoisted(() => ({ readPlan: vi.fn(async () => true) }));
vi.mock('./chatgpt.ts', () => ({ readPlan }));

import { detectCompanion, local, splitBrowsers } from './companion.ts';

afterEach(() => void vi.unstubAllGlobals());

it('reads the ChatGPT plan once a Companion answers, again once it is gone, and asks nothing more when none ever answered', async () => {
  const asked: string[] = [];
  let running = false;
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url.replace('http://127.0.0.1:8780', ''));
    if (!running) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(url.endsWith('/health') ? { version: '0.1.0' } : { gpus: [], auto: null, whisperCpp: [] }));
  });
  await detectCompanion();
  await vi.dynamicImportSettled();
  expect(asked).toEqual(['/health']);
  expect(readPlan).not.toHaveBeenCalled();

  running = true;
  await detectCompanion();
  await vi.dynamicImportSettled();
  expect(readPlan).toHaveBeenCalledTimes(1);

  // Read once more when the Companion stops, which forgets the plan (chatgpt.ts).
  running = false;
  await detectCompanion();
  await vi.dynamicImportSettled();
  expect(readPlan).toHaveBeenCalledTimes(2);
});

it('ends once the Companion’s health and plan are read, and what it can transcribe with follows (#431)', async () => {
  readPlan.mockClear();
  // The Knowsis App's first answer about this computer's video card can take seconds.
  let answer = (_: Response) => {};
  const capabilities = new Promise<Response>((go) => (answer = go));
  vi.stubGlobal('fetch', async (url: string) => (url.endsWith('/capabilities') ? capabilities : new Response(JSON.stringify({ version: '0.1.0' }))));
  const ended = await Promise.race([detectCompanion().then(() => 'ended'), new Promise((wait) => setTimeout(() => wait('waiting'), 100))]);
  expect(ended).toBe('ended');
  expect(local.version).toBe('0.1.0');
  expect(readPlan).toHaveBeenCalledTimes(1);
  expect(local.capabilities).toBeUndefined();
  answer(new Response(JSON.stringify({ gpus: [], auto: 'faster-whisper-cpu', whisperCpp: [] })));
  await vi.waitFor(() => expect(local.capabilities).toMatchObject({ auto: 'faster-whisper-cpu' }));
});

describe('splitBrowsers', () => {
  it('puts Chrome, Firefox and Safari first, in that order, and the Companion’s other browsers after them', () => {
    expect(splitBrowsers(['brave', 'chrome', 'chromium', 'edge', 'firefox', 'opera', 'safari', 'vivaldi', 'whale'])).toEqual({
      common: ['chrome', 'firefox', 'safari'],
      others: ['brave', 'chromium', 'edge', 'opera', 'vivaldi', 'whale'],
    });
  });

  it('offers only what the Companion can read', () => {
    expect(splitBrowsers(['safari', 'edge'])).toEqual({ common: ['safari'], others: ['edge'] });
    expect(splitBrowsers(['chrome'])).toEqual({ common: ['chrome'], others: [] });
    expect(splitBrowsers(undefined)).toEqual({ common: [], others: [] });
  });
});
