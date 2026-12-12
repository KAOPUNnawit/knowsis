import type { AnyJob } from './job-zip.ts';
import type { Halt } from './runs.ts';
import { hasStageLeft } from './status.ts';

/** What the line beside Pause and Stop says once a halt has ended a turn: each names what takes the Job up where the line is. */
export const SAYS = {
  /** A Job's own screen, which shows Continue, or Start again for a stopped Job. */
  screen: { pause: 'Paused. Continue takes it up at the Stage it was in.', stop: 'Stopped. Nothing continues it until you start it again.' },
  /** A Library row, which has neither. */
  row: { pause: 'Paused. Continue on its screen takes it up at the Stage it was in.', stop: 'Stopped. Nothing continues it until you start it again on its screen.' },
  /** The Library row of a Job of a batch. */
  queued: { pause: 'Paused. Resume the batch takes it up at the Stage it was in.', stop: 'Stopped. The batch passes it over until you start it again on its screen.' },
  /** The batch's own row. */
  batch: { pause: 'Paused. Resume the batch takes it up where it was.', stop: 'Stopped. The batch starts no other Job until you resume it, and not the one you stopped.' },
  /** The Playground's coder turn, which only Stop ends: a turn has nothing to take up again, so no Pause is offered and its line is empty. */
  coder: { pause: '', stop: 'Stopped. The coder’s reply is dropped, and the site and the chat are as they were.' },
  /** A new Job's files being read, which only Stop ends. No Job is made, so nothing is left to take up. */
  read: { pause: '', stop: 'Stopped. No Job was made from the file being read, and nothing of it was kept.' },
  /** The lecture's handout check, on the lecture's screen. It runs on a finished lecture, so a halt marks nothing. */
  check: { pause: 'The check is paused. Check against this handout takes it up where it left off.', stop: 'The check is stopped. Check against this handout takes it up where it left off.' },
  /** The same check, from the lecture's Library row. */
  checkRow: {
    pause: "The check is paused. Check against this handout, under the lecture's Flags, takes it up where it left off.",
    stop: "The check is stopped. Check against this handout, under the lecture's Flags, takes it up where it left off.",
  },
} satisfies Record<string, Record<Halt, string>>;

/** The words for a Job's Library row. The one run of a Job with no Stage left is a lecture's handout check. */
export const rowSays = (job: AnyJob): Record<Halt, string> => (!hasStageLeft(job) ? SAYS.checkRow : job.kind === 'handout' && job.batch ? SAYS.queued : SAYS.row);
