// Assemble the Skill Pack: skills/<name>/SKILL.md plus the prompt and data it uses -> dist/skills/<name>/.
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

// prompts/PROVENANCE.md's table, by prompt folder: the repository and commit each prompt was copied from.
const provenance = new Map(
  [...readFileSync('prompts/PROVENANCE.md', 'utf8').matchAll(/^\| `([^`]+)` \| (.+?) \| ([0-9a-f]{40}) \| (\S+) \|/gm)].map(
    ([, folder, repo, commit, date]) => [folder, { repo, commit, date }],
  ),
);

const pack = {
  'knowsis-handout': ['prompts/handout/PROMPT.md', 'data/dramas/episodes.tsv', 'prompts/handout/study'],
  'knowsis-peer-tutoring-deck': ['prompts/peer-tutoring/PROMPT.md'],
  'knowsis-lecture-review': ['prompts/lecture-review/PROMPT.md'],
  'knowsis-case-presentation': ['prompts/case-presentation/PROMPT.md'],
  'knowsis-anki-cards': ['prompts/anki/PROMPT.md'],
  'knowsis-spot-trainer': ['prompts/anatomy-spot-trainer/PROMPT.md'],
  'knowsis-spot-qa': ['prompts/spot-qa/PROMPT.md'],
};

const out = 'dist/skills';
rmSync(out, { recursive: true, force: true });

let zipped = true;
for (const [name, files] of Object.entries(pack)) {
  const folder = files[0].split('/')[1];
  const source = provenance.get(folder);
  if (!source) {
    throw new Error(`${name}: prompts/PROVENANCE.md has no well-formed row for prompts/${folder} (| \`${folder}\` | repository | 40-character commit | date |), so the skill cannot name its source.`);
  }
  const dir = join(out, name);
  mkdirSync(join(dir, 'references'), { recursive: true });
  cpSync(join('skills', name, 'SKILL.md'), join(dir, 'SKILL.md'));
  appendFileSync(
    join(dir, 'SKILL.md'),
    `\n## Source\n\n\`references/PROMPT.md\` comes from ${source.repo} at commit ${source.commit} (${source.date}), as listed in prompts/PROVENANCE.md of KAOPUNnawit/knowsis.\n`,
  );
  for (const file of files) cpSync(file, join(dir, 'references', basename(file)), { recursive: true });
  try {
    execFileSync('zip', ['-qr', `${name}.zip`, name], { cwd: out, stdio: 'ignore' });
  } catch {
    zipped = false;
  }
}

console.log(`Built ${Object.keys(pack).length} skills in ${out}${zipped ? ', each with a .zip' : ' (no zip command: zip the folders yourself)'}.`);
