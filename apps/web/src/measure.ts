import type { Measure } from '@knowsis/pipelines';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Lays a rendered handout out in a hidden frame and lets the template's own script fit every page to A4, then
 * reports the pages it marked TOO LONG, the diagrams that failed and any equation error.
 */
export async function measureHandout(html: string, timeoutMs = 60_000): Promise<Measure> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:1200px;border:0;visibility:hidden';
  const loaded = new Promise((done) => frame.addEventListener('load', done, { once: true }));
  frame.srcdoc = html;
  document.body.append(frame);
  try {
    await loaded;
    const doc = frame.contentDocument!;
    const deadline = Date.now() + timeoutMs;
    // fit() stamps data-fit on every page once diagrams and equations are drawn.
    while (![...doc.querySelectorAll('.page')].every((p) => p.hasAttribute('data-fit'))) {
      if (Date.now() > deadline) throw new Error('The handout took too long to lay out.');
      await wait(100);
    }
    const pages = [...doc.querySelectorAll('.page')];
    return {
      overflow: pages.flatMap((p, i) => (p.getAttribute('data-overflow') === 'yes' ? [i] : [])),
      fit: pages.map((p) => p.getAttribute('data-fit')!),
      diagramErrors: pages.flatMap((p, i) => (p.querySelector('.mmd-err') ? [i] : [])),
      mathError: doc.body.dataset.mathError,
    };
  } finally {
    frame.remove();
  }
}
