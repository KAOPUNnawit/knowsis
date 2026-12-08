#!/bin/bash
# Fails when the Job code is in Knowsis Studio's first download (#278). Run it after `pnpm build`.
# App.vue reaches jobs.ts only through import(), and handouts.ts and pdf.js sit behind the screens that use them. A
# plain import of any of them in App.vue, or in a module it imports plainly, puts it in the entry chunk, and the
# typecheck, the build and the screen tests all still pass.
# Usage: check-entry.sh [dist folder]. With no folder, it reads apps/web/dist of the repository the script is in.
if [ -n "${1:-}" ]; then dist="$1"; else cd "$(dirname "$0")/.." || exit 1; dist=apps/web/dist; fi
# The entry chunk is about 1,650,000 bytes at #278. A plain import of pdf.js adds about 445 kB and one of handouts.ts
# about 627 kB, so either crosses this. jobs.ts alone adds about 20 kB, which only the chunk check below catches.
# Raise this when the shell itself grows.
ceiling=1750000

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
  echo "  Look for a plain import of handouts.ts, pdf.js or another large module that App.vue now reaches."
  echo "  If the shell itself grew, raise the ceiling in scripts/check-entry.sh."
  failed=1
fi
[ "$failed" = 0 ] && echo "check-entry: $entry is $size bytes (ceiling $ceiling), and the Job code has its own chunk."
exit "$failed"
