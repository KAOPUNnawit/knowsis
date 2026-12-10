import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

// The Studio's history lists Jobs with what src/jobs.ts exports. A bundler puts a whole module in a chunk, so a schema
// that sits beside its Stage runners brings the runners, and through them the Engines (#361).
const ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
// Heavy: a Pipeline's runner module, any Engine module but the map's kinds, and the gateway with its provider libraries.
const HEAVY = [/^packages\/pipelines\/src\/\w+\/job\.ts$/, /^packages\/engines\/src\/(?!spot\/kinds\.ts$)/, /^packages\/ai\/src\/(?:index|gateway)\.ts$/];

const name = (file: string) => relative(ROOT, file).replaceAll('\\', '/');

/** A package's own path for one of its exports, such as packages/ai/src/catalog.ts for @knowsis/ai/catalog. */
function exported(spec: string): string {
  const [, pkg, sub] = /^@knowsis\/([^/]+)(\/.+)?$/.exec(spec)!;
  const exports = JSON.parse(readFileSync(resolve(ROOT, 'packages', pkg!, 'package.json'), 'utf8')).exports as Record<string, string>;
  return resolve(ROOT, 'packages', pkg!, exports[`.${sub ?? ''}`]!);
}

/** The file a relative import names, with or without its extension; an import that names no file fails the test. */
function local(from: string, spec: string): string {
  const base = resolve(dirname(from), spec.replace(/\?.*$/, ''));
  const found = [base, `${base}.ts`, resolve(base, 'index.ts')].find((path) => existsSync(path) && statSync(path).isFile());
  if (!found) throw new Error(`${name(from)} imports ${spec}, which names no file this test can follow.`);
  return found;
}

/**
 * The modules a module loads when it runs: each relative or @knowsis import and re-export that is not `import type`,
 * in either quote style and at any indent. `import('…')` is not one: a bundler gives it a chunk of its own.
 */
function imports(file: string): string[] {
  if (!file.endsWith('.ts')) return [];
  const text = readFileSync(file, 'utf8');
  return [...text.matchAll(/^[ \t]*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\bfrom\s+)?(['"])([^'"]+)\1/gm)].flatMap(([, , spec]) => {
    if (spec!.startsWith('.')) return [local(file, spec!)];
    return spec!.startsWith('@knowsis/') ? [exported(spec!)] : [];
  });
}

test('the Job schemas reach no Stage runner, no Engine and no model gateway', () => {
  const by = new Map<string, string | undefined>([[resolve(ROOT, 'packages/pipelines/src/jobs.ts'), undefined]]);
  for (const file of by.keys()) for (const next of imports(file)) if (!by.has(next)) by.set(next, file);
  const chain = (file: string): string => (by.get(file) ? `${chain(by.get(file)!)} > ${name(file)}` : name(file));
  const heavy = [...by.keys()].filter((file) => HEAVY.some((re) => re.test(name(file)))).map(chain);
  expect(heavy).toEqual([]);
});
