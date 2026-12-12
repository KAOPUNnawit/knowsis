/**
 * Downloads a model into Ollama through Ollama's own API, so a person needs no terminal. Ollama sends a line of JSON per
 * step, and a line per layer with its bytes so far; `progress` gets the bytes of all layers. Resolves once Ollama says
 * the model is ready, and rejects with Ollama's own words.
 */
export async function pullModel(
  baseURL: string,
  model: string,
  progress: (done: number, total: number) => void,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): Promise<void> {
  const response = await fetch(new URL('/api/pull', baseURL), { method: 'POST', body: JSON.stringify({ model }) }).catch(() => {
    throw new Error(`Knowsis could not reach Ollama to download ${model}. Check that Ollama is still running, then try again.`);
  });
  // Another server at the address answers with its own page, or with JSON of its own shape.
  const notOllama = new Error(`The server at that address did not answer as Ollama does (HTTP ${response.status}), so Knowsis cannot download ${model} through it. Use Ollama, or download the model in your server's own app.`);
  if (!response.body) throw notOllama;
  const layers = new Map<string, { done: number; total: number }>();
  let ready = false;
  // Whether any line carried Ollama's `status`: a stream without one was never Ollama's.
  let ollama = false;
  const read = (line: string) => {
    if (!line.trim()) return;
    let event: { status?: string; error?: unknown; digest?: string; total?: number; completed?: number };
    try {
      event = JSON.parse(line);
    } catch {
      throw notOllama;
    }
    // `null` or a number is JSON too, but never a line of Ollama's.
    if (!event || typeof event !== 'object') throw notOllama;
    if (typeof event.status === 'string') ollama = true;
    // Ollama's first error comes with a failing HTTP status, a later one after its own lines. LM Studio answers 200 with
    // an `error` of its own, which is not Ollama's.
    if (typeof event.error === 'string' && (!response.ok || ollama)) throw new Error(`Ollama did not download ${model}: ${event.error}`);
    if (event.error !== undefined || (!response.ok && !event.status)) throw notOllama;
    if (event.digest && event.total) {
      layers.set(event.digest, { done: event.completed ?? 0, total: event.total });
      const all = [...layers.values()];
      progress(all.reduce((n, l) => n + l.done, 0), all.reduce((n, l) => n + l.total, 0));
    }
    if (event.status === 'success') ready = true;
  };
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  // A stream that breaks partway, as when Ollama quits, fails with the browser's own words, such as "network error".
  const next = () =>
    reader.read().catch(() => {
      throw new Error(`The download of ${model} stopped: Knowsis lost its connection to Ollama. Check that Ollama is still running, then press Download to try again.`);
    });
  let rest = '';
  for (let chunk = await next(); !chunk.done; chunk = await next()) {
    const lines = (rest + chunk.value).split('\n');
    rest = lines.pop()!;
    lines.forEach(read);
  }
  read(rest);
  if (!ollama) throw notOllama;
  if (!ready) throw new Error(`The download of ${model} stopped before Ollama said it was ready. Press Download to try again.`);
}
