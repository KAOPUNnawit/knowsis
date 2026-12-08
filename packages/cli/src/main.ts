import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Gateway, GatewayError, PRESETS, connectionsFromEnv, createGateway, envName, languageModel } from '@knowsis/ai';
import { LectureFormat } from '@knowsis/core';
import { COMPANION, LectureJob, checkLectureLink, fileLectureJob, newLectureJob, runCompanionJob, runLecture, seconds, stamp, youtubeId } from '@knowsis/pipelines';

const USAGE = `Usage: pnpm lecture <YouTube link | link for the Companion | media file> [options]

  --out <folder>       where the files go (default: lectures)
  --preset <id>        ${PRESETS.map((p) => p.id).join(', ')} (default: best)
  --duration <time>    the video's length, such as 1:38:05; needed for a YouTube link
  --browser <name>     a browser whose sign-in the Companion may use to fetch a link`;

type Env = Record<string, string | undefined>;

/** Turns one lecture into <out>/<id>.lecture.json, saving its Job as <out>/<id>.job.json after every step so a rerun resumes. Returns the exit code. */
export async function main(argv: string[], env: Env, gateway?: Gateway): Promise<number> {
  try {
    console.log(await lecture(argv, env, gateway));
    return 0;
  } catch (error) {
    // A missing key is named by its environment variable; the Studio's "AI connections" screen does not exist here.
    const missing = error instanceof GatewayError && error.problem === 'missing-key' && error.provider ? envName(error.provider) : undefined;
    console.error(missing ? `Set ${missing} in .env or the environment (.env.example lists the names).` : error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function lecture(argv: string[], env: Env, injected?: Gateway): Promise<string> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { out: { type: 'string', default: 'lectures' }, preset: { type: 'string', default: 'best' }, duration: { type: 'string' }, browser: { type: 'string' } },
  });
  const [input, ...extra] = positionals;
  if (!input || extra.length) throw new Error(USAGE);
  const preset = PRESETS.find((p) => p.id === values.preset);
  if (!preset) throw new Error(`No Preset ${values.preset}. Pick one of: ${PRESETS.map((p) => p.id).join(', ')}.`);
  const length = values.duration === undefined ? undefined : seconds(values.duration);
  if (values.duration !== undefined && !length) throw new Error(`--duration ${values.duration} is not a length. Write it as 1:38:05, 38:05 or a number of seconds.`);

  const video = youtubeId(input);
  const isFile = !video && !!statSync(input, { throwIfNoEntry: false })?.isFile();
  if (!video && !isFile && !/^https?:\/\//i.test(input)) throw new Error(`${input} is not a link or a file on this computer.\n${USAGE}`);

  // Fail on a missing key now, not after the Companion has spent an hour transcribing.
  const connections = connectionsFromEnv(env);
  const { roles } = preset;
  if (!injected) for (const choice of video ? [roles.transcriber, roles.writer] : [roles.writer]) languageModel(choice, connections);
  const gateway = injected ?? createGateway({ connections, roles, fallbacks: preset.fallbacks });

  // Two files may share a name in different folders, so a file's id carries a hash of its full path, as a link's does.
  const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 8);
  const id = video ?? (isFile ? `${basename(input, extname(input))}-${hash(resolve(input))}` : `link-${hash(input)}`);
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const jobPath = join(out, `${id}.job.json`);
  // The Job file is the checkpoint: a temporary file and a rename keep a stopped run from leaving half of one.
  const save = async (job: LectureJob) => {
    writeFileSync(`${jobPath}.tmp`, JSON.stringify(job));
    renameSync(`${jobPath}.tmp`, jobPath);
  };

  let job = readJob(jobPath);
  if (job && length && length !== job.durationSec) {
    throw new Error(`${jobPath} was started with a length of ${stamp(job.durationSec)}. Delete it to start this lecture again with ${stamp(length)}.`);
  }
  if (!job) {
    job = video ? await youtubeJob(input, id, length) : await companionJob(input, isFile, id, values.browser, length);
    await save(job);
  }

  const done = await runLecture(job, { gateway, save, progress: (text) => console.error(text) });
  const file = join(out, `${id}.lecture.json`);
  writeFileSync(file, JSON.stringify(LectureFormat.parse(done.lecture), null, 2));
  return file;
}

function readJob(path: string): LectureJob | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return LectureJob.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    throw new Error(`${path} is not a lecture Job this version can read. Delete it to start this lecture again.`);
  }
}

async function youtubeJob(input: string, id: string, length: number | undefined): Promise<LectureJob> {
  if (!length) throw new Error('Say how long the video is, for example --duration 1:38:05. The Lecture screen reads it from the player; the command line has no player.');
  const link = await checkLectureLink(input);
  if (!link.ok) throw new Error(link.message);
  return newLectureJob({ id, url: link.url, videoId: link.videoId, title: link.title ?? id, ...(link.channel ? { channel: link.channel } : {}), durationSec: length });
}

/** A file or a link the Companion reads: it transcribes on this computer, so only the analysis is left for a model. */
async function companionJob(input: string, isFile: boolean, id: string, browser: string | undefined, length: number | undefined): Promise<LectureJob> {
  const alive = await fetch(`${COMPANION}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);
  if (!alive) throw new Error('A file or a link needs the Companion, and it is not running. In another terminal, run: cd companion && uv run knowsis-companion serve');
  const form = new FormData();
  form.append(isFile ? 'path' : 'link', isFile ? resolve(input) : input);
  if (browser) form.append('browser', browser);
  let last = '';
  const got = await runCompanionJob(form, (_, message) => {
    if (message !== last) console.error((last = message));
  });
  const title = got.title ?? undefined;
  return fileLectureJob({
    id,
    name: isFile ? basename(input) : (title ?? 'Lecture'),
    ...(title ? { title } : {}),
    durationSec: length ?? got.durationSec ?? Math.max(1, ...got.segments.map((s) => s.end)),
    segments: got.segments,
    backend: got.backend ?? 'local Whisper',
  });
}
