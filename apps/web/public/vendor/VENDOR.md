# Vendored libraries

Playground sites import these by bare name (`import * as THREE from 'three'`). The app copies the file into a site's workspace from its own origin; nothing is fetched from a CDN at run time. Each library is a single ES module file with no imports of its own.

| Name | File | Version | Licence | Source |
| --- | --- | --- | --- | --- |
| `three` | `three.js` | 0.187.0 (r187) | MIT, see `three.LICENSE` | npm `three@0.187.0`, `build/three.module.js` |

three.js stopped publishing a single-file module build in r171, when `three.module.js` began importing `three.core.js`. `three.js` here is the official build bundled and minified into one file, with the licence comment kept:

```sh
npm pack three@0.187.0 && tar -xzf three-0.187.0.tgz
npx esbuild@0.28.2 package/build/three.module.js --bundle --minify --format=esm --legal-comments=inline --outfile=three.js
```

SHA-256 of `three.js`: `ccf5fbb596958fef03e81d631b3316730d9146d0d1cb6a4e99b1fd2388cef573`.

To update a library, rebuild the file, change the version and hash here, and add the new name to `LIBRARIES` in `packages/pipelines/src/playground/workspace.ts`.
