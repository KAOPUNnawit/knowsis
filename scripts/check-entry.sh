#!/bin/bash
# Fails when the Job code, the Pipelines or the model gateway are in Knowsis Studio's first download (#278, #354), or
# when the sidebar's history brings the gateway, pdf.js or the handout runner (#361). Run it after `pnpm build`.
# App.vue reaches jobs.ts only through import(), and handouts.ts and pdf.js sit behind the screens that use them. The
# shell takes the catalog from @knowsis/ai/catalog and @knowsis/ai/automatic, and the Companion's address from
# @knowsis/pipelines/companion: the two packages' own indexes bring the provider libraries and every Pipeline. A plain
# import of any of them in App.vue, or in a module it imports plainly, puts it in the entry chunk, and the typecheck
# and the build still pass.
# Usage: check-entry.sh [dist folder]. With no folder, it reads apps/web/dist of the repository the script is in.
if [ -n "${1:-}" ]; then dist="$1"; else cd "$(dirname "$0")/.." || exit 1; dist=apps/web/dist; fi
# The entry chunk is about 235,000 bytes at #354: Vue, the router, Zod, the catalog and the shell. The index of
# @knowsis/ai adds about 960 kB, that of @knowsis/pipelines about 490 kB and pdf.js about 445 kB, so each crosses this.
# jobs.ts on top of the Pipelines adds about 20 kB, which only the chunk check below catches.
# Raise this when the shell itself grows.
ceiling=300000

entry="$(grep -o 'assets/index-[^"]*\.js' "$dist/index.html" 2>/dev/null | head -n 1)"
if [ -z "$entry" ]; then echo "check-entry: $dist/index.html names no assets/index-*.js. Run pnpm build first."; exit 1; fi
if [ ! -f "$dist/$entry" ]; then echo "check-entry: $dist/index.html names $entry, and that file is missing."; exit 1; fi
size="$(wc -c < "$dist/$entry" | tr -d ' ')"

failed=0
# The bundler names a chunk after its module and an 8-character hash; jobs-history-<hash>.js would not be jobs.ts.
if ! ls "$dist"/assets/jobs-????????.js >/dev/null 2>&1; then
  echo "check-entry: $dist/assets has no jobs-<hash>.js chunk, so jobs.ts is no longer a chunk of its own."
  echo "  Most likely it is in the first download ($entry, $size bytes): App.vue, or a module it imports plainly,"
  echo "  imports jobs.ts without import()."
  failed=1
fi
if [ "$size" -gt "$ceiling" ]; then
  echo "check-entry: $entry is $size bytes, over the ceiling of $ceiling bytes for the first download."
  echo "  Look for a plain import of @knowsis/ai, @knowsis/pipelines, handouts.ts, pdf.js or another large module that"
  echo "  App.vue now reaches."
  echo "  If the shell itself grew, raise the ceiling in scripts/check-entry.sh."
  failed=1
fi

# The sidebar's history (RecentJobs.vue) lists Jobs: it needs the Job store, not the model gateway (about 960 kB),
# pdf.js (about 445 kB) or the handout runner (about 155 kB) (#361). Everything its chunk imports plainly, less the
# entry, is about 495,500 bytes at #361, most of it the Pipelines that jobs.ts still brings; each of the three crosses
# this ceiling. Lower it when the Job schemas leave the Stage code.
history_ceiling=560000
history="$(node -e '
  const fs = require("fs"), dir = process.argv[1] + "/assets/", entry = process.argv[2];
  const root = fs.readdirSync(dir).find((f) => /^RecentJobs-.{8}\.js$/.test(f));
  if (!root) process.exit(2);
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file) || !fs.existsSync(dir + file)) return;
    seen.add(file);
    // A plain import or re-export of another chunk; import("./x.js") is not one.
    for (const [, next] of fs.readFileSync(dir + file, "utf8").matchAll(/(?:import|export)\s*(?:[^"\x27()]*?\bfrom\s*)?["\x27]\.\/([^"\x27]+\.js)["\x27]/g)) walk(next);
  };
  walk(root);
  seen.delete(entry);
  const sized = [...seen].map((f) => [fs.statSync(dir + f).size, f]).sort((a, b) => b[0] - a[0]);
  console.log(sized.reduce((sum, [n]) => sum + n, 0), sized.slice(0, 4).map(([n, f]) => f + " " + n).join(", "));
' "$dist" "${entry#assets/}")"
if [ -z "$history" ]; then
  echo "check-entry: $dist/assets has no RecentJobs-<hash>.js chunk, so the history is no longer a chunk of its own."
  failed=1
elif [ "${history%% *}" -gt "$history_ceiling" ]; then
  echo "check-entry: the history's chunks are ${history%% *} bytes, over the ceiling of $history_ceiling bytes."
  echo "  The largest: ${history#* }."
  echo "  Look for a plain import of @knowsis/ai (use @knowsis/ai/contract or /catalog), handouts.ts (use"
  echo "  handout-live.ts) or pdfjs-dist that RecentJobs.vue, jobs.ts or a module they import plainly now reaches."
  failed=1
fi
[ "$failed" = 0 ] && echo "check-entry: $entry is $size bytes (ceiling $ceiling), the Job code has its own chunk, and the history's chunks are ${history%% *} bytes (ceiling $history_ceiling)."
exit "$failed"
