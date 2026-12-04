// Assemble the Skill Pack: skills/<name>/SKILL.md plus the prompt and data it uses -> dist/skills/<name>/.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

const pack = {
  'synapse-handout': ['prompts/handout/PROMPT.md', 'data/dramas/episodes.tsv', 'prompts/handout/study'],
  'synapse-peer-tutoring-deck': ['prompts/peer-tutoring/PROMPT.md'],
  'synapse-lecture-review': ['prompts/lecture-review/PROMPT.md'],
  'synapse-case-presentation': ['prompts/case-presentation/PROMPT.md'],
  'synapse-anki-cards': ['prompts/anki/PROMPT.md'],
  'synapse-spot-trainer': ['prompts/anatomy-spot-trainer/PROMPT.md'],
  'synapse-spot-qa': ['prompts/spot-qa/PROMPT.md'],
};

const out = 'dist/skills';
rmSync(out, { recursive: true, force: true });

let zipped = true;
for (const [name, files] of Object.entries(pack)) {
  const dir = join(out, name);
  mkdirSync(join(dir, 'references'), { recursive: true });
  cpSync(join('skills', name, 'SKILL.md'), join(dir, 'SKILL.md'));
  for (const file of files) cpSync(file, join(dir, 'references', basename(file)), { recursive: true });
  try {
    execFileSync('zip', ['-qr', `${name}.zip`, name], { cwd: out, stdio: 'ignore' });
  } catch {
    zipped = false;
  }
}

console.log(`Built ${Object.keys(pack).length} skills in ${out}${zipped ? ', each with a .zip' : ' (no zip command: zip the folders yourself)'}.`);
