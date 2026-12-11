<script setup lang="ts">
import {
  type ConnectionTest,
  MODELS,
  type ModelChoice,
  PRESETS,
  PROVIDERS,
  type TestableProvider,
  SAME_FAMILY_WARNING,
  describeChoice,
  findModel,
  localSetup,
  testConnection,
  verifierFamily,
} from '@knowsis/ai';
import type { Role } from '@knowsis/core';
import { type VNode, computed, h, nextTick, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { AUTOMATIC, ai, anyConnection, choosePreset, missing, preset, roles, stuck } from '../ai.ts';
import { APP_DOWNLOAD } from '../brand.ts';
import { plan, readPlan, signInPlan, signOutPlan, unplacedNote } from '../chatgpt.ts';
import { detectCompanion, local } from '../companion.ts';
import { judge, judging, signIn, signOut } from '../judge.ts';
import { PROFILES, profileId } from '../profiles.ts';
import { TOKEN_URL, githubLogin, publishing } from '../publish.ts';

const ROLE_ROWS: Array<{ role: Role; label: string; does: string }> = [
  { role: 'planner', label: 'Planner', does: 'Reads the whole deck and plans the topics' },
  { role: 'writer', label: 'Writer', does: 'Writes the cited content' },
  { role: 'verifier', label: 'Verifier', does: 'Checks every claim blind, against its cited slide' },
  { role: 'transcriber', label: 'Transcriber', does: 'Thai speech with English terms' },
  { role: 'vision', label: 'Vision', does: 'Reads printed slide numbers and crops figures' },
  { role: 'coder', label: 'Coder', does: 'Builds Playground apps' },
  { role: 'fast', label: 'Fast', does: 'Titles and small formatting jobs' },
];

type KeyProvider = 'anthropic' | 'google' | 'openai' | 'openrouter';
const KEY_ROWS: Array<{ provider: KeyProvider; blurb: string; keysAt: string }> = [
  { provider: 'anthropic', blurb: 'Claude models, pay as you go', keysAt: 'https://console.anthropic.com/settings/keys' },
  { provider: 'google', blurb: 'Gemini models; reads public YouTube links directly; small free tier', keysAt: 'https://aistudio.google.com/apikey' },
  { provider: 'openai', blurb: 'GPT models, pay as you go', keysAt: 'https://platform.openai.com/api-keys' },
  { provider: 'openrouter', blurb: 'One key for many models, some free', keysAt: 'https://openrouter.ai/settings/keys' },
];

const drafts = reactive<Record<string, string>>({ local: ai.connections.local?.baseURL ?? 'http://localhost:11434/v1' });
const editing = ref<string | null>(null);
const tests = reactive<Partial<Record<TestableProvider, ConnectionTest | 'testing'>>>({});

// One answer for ADR 0004, whether Automatic, a Preset or a pick of the person's own filled the writer and verifier.
const family = computed(() => verifierFamily(roles.value));
const PICKERS = [AUTOMATIC, ...PRESETS];
const customised = computed(() => Object.keys(ai.choices.overrides).length);

const value = (c: ModelChoice) => `${c.provider}|${c.model}`;
const connected = (provider: string) =>
  provider === 'companion' ? false : Boolean(ai.connections[provider as keyof typeof ai.connections]);

// Every catalogued model, plus any model a local server reported and the models the ChatGPT plan listed, grouped by provider.
const groups = computed(() => {
  const listed = ai.choices.localModels
    .filter((id) => !MODELS.some((m) => m.provider === 'local' && m.id === id))
    .map((id) => ({ provider: 'local' as const, id, label: id }));
  const onPlan = ai.choices.planModels.map((id) => ({ provider: 'chatgpt' as const, id, label: findModel({ provider: 'chatgpt', model: id })?.label ?? id }));
  const all = [...MODELS, ...listed, ...onPlan];
  return Object.entries(PROVIDERS).map(([provider, name]) => ({
    provider,
    label: connected(provider) || provider === 'companion' ? name : `${name} (not connected)`,
    models: all.filter((m) => m.provider === provider),
  }));
});

function pick(role: Role, encoded: string) {
  const [provider, ...rest] = encoded.split('|');
  const model = rest.join('|');
  const fromPreset = preset.value.roles[role];
  const choice: ModelChoice =
    fromPreset && fromPreset.provider === provider && fromPreset.model === model ? fromPreset : ({ provider, model } as ModelChoice);
  const { [role]: _drop, ...others } = ai.choices.overrides;
  ai.choices.overrides = choice === fromPreset ? others : { ...others, [role]: choice };
}

function masked(provider: KeyProvider) {
  const connection = ai.connections[provider];
  return `····${connection && 'apiKey' in connection ? connection.apiKey.slice(-4) : ''}`;
}

async function save(provider: KeyProvider) {
  const key = (drafts[provider] ?? '').trim();
  if (!key) return;
  ai.connections[provider] = { apiKey: key };
  drafts[provider] = '';
  editing.value = null;
  await test(provider);
}

function remove(provider: KeyProvider | 'local') {
  delete ai.connections[provider];
  delete tests[provider];
}

async function saveLocal() {
  const address = (drafts.local ?? '').trim().replace(/\/+$/, '');
  try {
    new URL(address);
  } catch {
    tests.local = { ok: false, problem: 'unknown', message: 'That address is not a web address. Try http://localhost:11434/v1' };
    return;
  }
  ai.connections.local = { baseURL: address };
  await test('local');
}

async function test(provider: TestableProvider) {
  tests[provider] = 'testing';
  const prefer = Object.values(roles.value).find((c) => c?.provider === 'local')?.model;
  const plain = JSON.parse(JSON.stringify(ai.connections));
  const result = await testConnection(provider, plain, prefer ? { prefer } : {});
  tests[provider] = result;
  // A server whose context is too small still lists its models, so they can be picked once it is widened.
  if (provider === 'local' && result.models) ai.choices.localModels = result.models;
}

/** The last test's outcome in one plain sentence. */
function report(provider: TestableProvider): string | undefined {
  const t = tests[provider];
  if (!t || t === 'testing') return undefined;
  if (!t.ok) return t.message;
  const found = t.models ? `; ${t.models.length} models found` : '';
  return `${t.model} answered in ${(t.ms / 1000).toFixed(1)} s${found}`;
}

// What this computer still needs for local models, with the commands for its own system and this page's own address.
const UA = navigator.userAgent;
// A phone's own user agent names Mac or Linux too, and Ollama does not run on it.
const SYSTEM = /Android|iPhone|iPad/.test(UA) ? 'other' : /Windows/.test(UA) ? 'windows' : /Mac/.test(UA) ? 'mac' : 'linux';
const setup = computed(() => {
  const t = tests.local;
  if (!t || t === 'testing') return undefined;
  const steps = localSetup(t, { origin: location.origin, system: SYSTEM });
  // A server that works may be meant for another Preset, so its missing models are an offer, not a fault.
  return steps.length ? { steps, title: t.ok ? 'The Fully local Preset uses models this server does not have. With Ollama:' : 'What this computer still needs, with Ollama:' } : undefined;
});

const github = reactive<{ state: 'testing' | 'ok' | 'bad' | undefined; message: string | undefined }>({ state: undefined, message: undefined });
async function testGithub() {
  github.state = 'testing';
  try {
    github.message = `Signed in as ${await githubLogin(publishing.token)}`;
    github.state = 'ok';
  } catch (error) {
    github.message = error instanceof Error ? error.message : String(error);
    github.state = 'bad';
  }
}
async function saveGithub() {
  const token = (drafts.github ?? '').trim();
  if (!token) return;
  publishing.token = token;
  drafts.github = '';
  editing.value = null;
  await testGithub();
}
function removeGithub() {
  publishing.token = '';
  github.state = undefined;
  github.message = undefined;
}
const githubStatus = computed(() =>
  github.state === 'testing'
    ? { cls: 'tag', text: 'Testing…' }
    : github.state === 'ok'
      ? { cls: 'v v-ok', text: 'Connected' }
      : github.state === 'bad'
        ? { cls: 'v v-bad', text: 'Not working' }
        : { cls: 'tag', text: publishing.token ? 'Saved, not tested' : 'Not connected' },
);

// The ChatGPT sign-in is the Companion's, so the row has something to ask only once a Companion answers.
watch(() => local.version, (version) => version && void readPlan().catch(() => undefined), { immediate: true });
const planNote = computed(() => plan.note ?? unplacedNote(roles.value));
const planStatus = computed(() =>
  !local.version
    ? { cls: 'tag', text: 'Local only' }
    : plan.state === 'waiting'
      ? { cls: 'tag', text: 'Waiting for sign-in…' }
      : plan.state === 'out'
        ? { cls: 'tag', text: 'Not connected' }
        : plan.usable ? { cls: 'v v-ok', text: 'Connected' } : { cls: 'v v-bad', text: 'No plan usage' },
);

function status(provider: TestableProvider) {
  const t = tests[provider];
  if (t === 'testing') return { cls: 'tag', text: 'Testing…' };
  if (t?.ok) return { cls: 'v v-ok', text: 'Connected' };
  if (t && !t.ok) return { cls: 'v v-bad', text: 'Not working' };
  return connected(provider) ? { cls: 'tag', text: 'Saved, not tested' } : { cls: 'tag', text: 'Not connected' };
}

const FIRST_RUN = 'The first time, Windows asks before it runs: choose More info, then Run anyway.';
const NO_APP = `The Knowsis App is not running on this computer. Download it for Windows and open it, then reload this page. ${FIRST_RUN}`;
// What the local test said, in the card and in the dialog alike: what the computer still needs belongs here too.
const LocalReport = (): VNode | null => (report('local') ? h('span', { class: 'meta', role: 'status' }, report('local')) : null);

// The question of how to connect an AI (#399). Each way drives this screen's own sign-in, local model and key parts, and
// the dialog keeps nothing of its own. A link asks for it with ?connect, which is answered only when no AI is connected.
const WAYS = [
  { id: 'chatgpt', name: 'Sign in with ChatGPT', who: 'For people with a paid ChatGPT plan, such as Plus or Pro. Needs the Knowsis App on this computer.' },
  { id: 'local', name: PROVIDERS.local, who: 'For private or offline work. Needs a powerful computer, and making material can take a long time.' },
  { id: 'key', name: 'An API key', who: 'For people with an API key from Anthropic, Google, OpenAI or OpenRouter.' },
] as const;
type Way = (typeof WAYS)[number];
const connectEl = ref<HTMLDialogElement>();
const opener = ref<HTMLButtonElement>();
const way = ref<Way>();
const keyFor = ref<KeyProvider>('anthropic');
const tested = computed(() => (way.value?.id === 'local' ? 'local' : keyFor.value));
const busy = computed(() => tests[tested.value] === 'testing');

async function openConnect() {
  way.value = undefined;
  await nextTick();
  connectEl.value?.showModal();
}
// The keyboard goes back to this screen's button, which opened the dialog, or which opens it again when a link on
// another screen did.
const connectClosed = () => opener.value?.focus();
async function step(to: Way | undefined) {
  const left = way.value;
  way.value = to;
  if (to?.id === 'chatgpt') void detectCompanion();
  await nextTick();
  connectEl.value?.querySelector<HTMLElement>(to ? 'h3' : `[data-way="${left?.id}"]`)?.focus();
}
// The Knowsis App started while the ChatGPT way waits for it is noticed when the person comes back to this page.
const askAgain = () => way.value?.id === 'chatgpt' && !local.version && void detectCompanion();
window.addEventListener('focus', askAgain);
onUnmounted(() => window.removeEventListener('focus', askAgain));

const done = computed(() => {
  if (way.value?.id === 'chatgpt') return plan.usable;
  const t = way.value && tests[tested.value];
  return typeof t === 'object' && t.ok;
});
const and = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]);
// The screen's own notes point at its Roles table; inside the dialog, the table is behind it.
const planLine = computed(() => plan.note ?? (unplacedNote(roles.value) && 'Knowsis does not know this plan’s models yet, so Automatic gives them no Role. To use the plan, close this and pick one of its models for each Role in the Roles table.'));
const doneLine = computed(() =>
  missing.value.length
    ? `Connected, but your Roles also run on ${and(missing.value)}, which ${missing.value.length > 1 ? 'are' : 'is'} not connected. Close this and connect ${missing.value.length > 1 ? 'them' : 'it'}, or pick another Preset.`
    : stuck.value.length
      ? `Connected, but nothing you connected can fill the ${and(stuck.value)} yet. Close this and pick a model in the Roles table, or connect another AI.`
      : 'Connected. Knowsis can make a handout now.',
);

