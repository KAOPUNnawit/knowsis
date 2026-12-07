import { renderCase } from '@knowsis/engines';
import { type CaseJob, caseDoc } from '@knowsis/pipelines';

export const PREVIEW_ADDRESS = 'https://preview.knowsis.invalid/';

/** A case view as a page address to open or frame. */
export function caseUrl(job: CaseJob, view: 'student' | 'tutor'): string {
  return URL.createObjectURL(new Blob([renderCase(caseDoc(job, PREVIEW_ADDRESS), view)], { type: 'text/html' }));
}
