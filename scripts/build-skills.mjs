// Assemble the Skill Pack: skills/<name>/SKILL.md plus the prompt and data it uses -> dist/skills/<name>/.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

// prompts/PROVENANCE.md's table, by prompt folder: the repository and commit each prompt was copied from.
const provenance = new Map(
  [...readFileSync('prompts/PROVENANCE.md', 'utf8').matchAll(/^\| `([^`]+)` \| (.+?) \| ([0-9a-f]{40}) \| (\S+) \|/gm)].map(
    ([, folder, repo, commit, date]) => [folder, { repo, commit, date }],
  ),
);

const pack = {
  'knowsis-handout': ['prompts/handout/PROMPT.md', 'data/dramas/episodes.tsv', 'prompts/handout/study', 'prompts/handout/tools'],
  'knowsis-peer-tutoring-deck': ['prompts/peer-tutoring/PROMPT.md', 'prompts/peer-tutoring/engine'],
  'knowsis-lecture-review': ['prompts/lecture-review/PROMPT.md'],
  'knowsis-case-presentation': ['prompts/case-presentation/PROMPT.md', 'prompts/case-presentation/engine'],
  'knowsis-anki-cards': ['prompts/anki/PROMPT.md'],
  'knowsis-spot-trainer': ['prompts/anatomy-spot-trainer/PROMPT.md'],
  'knowsis-spot-qa': ['prompts/spot-qa/PROMPT.md'],
  'knowsis-playground': ['prompts/playground', 'apps/web/public/vendor/three.js', 'apps/web/public/vendor/three.LICENSE'],
};

// An entry's files as git tracks them, so an untracked or git-ignored file lying in a prompt folder never ships.
const tracked = (entry) => {
  const paths = execFileSync('git', ['ls-files', '-z', '--', entry], { encoding: 'utf8' }).split('\0').filter(Boolean);
  if (!paths.length) throw new Error(`${entry}: git tracks no file there, so the skill would hold nothing from it. Add the file with git add.`);
  return paths;
};

const out = 'dist/skills';
rmSync(out, { recursive: true, force: true });

let zipped = true;
for (const [name, files] of Object.entries(pack)) {
  // A skill's first entry is its prompt, or a folder of prompts; every PROVENANCE.md row at or inside it is a source.
  const top = files[0].split('/')[1];
  const sources = [...provenance].filter(([folder]) => folder === top || folder.startsWith(`${top}/`));
  if (!sources.length) {
    throw new Error(`${name}: prompts/PROVENANCE.md has no well-formed row for prompts/${top} or a folder inside it (| \`${top}\` | repository | 40-character commit | date |), so the skill cannot name its source.`);
  }
  const copied = (folder) => (folder === top ? `references/${basename(files[0])}` : `references/${folder}/`);
  const dir = join(out, name);
  mkdirSync(join(dir, 'references'), { recursive: true });
  cpSync(join('skills', name, 'SKILL.md'), join(dir, 'SKILL.md'));
  appendFileSync(
    join(dir, 'SKILL.md'),
    `\n## Source\n\n${sources.map(([folder, s]) => `\`${copied(folder)}\` comes from ${s.repo} at commit ${s.commit} (${s.date})`).join('; ')}, as listed in prompts/PROVENANCE.md of KAOPUNnawit/knowsis.\n`,
  );
  for (const file of files) {
    for (const path of tracked(file)) {
      const to = join(dir, 'references', basename(file), relative(file, path));
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(path, to);
    }
  }
  try {
    execFileSync('zip', ['-qr', `${name}.zip`, name], { cwd: out, stdio: 'ignore' });
  } catch {
    zipped = false;
  }
}

console.log(`Built ${Object.keys(pack).length} skills in ${out}${zipped ? ', each with a .zip' : ' (no zip command: zip the folders yourself)'}.`);
