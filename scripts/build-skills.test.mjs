import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repo = resolve(import.meta.dirname, '..');
const script = join(repo, 'scripts', 'build-skills.mjs');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

let scratch;
afterEach(() => rmSync(scratch, { recursive: true, force: true }));

// A small git repository holding only what the build reads, copied from what this repository tracks.
// Its name has a space and Thai letters, as a maintainer's folder may.
function fixture() {
  scratch = mkdtempSync(join(tmpdir(), 'knowsis build ทดสอบ-'));
  const paths = git(repo, 'ls-files', '-z', '--', '.gitattributes', '.gitignore', 'skills', 'prompts', 'data/dramas/episodes.tsv', 'apps/web/public/vendor')
    .split('\0')
    .filter(Boolean);
  git(scratch, 'init', '-q');
  for (const p of paths) {
    mkdirSync(dirname(join(scratch, p)), { recursive: true });
    cpSync(join(repo, p), join(scratch, p));
  }
  execFileSync('git', ['add', '--pathspec-from-file=-', '--pathspec-file-nul'], { cwd: scratch, input: paths.join('\0') });
  return scratch;
}

const build = (cwd) => execFileSync('node', [script], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

describe('build-skills', { timeout: 30_000 }, () => {
  it('copies files git tracks, and no untracked or git-ignored file from a copied folder', () => {
    const root = fixture();
    writeFileSync(join(root, 'prompts/playground/ocr.jsonl'), 'untracked');
    mkdirSync(join(root, 'prompts/playground/__pycache__'));
    writeFileSync(join(root, 'prompts/playground/__pycache__/x.cpython-312.pyc'), 'ignored');
    expect(git(root, 'status', '--porcelain', '--ignored', '--', 'prompts/playground')).toMatch(/\?\? .*ocr\.jsonl[\s\S]*!! .*__pycache__/);

    build(root);

    const copied = join(root, 'dist/skills/knowsis-playground/references/playground');
    expect(existsSync(copied)).toBe(true);
    for (const tracked of git(root, 'ls-files', '--', 'prompts/playground').split('\n').filter(Boolean)) {
      const rel = tracked.slice('prompts/playground/'.length);
      expect(readFileSync(join(copied, rel))).toEqual(readFileSync(join(root, tracked)));
    }
    expect(existsSync(join(copied, 'ocr.jsonl'))).toBe(false);
    expect(existsSync(join(copied, '__pycache__'))).toBe(false);
  });

  it('stops and names an entry that has no tracked file', () => {
    const root = fixture();
    git(root, 'rm', '-rq', '--cached', 'prompts/playground');
    expect(() => build(root)).toThrow(/prompts\/playground: git tracks no file there/);
  });
});
