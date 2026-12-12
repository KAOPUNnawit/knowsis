import { pullModel } from '@knowsis/ai/pull';
import { reactive } from 'vue';
import { ai } from './ai.ts';

/**
 * The models Knowsis is downloading into Ollama for this tab, one at a time: the one in flight with its bytes, the ones
 * after it, and why the last download stopped. Kept here, not on a screen, so a download goes on while the dialog is
 * closed or another screen is open, and both places that show the local Connection show the same one.
 */
export const pulls = reactive<{ model?: string; done: number; total: number; left: string[]; error?: string; ended: number }>({ done: 0, total: 0, left: [], ended: 0 });

/** Downloads each model through the local Connection's server; `ended` counts the downloads that have ended, for a screen to test the Connection again. */
export async function pullAll(models: string[]): Promise<void> {
  const baseURL = ai.connections.local?.baseURL;
  if (!baseURL || pulls.model) return;
  pulls.left = [...models];
  delete pulls.error;
  try {
    for (let model = pulls.left.shift(); model; model = pulls.left.shift()) {
      Object.assign(pulls, { model, done: 0, total: 0 });
      await pullModel(baseURL, model, (done, total) => Object.assign(pulls, { done, total }));
    }
  } catch (e) {
    pulls.error = e instanceof Error ? e.message : String(e);
  } finally {
    Object.assign(pulls, { model: undefined, left: [] });
    pulls.ended++;
  }
}

const GB = (bytes: number) => (bytes / 1e9).toFixed(1);
/** What the download in flight has done, in a line. */
export const pullLine = () =>
  pulls.model && (pulls.total ? `Downloading ${pulls.model}: ${GB(pulls.done)} of ${GB(pulls.total)} GB` : `Asking Ollama for ${pulls.model}…`);
