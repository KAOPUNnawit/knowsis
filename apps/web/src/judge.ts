import { computed, reactive } from 'vue';

/**
 * Judge mode, for pitch judges: the access code the owner hands out opens a session on Knowsis's Vercel site, and every
 * Role then runs on Knowsis's account through /api. 'unavailable' where /api/session does not exist (GitHub Pages, the
 * dev server). The person's own keys and choices stay saved and come back on sign-out.
 */
export const judge = reactive<{ state: 'checking' | 'unavailable' | 'signed-out' | 'signed-in'; message: string }>({
  state: 'checking',
  message: '',
});
export const judging = computed(() => judge.state === 'signed-in');

async function session(init?: RequestInit) {
  try {
    const response = await fetch('/api/session', init);
    return { status: response.status, body: (await response.json()) as { role?: string; error?: string } };
  } catch {
    return { status: 0, body: {} };
  }
}

/** The session's answer sets the state; `quiet` leaves out the reason, which only a sign-in attempt shows. */
function settle({ status, body }: Awaited<ReturnType<typeof session>>, quiet = false) {
  judge.state = body.role === 'judge' ? 'signed-in' : status === 401 || status === 503 ? 'signed-out' : 'unavailable';
  judge.message = quiet ? '' : (body.error ?? '');
}

export async function signIn(code: string) {
  settle(await session({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }));
}

/** Signs in from a ?judge=CODE link, taking the code out of the address bar first, or asks whether a session is open. */
export async function checkJudge() {
  const url = new URL(location.href);
  const code = url.searchParams.get('judge');
  if (code === null) return settle(await session(), true);
  url.searchParams.delete('judge');
  history.replaceState(history.state, '', url);
  await signIn(code);
}

export async function signOut() {
  await session({ method: 'DELETE' });
  judge.state = 'signed-out';
}
