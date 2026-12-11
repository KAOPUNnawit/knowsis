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
  const response = await fetch(new URL('/api/pull', baseURL), { method: 'POST', body: JSON.stringify({ model }) });
  if (!response.body) throw new Error(`Ollama did not download ${model} (HTTP ${response.status}).`);
  const layers = new Map<string, { done: number; total: number }>();
  let ready = false;
  const read = (line: string) => {
    if (!line.trim()) return;
    const event = JSON.parse(line) as { status?: string; error?: string; digest?: string; total?: number; completed?: number };
    if (event.error) throw new Error(`Ollama did not download ${model}: ${event.error}`);
    if (event.digest && event.total) {
      layers.set(event.digest, { done: event.completed ?? 0, total: event.total });
      const all = [...layers.values()];
      progress(all.reduce((n, l) => n + l.done, 0), all.reduce((n, l) => n + l.total, 0));
    }
    if (event.status === 'success') ready = true;
  };
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    const lines = (rest + chunk.value).split('\n');
    rest = lines.pop()!;
    lines.forEach(read);
  }
  read(rest);
  if (!ready) throw new Error(`The download of ${model} stopped before Ollama said it was ready. Press Download to try again.`);
}