const route = useRoute();
const router = useRouter();
// Answered once the site has said whether this is a judge's session: a judge's AI is Knowsis's. The address loses the
// question, so a reload asks nothing.
watch([() => route.query.connect, () => judge.state], async ([asked, state]) => {
  if (asked === undefined || state === 'checking') return;
  await router.replace({ query: {} });
  if (!anyConnection.value) await openConnect();
}, { immediate: true });
</script>

<template>
  <header class="head">
    <div>
      <p class="crumbs"><span>Settings</span></p>
      <h1>AI connections</h1>
      <p class="lede">
        Knowsis asks for a role, never a specific model. Choose who fills each role; your keys stay on this device and
        go only to the provider.
      </p>
    </div>
    <button v-if="!judging" ref="opener" class="btn" type="button" @click="openConnect">Choose how to connect</button>
  </header>

  <dialog ref="connectEl" class="sheet pad ask connect" aria-labelledby="connect-h" @close="connectClosed">
    <div class="stack">
      <h2 id="connect-h">How do you want to connect an AI?</h2>
      <template v-if="!way">
        <button v-for="(w, i) in WAYS" :key="w.id" class="way" type="button" :data-way="w.id" :autofocus="i === 0" @click="step(w)">
          <b>{{ w.name }}</b><span class="meta">{{ w.who }}</span>
        </button>
        <div class="actions"><button class="btn btn-quiet" type="button" @click="connectEl?.close()">Not now</button></div>
      </template>
      <template v-else>
        <h3 tabindex="-1">{{ way.name }}</h3>
        <template v-if="way.id === 'chatgpt'">
          <template v-if="local.checked && !local.version">
            <p>The Knowsis App is not running on this computer. Download it for Windows and open it, then come back to this page. {{ FIRST_RUN }}</p>
            <a class="btn" :href="APP_DOWNLOAD">Download the Knowsis App</a>
          </template>
          <p v-if="planLine" class="meta" role="status">{{ planLine }}</p>
          <div class="actions">
            <button v-if="plan.state === 'in'" class="btn" type="button" aria-label="Sign out of ChatGPT" @click="signOutPlan">Sign out</button>
            <button v-else class="btn" type="button" :disabled="!local.version || plan.state === 'waiting'" @click="signInPlan">Continue with ChatGPT</button>
          </div>
        </template>
        <form v-else-if="way.id === 'local'" @submit.prevent="saveLocal">
          <p>Start Ollama, LM Studio or another OpenAI-compatible server on this computer, then save its address and test it. The address filled in is Ollama’s. LM Studio uses a different one, so paste LM Studio’s own address instead.</p>
          <label class="field">Model server address<input v-model="drafts.local" class="select mono" type="url" spellcheck="false" /></label>
          <div class="actions"><button class="btn" type="submit" :disabled="busy">Save and test</button></div>
          <LocalReport />
        </form>
        <form v-else @submit.prevent="save(keyFor)">
          <p>A Claude Pro or Google AI Pro plan does not include an API key: a key is made in the provider’s developer console and billed apart from the plan.</p>
          <label class="field">Provider
            <select v-model="keyFor" class="select">
              <option v-for="row in KEY_ROWS" :key="row.provider" :value="row.provider">{{ PROVIDERS[row.provider] }}</option>
            </select>
          </label>
          <label class="field">{{ PROVIDERS[keyFor] }} API key
            <input v-model="drafts[keyFor]" class="select" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your API key" />
          </label>
          <div class="actions">
            <a class="btn btn-quiet" :href="KEY_ROWS.find((r) => r.provider === keyFor)!.keysAt" target="_blank" rel="noopener">Get a key</a>
            <button class="btn" type="submit" :disabled="busy || !drafts[keyFor]?.trim()">Save and test</button>
          </div>
          <p v-if="report(keyFor)" class="meta" role="status">{{ report(keyFor) }}</p>
        </form>
        <p v-if="busy && way.id !== 'chatgpt'" class="meta" role="status">Testing…</p>
        <p v-if="done" class="done inset" role="status">{{ doneLine }}</p>
        <div class="actions">
          <button class="btn btn-quiet" type="button" @click="step(undefined)">Back</button>
          <button class="btn" :class="{ 'btn-primary': done }" type="button" @click="connectEl?.close()">{{ done ? 'Done' : 'Close' }}</button>
        </div>
      </template>
    </div>
  </dialog>

  <section v-if="judge.state === 'signed-out' || judging" class="section" aria-labelledby="judge-h">
    <div class="section-h">
      <h2 id="judge-h">Judge access</h2>
      <span class="muted">For pitch judges</span>
    </div>
    <div class="sheet rows">
      <div class="row">
        <div class="what">
          <template v-if="judging">
            <b>Judge mode: AI runs on Knowsis’s account</b>
            <span class="meta">
              Every Role uses the Balanced Preset, through Knowsis’s server to Anthropic and Google. Your own keys stay
              saved on this device for when you sign out.
            </span>
          </template>
          <template v-else>
            <b>Have a judge code?</b>
            <span class="meta">Enter it to try Knowsis on its own account, with no keys of your own.</span>
            <form class="key-form" @submit.prevent="signIn(drafts.judge ?? ''), (drafts.judge = '')">
              <label class="sr" for="judge-code">Judge code</label>
              <input id="judge-code" v-model="drafts.judge" class="select" type="password" autocomplete="off" spellcheck="false" placeholder="Judge code" />
              <button class="btn" type="submit">Sign in</button>
            </form>
            <span v-if="judge.message" class="meta" role="status">{{ judge.message }}</span>
          </template>
        </div>
        <template v-if="judging">
          <span class="v v-ok">Signed in</span>
          <button class="btn" type="button" @click="signOut">Sign out</button>
        </template>
      </div>
    </div>
  </section>

  <section class="section" aria-labelledby="preset-h">
    <div class="section-h">
      <h2 id="preset-h">Preset</h2>
      <span class="muted">{{ customised ? `${customised} role${customised > 1 ? 's' : ''} changed from ${preset.name}` : preset.use }}</span>
    </div>
    <div class="seg" role="group" aria-label="Preset">
      <button
        v-for="p in PICKERS"
        :key="p.id"
        type="button"
        :aria-pressed="p.id === preset.id"
        :disabled="judging"
        @click="choosePreset(p.id)"
      >
        {{ p.name }}
      </button>
    </div>
  </section>

  <section class="section" aria-labelledby="profile-h">
    <div class="section-h">
      <h2 id="profile-h">Specialty profile</h2>
      <span class="muted">Sets the subject colours, exam labels and Hook source of new handouts.</span>
    </div>
    <select v-model="profileId" class="select" aria-label="Specialty profile">
      <option v-for="p in PROFILES" :key="p.id" :value="p.id">{{ p.name }}</option>
    </select>
  </section>

  <section class="section" aria-labelledby="roles-h">
    <div class="section-h">
      <h2 id="roles-h">Roles</h2>
      <span class="muted">The verifier should come from a different model family than the writer</span>
    </div>
    <div class="sheet scroll">
      <table class="table roles-table">
        <thead>
          <tr><th scope="col">Role</th><th scope="col">Model</th><th scope="col">What it does</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in ROLE_ROWS" :key="row.role">
            <td><b>{{ row.label }}</b></td>
            <td>
              <span class="role-pick">
                <select
                  class="select"
                  :aria-label="`${row.label} model`"
                  :value="roles[row.role] ? value(roles[row.role]!) : ''"
                  :disabled="judging"
                  @change="pick(row.role, ($event.target as HTMLSelectElement).value)"
                >
                  <option v-if="!roles[row.role]" value="" disabled>Nothing connected fills this Role</option>
                  <optgroup v-for="g in groups.filter((x) => x.models.length)" :key="g.provider" :label="g.label">
                    <option v-for="m in g.models" :key="m.id" :value="`${m.provider}|${m.id}`">
                      {{ m.provider === roles[row.role]?.provider && m.id === roles[row.role]?.model ? describeChoice(roles[row.role]!) : m.label }}
                    </option>
                  </optgroup>
                </select>
                <template v-if="row.role === 'verifier'">
                  <span v-if="family === 'same'" class="v v-warn">Same family as the writer</span>
                  <span v-else-if="family === 'other'" class="v v-ok">Other family</span>
                </template>
              </span>
            </td>
            <td class="muted">{{ row.does }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="family === 'same'" class="inset" role="status">{{ SAME_FAMILY_WARNING }}</p>
  </section>

  <div class="cols">
    <section class="col-wide" aria-labelledby="prov-h">
      <h2 id="prov-h">Providers</h2>
      <div class="sheet rows">
        <div v-for="row in KEY_ROWS" :key="row.provider" class="row">
          <div class="what">
            <b>{{ PROVIDERS[row.provider] }}</b>
            <span class="meta">
              <template v-if="connected(row.provider)"><span class="mono">{{ masked(row.provider) }}</span> · </template>
              {{ row.blurb }}
            </span>
            <span v-if="report(row.provider)" class="meta" role="status">{{ report(row.provider) }}</span>
            <form v-if="editing === row.provider" class="key-form" @submit.prevent="save(row.provider)">
              <label class="sr" :for="`key-${row.provider}`">{{ PROVIDERS[row.provider] }} API key</label>
              <input
                :id="`key-${row.provider}`"
                v-model="drafts[row.provider]"
                class="select"
                type="password"
                autocomplete="off"
                spellcheck="false"
                placeholder="Paste your API key"
              />
              <button class="btn" type="submit">Save and test</button>
              <a class="meta" :href="row.keysAt" target="_blank" rel="noopener">Get a key</a>
            </form>
          </div>
          <span :class="status(row.provider).cls">{{ status(row.provider).text }}</span>
          <span class="actions">
            <template v-if="connected(row.provider)">
              <button class="btn" type="button" :disabled="tests[row.provider] === 'testing'" @click="test(row.provider)">Test</button>
              <button class="btn" type="button" @click="remove(row.provider)">Remove key</button>
            </template>
            <button v-else-if="editing !== row.provider" class="btn" type="button" @click="editing = row.provider">Add key</button>
          </span>
        </div>

        <div class="row">
          <div class="what">
            <b>ChatGPT Plus or Pro</b>
            <span class="meta">
              <template v-if="plan.state === 'in'">Signed in as {{ plan.email ?? 'your ChatGPT account' }} · </template>
              Official Sign in with ChatGPT; comes with the Knowsis App
            </span>
            <span v-if="planNote" class="meta" role="status">{{ planNote }}</span>
            <span v-if="local.checked && !local.version" class="meta">{{ NO_APP }}</span>
          </div>
          <span :class="planStatus.cls">{{ planStatus.text }}</span>
          <a v-if="local.checked && !local.version" class="btn" :href="APP_DOWNLOAD">Download the Knowsis App</a>
          <button v-if="plan.state === 'in'" class="btn" type="button" aria-label="Sign out of ChatGPT" @click="signOutPlan">Sign out</button>
          <button v-else class="btn" type="button" :disabled="!local.version || plan.state === 'waiting'" @click="signInPlan">Continue with ChatGPT</button>
        </div>

        <div class="row">
          <div class="what">
            <b>Models on your computer</b>
            <span class="meta">Ollama, LM Studio or any OpenAI-compatible server</span>
            <form class="key-form" @submit.prevent="saveLocal">
              <label class="sr" for="local-url">Model server address</label>
              <input id="local-url" v-model="drafts.local" class="select mono" type="url" spellcheck="false" />
              <button class="btn" type="submit">Save and test</button>
            </form>
            <span v-if="report('local')" class="meta" role="status">{{ report('local') }}</span>
            <div v-if="setup" class="setup small">
              <span>{{ setup.title }}</span>
              <ol>
                <li v-for="step in setup.steps" :key="step.text">
                  {{ step.text }}
                  <a v-if="step.link" :href="step.link.href" target="_blank" rel="noopener">{{ step.link.text }}</a>
                  <code v-for="line in step.commands" :key="line" class="mono">{{ line }}</code>
                </li>
              </ol>
              <span>Then press Save and test again.</span>
            </div>
          </div>
          <span :class="status('local').cls">{{ status('local').text }}</span>
          <button v-if="ai.connections.local" class="btn" type="button" @click="remove('local')">Forget</button>
        </div>
      </div>
    </section>

    <section class="col-wide" aria-labelledby="pub-h">
      <h2 id="pub-h">Publishing</h2>
      <div class="sheet rows">
        <div class="row">
          <div class="what">
            <b>GitHub</b>
            <span class="meta">
              <template v-if="publishing.token"><span class="mono">····{{ publishing.token.slice(-4) }}</span> · </template>
              Publishes study pages to GitHub Pages. Use a fine-grained token for all repositories with Administration, Contents and Pages set to read and write.
            </span>
            <span v-if="github.message" class="meta" role="status">{{ github.message }}</span>
            <form v-if="editing === 'github'" class="key-form" @submit.prevent="saveGithub">
              <label class="sr" for="key-github">GitHub token</label>
              <input id="key-github" v-model="drafts.github" class="select" type="password" autocomplete="off" spellcheck="false" placeholder="Paste a fine-grained token" />
              <button class="btn" type="submit">Save and test</button>
              <a class="meta" :href="TOKEN_URL" target="_blank" rel="noopener">Make a token</a>
            </form>
          </div>
          <span :class="githubStatus.cls">{{ githubStatus.text }}</span>
          <span class="actions">
            <template v-if="publishing.token">
              <button class="btn" type="button" :disabled="github.state === 'testing'" @click="testGithub">Test</button>
              <button class="btn" type="button" @click="removeGithub">Remove token</button>
            </template>
            <button v-else-if="editing !== 'github'" class="btn" type="button" @click="editing = 'github'">Add token</button>
          </span>
        </div>
      </div>
    </section>

    <aside class="col-narrow notes" aria-label="Notes">
      <section class="inset stack" aria-labelledby="pack-h">
        <h3 id="pack-h">Have Claude Pro or Google AI Pro?</h3>
        <p>
          Those plans can’t be used inside other apps. Run the same pipelines with the Knowsis Skill Pack inside Claude
          Code, claude.ai, Antigravity or Gemini CLI.
        </p>
        <a class="btn" href="https://github.com/KAOPUNnawit/knowsis-skills" target="_blank" rel="noopener">Get the Skill Pack</a>
      </section>
      <section class="sheet pad stack" aria-labelledby="where-h">
        <h3 id="where-h">Where your keys go</h3>
        <p class="muted small">
          Keys are saved in this browser only. Each one is sent only to its own provider, in a request header, never
          through Knowsis’s server. Remove a key here, or clear this site’s data, to delete it.
        </p>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.role-pick { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.role-pick .select { max-width: 100%; }
@media (max-width: 640px) {
  .roles-table th:nth-child(3), .roles-table td:nth-child(3) { display: none; }
  .roles-table td:nth-child(2) { width: 100%; }
  .role-pick .select { width: 100%; }
}
.key-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
.key-form input { flex: 1 1 220px; min-width: 0; }
.notes { display: flex; flex-direction: column; gap: 16px; }
.stack { display: flex; flex-direction: column; gap: 10px; }
.small { font-size: 13.5px; }
.connect { width: min(520px, calc(100vw - 32px)); }
.connect .meta { font-size: 13.5px; color: var(--ink-2); }
.way { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 12px 14px; border: 1px solid var(--rule-2); border-radius: 8px; background: var(--sheet); color: var(--ink); font: inherit; text-align: left; cursor: pointer; }
.way:hover { border-color: var(--ink-2); }
.field { display: flex; flex-direction: column; gap: 6px; }
.setup { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.setup ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.setup code { display: block; margin-top: 4px; padding: 6px 10px; background: var(--inset); border-radius: 6px; overflow-wrap: anywhere; user-select: all; }
</style>
