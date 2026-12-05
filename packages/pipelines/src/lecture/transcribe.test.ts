import { recordedGateway } from '@synapse/ai';
import { describe, expect, it } from 'vitest';
import { transcribeWindow } from './transcribe.ts';

describe('a looping transcriber', () => {
  it('keeps one copy of a phrase repeated four or more times back to back, as the detector does', async () => {
    const gateway = recordedGateway({
      'lecture.transcribe': [
        {
          segments: [
            { start: 1, end: 4, text: 'แคลเซียมแคลเซียมแคลเซียมแคลเซียม ทำให้ threshold สูงขึ้น' },
            { start: 5, end: 9, text: 'block, block, block, block, block excitability' },
            { start: 10, end: 12, text: 'ไม่ ไม่ ไม่ ใช่ครับ' },
          ],
        },
      ],
    });
    const { segments } = await transcribeWindow(gateway, { url: 'https://www.youtube.com/watch?v=QYNaUkXtS-E', window: { start: 0, end: 900 } });
    expect(segments.map((s) => s.text)).toEqual(['แคลเซียม ทำให้ threshold สูงขึ้น', 'block excitability', 'ไม่ ไม่ ไม่ ใช่ครับ']);
  });
});
