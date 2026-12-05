// Served by the dev server for deck.spec.ts: renders the Engine's fixture deck on the app's own origin, so the
// student and tutor pages share localStorage and BroadcastChannel as a published deck's pages do.
import { renderDeck } from '@synapse/engines';
import { FIXTURE } from '../../../../packages/engines/src/deck/deck.fixture.ts';

const view = new URLSearchParams(location.search).get('view') === 'tutor' ? 'tutor' : 'student';
document.open();
document.write(renderDeck(FIXTURE, view));
document.close();
