# Lecture Kit

Web components that show a Knowsis Lecture Format file beside any video player. They are native custom elements in one file with no dependencies, so they work in plain HTML, Vue, Angular or React 19. In an older React, set `lecture` and `player` through a ref.

| Component | Shows |
| --- | --- |
| `<knowsis-transcript>` | Every line; pressing one plays from there |
| `<knowsis-chapters>` | The chapters |
| `<knowsis-summary>` | The overview and the key points |
| `<knowsis-quiz>` | The questions; a right answer opens its explanation, which plays the moment it was taught |

## Use it

1. Install it with `npm install @knowsis/lecture-kit`. On a page with no build step, use the one file `dist/lecture-kit.js` from the package; in this repository, `pnpm --filter @knowsis/lecture-kit build` writes it.
2. Make a Lecture Format file with `pnpm lecture <link or file>`, or download one from the Lecture screen.
3. Put the components on your page, then give each one the lecture and the player:

```js
import { mediaPlayer } from '@knowsis/lecture-kit'; // with no build step: './lecture-kit.js'

const lecture = await (await fetch('lecture.json')).json();
const player = mediaPlayer(document.querySelector('video'));
for (const part of document.querySelectorAll('knowsis-transcript, knowsis-quiz')) Object.assign(part, { lecture, player });
```

Three starters are in `packages/lecture-kit/examples` of [the repository](https://github.com/kaopunnawit/knowsis/tree/main/packages/lecture-kit/examples). Each needs your own `lecture.mp4`. To use the Vue or Angular starter outside the repository, copy the `examples` folder, since both read the sample lecture in `examples/html`, and set `@knowsis/lecture-kit` in the starter's `package.json` to the published version in place of `workspace:*`.

- `examples/html`: one page with no build step. Put the video beside `index.html`, run `pnpm --filter @knowsis/lecture-kit exec vite` and open `/examples/html/`.
- `examples/vue`: Vue 3 with video.js 8, as in el-player. Put the video in `examples/vue/public` and run `pnpm --filter @knowsis/example-vue dev`.
- `examples/angular`: Angular 21 with video.js 8. Put the video in `examples/angular/public` and run `pnpm --filter @knowsis/example-angular dev`.

## Players

| Player | Adapter |
| --- | --- |
| HTML5 video or audio, video.js 10 | `mediaPlayer(element)` |
| video.js 7 and 8 | `videoJsPlayer(player)` |
| YouTube IFrame API | `youTubePlayer(player)`, once the player is ready |

For another player, pass an object with `currentTime()`, `seek(seconds)` and `onTime(callback)`, where `onTime` returns a function that stops the callbacks.

## Style it

The components have no shadow root, so your page's CSS reaches everything in them. The line or chapter being played has `aria-current`. A pressed answer gets `data-answer="right"` or `data-answer="wrong"`.
