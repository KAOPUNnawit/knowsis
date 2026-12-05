// Served by the dev server for the deck specs: renders the Engine's fixture deck on the app's own origin, so the
// student and tutor pages share localStorage and BroadcastChannel as a published deck's pages do. ?view=ac-pdf gives
// the AC-based learning PDF's page, and ?deck=long the larger deck.
import { renderDeck, renderDeckPdf } from '@synapse/engines';
import { FIXTURE, LONG_FIXTURE } from '../../../../packages/engines/src/deck/deck.fixture.ts';

const params = new URLSearchParams(location.search);
const doc = params.get('deck') === 'long' ? LONG_FIXTURE : FIXTURE;
const pdfLink = { href: 'https://example.github.io/cvs1-deck/cvs1-ac-based-learning.pdf', caption: 'Scan to download AC-based learning (PDF)', label: 'cvs1-ac-based-learning.pdf', download: true };
document.open();
document.write(
  params.get('view') === 'ac-pdf'
    ? renderDeckPdf(doc, 'ac', { links: [...FIXTURE.links!, pdfLink] })
    : renderDeck(doc, params.get('view') === 'tutor' ? 'tutor' : 'student'),
);
document.close();
