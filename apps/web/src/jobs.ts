import { DeckJob, HandoutJob, LectureJob, Workspace } from '@synapse/pipelines';
import { createStore, get, set, del, keys } from 'idb-keyval';

// Jobs, lecture PDFs and page images live in this browser's IndexedDB, never on a server.
const jobs = createStore('synapse-jobs', 'jobs');
const files = createStore('synapse-files', 'files');

export async function saveJob(job: HandoutJob): Promise<void> {
  await set(job.id, JSON.parse(JSON.stringify(job)), jobs);
}

export async function loadJob(id: string): Promise<HandoutJob | undefined> {
  const raw = await get(id, jobs);
  const parsed = HandoutJob.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export async function listJobs(): Promise<HandoutJob[]> {
  const ids = (await keys(jobs)) as string[];
  const all = await Promise.all(ids.map(loadJob));
  return all.filter((j): j is HandoutJob => Boolean(j)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteJob(job: HandoutJob): Promise<void> {
  await del(job.id, jobs);
  await del(`pdf:${job.id}`, files);
  for (const p of job.source.pages) {
    await del(`full:${job.id}:${p.page}`, files);
    await del(`view:${job.id}:${p.page}`, files);
  }
}

export const putFile = (key: string, blob: Blob) => set(key, blob, files);

export async function fileBytes(key: string): Promise<Uint8Array> {
  const blob = (await get(key, files)) as Blob | undefined;
  if (!blob) throw new Error(`This Job's file ${key} is missing from this browser. Start the handout again.`);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function fileUrl(key: string): Promise<string | undefined> {
  const blob = (await get(key, files)) as Blob | undefined;
  return blob ? URL.createObjectURL(blob) : undefined;
}

const lectures = createStore('synapse-lectures', 'lectures');

export async function saveLecture(job: LectureJob): Promise<void> {
  await set(job.id, JSON.parse(JSON.stringify(job)), lectures);
}

export async function listLectures(): Promise<LectureJob[]> {
  const ids = (await keys(lectures)) as string[];
  const all = await Promise.all(ids.map(async (id) => LectureJob.safeParse(await get(id, lectures))));
  return all.flatMap((r) => (r.success ? [r.data] : [])).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const decks = createStore('synapse-decks', 'decks');

export async function saveDeck(job: DeckJob): Promise<void> {
  await set(job.id, JSON.parse(JSON.stringify(job)), decks);
}

export async function listDecks(): Promise<DeckJob[]> {
  const ids = (await keys(decks)) as string[];
  const all = await Promise.all(ids.map(async (id) => DeckJob.safeParse(await get(id, decks))));
  return all.flatMap((r) => (r.success ? [r.data] : [])).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const playground = createStore('synapse-playground', 'workspaces');

export async function saveWorkspace(ws: Workspace): Promise<void> {
  await set(ws.id, JSON.parse(JSON.stringify(ws)), playground);
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const ids = (await keys(playground)) as string[];
  const all = await Promise.all(ids.map(async (id) => Workspace.safeParse(await get(id, playground))));
  return all.flatMap((r) => (r.success ? [r.data] : [])).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
