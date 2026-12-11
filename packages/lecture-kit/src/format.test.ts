import type { LectureFormat as Schema } from '@knowsis/core';
import { expectTypeOf, it } from 'vitest';
import type { LectureFormat } from './format.ts';

it('publishes the Lecture Format that the schema in core describes', () => {
  expectTypeOf<LectureFormat>().toEqualTypeOf<Schema>();
});
