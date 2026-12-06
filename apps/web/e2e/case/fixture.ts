// Served by the dev server for the case specs: draws the fixture case with the Engine on the app's own origin, so the
// student and tutor pages share localStorage and BroadcastChannel as a published case's pages do. ?reference=1 draws it
// from the source repo's own pages instead (its slides.js, run by its own app.js), and ?hostile=1 puts script into every
// text field. ?view=tutor gives the tutor page; ?pdf=1 is the Engine's own static view with every answer open.
import { renderCase } from '@knowsis/engines';
import { FIXTURE, hostile } from '../../../../packages/engines/src/case/case.fixture.ts';
import slides from '../../../../packages/engines/src/case/acute-limb-ischemia.slides.js?raw';
import app from '../../../../prompts/case-presentation/engine/app.js?raw';
import config from '../../../../prompts/case-presentation/engine/config.js?raw';
import indexHtml from '../../../../prompts/case-presentation/engine/index.html?raw';
import css from '../../../../prompts/case-presentation/engine/style.css?raw';
import tutorHtml from '../../../../prompts/case-presentation/engine/tutor.html?raw';

const params = new URLSearchParams(location.search);
const tutor = params.get('view') === 'tutor';

// The source repo's page with its files inlined; its QR data and live layer are left out, as no text depends on them.
const files: Record<string, string> = { 'config.js': config, 'qr-data.js': 'window.ALI_QR = { start: { n: 1, d: "" } };', 'slides.js': slides, 'app.js': app };
const reference = (tutor ? tutorHtml : indexHtml)
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, file: string) => (files[file] ? `<script>${files[file]}</script>` : ''));

document.open();
document.write(params.has('reference') ? reference : renderCase(params.has('hostile') ? hostile(FIXTURE) : FIXTURE, tutor ? 'tutor' : 'student'));
document.close();
