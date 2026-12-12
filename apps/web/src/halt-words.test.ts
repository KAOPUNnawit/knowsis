import { DeckJob, HandoutJob, LectureJob, newDeckJob, newHandoutJob, newLectureJob } from '@knowsis/pipelines';
import { describe, expect, it } from 'vitest';
import { SAYS, rowSays } from './halt-words.ts';

const source = { id: 's1', name: 'Heme.pdf', pageCount: 1, pages: [{ page: 1, text: 'Heme', landscape: true }] };
const handout = (extra: object = {}) => HandoutJob.parse({ ...newHandoutJob('h1', source), ...extra });
const deck = (extra: object = {}) => DeckJob.parse({ ...newDeckJob('d1', [source], { course: 'CVS I', brand: 'Peer' }), ...extra });
const lecture = (extra: object = {}) => LectureJob.parse({ ...newLectureJob({ id: 'l1', url: 'a.mp4', title: 'EP1', durationSec: 60 }), ...extra });

// Once a Pause or Stop has ended a turn, the line beside the buttons names what takes the Job up in that place.
describe('what the line beside Pause and Stop says, by where it is', () => {
  it("on a Job's own screen, names its Continue and its Start again", () => {
    expect(SAYS.screen).toEqual({ pause: 'Paused. Continue takes it up at the Stage it was in.', stop: 'Stopped. Nothing continues it until you start it again.' });
  });

  it("on a Library row, which has no Continue, sends the person to the Job's screen", () => {
    const words = { pause: 'Paused. Continue on its screen takes it up at the Stage it was in.', stop: 'Stopped. Nothing continues it until you start it again on its screen.' };
    expect(rowSays(deck({ done: ['plan'] }))).toEqual(words);
    expect(rowSays(handout({ done: ['inventory'] }))).toEqual(words);
    expect(rowSays(lecture({ done: ['transcribe'] }))).toEqual(words);
  });

  it('on the Library row of a Job of a batch, names Resume the batch, which passes a stopped Job over', () => {
    expect(rowSays(handout({ batch: 'b-1' }))).toEqual({
      pause: 'Paused. Resume the batch takes it up at the Stage it was in.',
      stop: 'Stopped. The batch passes it over until you start it again on its screen.',
    });
  });

  it("on the Library row of a finished lecture, whose run is its handout check, says the check's words and names no Stage", () => {
    const words = rowSays(lecture({ done: ['transcribe', 'analyze'] }));
    expect(words).toEqual({
      pause: "The check is paused. Check against this handout, under the lecture's Flags, takes it up where it left off.",
      stop: "The check is stopped. Check against this handout, under the lecture's Flags, takes it up where it left off.",
    });
    expect(words).toEqual(expect.objectContaining({ pause: expect.not.stringContaining('Stage') }));
  });

  it("on the lecture's screen and on the batch's row, names the button there", () => {
    expect(SAYS.check).toEqual({
      pause: 'The check is paused. Check against this handout takes it up where it left off.',
      stop: 'The check is stopped. Check against this handout takes it up where it left off.',
    });
    expect(SAYS.batch).toEqual({
      pause: 'Paused. Resume the batch takes it up where it was.',
      stop: 'Stopped. The batch starts no other Job until you resume it, and not the one you stopped.',
    });
  });
});
