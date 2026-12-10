import { COMPANION } from '@knowsis/pipelines/companion';
import { reactive } from 'vue';
import { ai } from './ai.ts';

// Sign in with ChatGPT (#61). The Companion runs OpenAI's sign-in and keeps the tokens on this computer; the Studio
// asks it who is signed in and sends a Role's requests through it. No address, code or token ever reaches this page.
export const plan = reactive<{ state: 'out' | 'waiting' | 'in'; email: string | null; usable: boolean; note: string | undefined }>({
  state: 'out',
  email: null,
  usable: false,
  note: undefined,
});

const NO_ANSWER = 'The Knowsis App did not answer. Check that it is still running.';
const NOTES = {
  waiting: 'Finish signing in on OpenAI’s page, which the Knowsis App opened in your browser.',
  late: 'The sign-in was not finished in time. Choose Continue with ChatGPT to try again.',
  noUsage: 'This sign-in does not allow plan usage, so no Role can use it. Sign out, then sign in again and allow it on OpenAI’s page.',
  noModels: 'Signed in, but the Knowsis App listed no models for this plan, so no Role can use it yet. Update the Knowsis App.',
  unconfirmed: 'Signed out on this computer. OpenAI did not confirm that it ended the sign-in on its side.',
};

/** One call to the Companion; a refusal carries the Companion's own sentence. */
async function ask<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(`${COMPANION}${path}`, { method }).catch(() => undefined);
  const body = (await response?.json().catch(() => undefined)) as (T & { detail?: unknown }) | undefined;
  if (!response?.ok || !body) throw new Error(typeof body?.detail === 'string' ? body.detail : NO_ANSWER);
  return body;
}
const said = (error: unknown) => (error instanceof Error ? error.message : NO_ANSWER);

/** Asks who is signed in, and connects the plan while its sign-in allows plan usage. Answers whether somebody is. */
export async function readPlan(): Promise<boolean> {
  const { signedIn, email, planUsage } = await ask<{ signedIn: boolean; email: string | null; planUsage: boolean }>('/chatgpt');
  if (plan.state === 'waiting' && !signedIn) return false;
  Object.assign(plan, { state: signedIn ? 'in' : 'out', email, usable: signedIn && planUsage, note: signedIn && !planUsage ? NOTES.noUsage : undefined });
  if (!plan.usable) {
    delete ai.connections.chatgpt;
    return signedIn;
  }
  ai.connections.chatgpt = { baseURL: `${COMPANION}/chatgpt/v1` };
  // The plan's own list is what a Role may pick from; a Companion from before this route lists nothing.
  type Listed = Array<{ id?: unknown }>;
  const listed = await ask<{ models?: Listed; data?: Listed }>('/chatgpt/v1/models').catch(() => ({}) as { models?: Listed; data?: Listed });
  ai.choices.planModels = (listed.models ?? listed.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string');
  if (!ai.choices.planModels.length) plan.note = NOTES.noModels;
  return true;
}

/** Has the Companion open OpenAI's sign-in in the person's browser, then asks every two seconds, for three minutes, whether it is done. */
export async function signInPlan(): Promise<void> {
  try {
    const { started, detail } = await ask<{ started: boolean; detail?: string }>('/chatgpt/sign-in', 'POST');
    // Not started: a sign-in is already open in the browser, and the Companion says so.
    Object.assign(plan, { state: 'waiting', note: started ? NOTES.waiting : (detail ?? NOTES.waiting) });
    for (const until = Date.now() + 180_000; Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      if (await readPlan()) return;
    }
    Object.assign(plan, { state: 'out', note: NOTES.late });
  } catch (error) {
    Object.assign(plan, { state: 'out', note: said(error) });
  }
}

export async function signOutPlan(): Promise<void> {
  try {
    const { revoked } = await ask<{ revoked: boolean }>('/chatgpt/sign-out', 'POST');
    await readPlan();
    if (!revoked) plan.note = NOTES.unconfirmed;
  } catch (error) {
    plan.note = said(error);
  }
}
