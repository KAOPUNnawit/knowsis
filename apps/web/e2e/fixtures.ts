import type { Browser, Page } from '@playwright/test';

/** A landscape lecture deck: a title page with no number, then slides 2–4 and 6–9 (slide 5 was hidden before export). */
export const DECK = [
  { printed: null, title: 'Heme metabolism', body: 'Hematology · Year 2' },
  { printed: '2', title: 'Heme structure', body: 'Iron in a protoporphyrin ring' },
  { printed: '3', title: 'Roles of heme', body: 'Hemoglobin, myoglobin, cytochromes' },
  { printed: '4', title: 'ALA synthase', body: 'Rate-limiting step; needs vitamin B6' },
  { printed: '6', title: 'ALA dehydratase', body: 'Inhibited by lead' },
  { printed: '7', title: 'Porphyrias', body: 'Acute intermittent porphyria · porphyria cutanea tarda' },
  { printed: '8', title: 'Lead poisoning', body: 'Basophilic stippling' },
  { printed: '9', title: 'References', body: 'Textbook chapters' },
];

export async function deckPdf(browser: Browser): Promise<Buffer> {
  const page = await browser.newPage();
  const slides = DECK.map(
    (s) => `<section><h1>${s.title}</h1><p>${s.body}</p>${s.printed ? `<span class="n">${s.printed}</span>` : ''}</section>`,
  ).join('');
  await page.setContent(`<style>@page{size:254mm 143mm;margin:0}body{margin:0;font-family:Arial}
section{position:relative;width:254mm;height:143mm;padding:18mm;box-sizing:border-box;break-after:page}
h1{font-size:30pt;margin:0 0 8mm}p{font-size:18pt}.n{position:absolute;right:10mm;bottom:8mm;font-size:16pt}</style>${slides}`);
  const pdf = await page.pdf({ width: '254mm', height: '143mm', printBackground: true });
  await page.close();
  return pdf;
}

export async function connect(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('synapse.connections')) {
      localStorage.setItem('synapse.connections', JSON.stringify({ anthropic: { apiKey: 'sk-ant-e2e' }, google: { apiKey: 'AIza-e2e' } }));
    }
  });
}

export const geminiJson = (data: unknown) => ({
  candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(data) }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 },
  modelVersion: 'gemini-4-neon',
});

export const claudeJson = (data: unknown, model = 'claude-opus-5-5') => ({
  id: 'msg_e2e', type: 'message', role: 'assistant', model,
  content: [{ type: 'text', text: JSON.stringify(data) }],
  stop_reason: 'end_turn', stop_details: null, usage: { input_tokens: 1000, output_tokens: 200 },
});

export const CORS = { 'access-control-allow-origin': '*' };

/** A 40-slide lecture: title, 38 content slides (some with Thai notes), references. Every slide prints its number. */
export const LONG_DECK = Array.from({ length: 40 }, (_, i) => {
  const n = i + 1;
  if (n === 1) return { printed: null, title: 'Physiology of GI secretion', body: 'GI I · Year 2' };
  if (n === 40) return { printed: '40', title: 'References', body: 'Guyton and Hall, chapter 65' };
  return { printed: String(n), title: `Secretion topic ${Math.ceil((n - 1) / 2)}, part ${n % 2 ? 2 : 1}`, body: n % 3 ? 'Gastrin from G cells raises acid' : 'การหลั่งกรดในกระเพาะอาหาร (gastric acid secretion)' };
});

export async function longDeckPdf(browser: Browser): Promise<Buffer> {
  const page = await browser.newPage();
  const slides = LONG_DECK.map(
    (s) => `<section><h1>${s.title}</h1><p>${s.body}</p>${s.printed ? `<span class="n">${s.printed}</span>` : ''}</section>`,
  ).join('');
  await page.setContent(`<style>@page{size:254mm 143mm;margin:0}body{margin:0;font-family:Arial,Thonburi,"Noto Sans Thai",sans-serif}
section{position:relative;width:254mm;height:143mm;padding:18mm;box-sizing:border-box;break-after:page}
h1{font-size:28pt;margin:0 0 8mm}p{font-size:18pt}.n{position:absolute;right:10mm;bottom:8mm;font-size:16pt}</style>${slides}`);
  const pdf = await page.pdf({ width: '254mm', height: '143mm', printBackground: true });
  await page.close();
  return pdf;
}

/** A one-page recalled AC paper, typed the way the AC drive's MCQ files are. */
export async function paperPdf(browser: Browser, heading: string, items: Array<{ n: number; stem: string; options: string[] }>): Promise<Buffer> {
  const page = await browser.newPage();
  const body = items
    .map((i) => `<p>${i.n}. ${i.stem}</p>${i.options.map((o, k) => `<p>${'ABCDE'[k]}. ${o}</p>`).join('')}`)
    .join('');
  await page.setContent(`<style>body{font:12pt Arial,Thonburi,sans-serif;margin:20mm}p{margin:0 0 2mm}</style><h3>${heading}</h3>${body}`);
  const pdf = await page.pdf({ format: 'A4' });
  await page.close();
  return pdf;
}

/**
 * Answers every Gemini call the handout makes: slide numbers from the deck, and the verifier's Verdicts.
 * Claims whose text contains `contradict` come back contradicted with a suggested fix; the rest are supported.
 */
export function geminiRouter(deck: Array<{ printed: string | null }>) {
  return async (route: import('@playwright/test').Route) => {
    const body = route.request().postDataJSON() as { contents: Array<{ parts: Array<{ text?: string }> }> };
    const texts = body.contents.flatMap((c) => c.parts).map((p) => p.text ?? '');
    const all = texts.join('\n');
    if (all.includes('Return one verdict for every claim')) {
      const claims = [...all.matchAll(/^- claim ([\w.-]+)[^:]*: (.*)$/gm)].map((m) => ({ id: m[1]!, text: m[2]! }));
      const verdicts = claims.map((c) => c.text.includes('contradict')
        ? { claim: c.id, verdict: 'contradicted', rationale: 'The cited page says the opposite.', quote: null, fix: 'The corrected wording from the page.' }
        : { claim: c.id, verdict: 'supported', rationale: 'The cited page states it.', quote: null, fix: null });
      return route.fulfill({ json: geminiJson({ verdicts }), headers: CORS });
    }
    const asked = texts.flatMap((t) => [...t.matchAll(/^PDF page (\d+):$/gm)].map((m) => Number(m[1])));
    return route.fulfill({ json: geminiJson({ pages: asked.map((n) => ({ page: n, printed: deck[n - 1]!.printed })) }), headers: CORS });
  };
}
