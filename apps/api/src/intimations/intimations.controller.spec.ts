import { describe, expect, it, vi } from 'vitest';
import { IntimationsController } from './intimations.controller.js';

const SESSION = { firmId: 'f', userId: 'u', roles: ['PREPARER'] } as never;

function setup() {
  const ingest = vi.fn(async (_actor: unknown, input: Record<string, unknown>) => ({ input }));
  const controller = new IntimationsController({ ingest } as never);
  return { controller, ingest };
}

describe('IntimationsController.ingest', () => {
  it('passes pasted text through with the chosen case', async () => {
    const { controller, ingest } = setup();
    const caseId = '11111111-1111-4111-8111-111111111111';
    await controller.ingest(SESSION, { format: 'TEXT', content: 'Notice 143(1)', caseId });
    expect(ingest.mock.calls[0]?.[1]).toMatchObject({ text: 'Notice 143(1)', caseId });
  });

  it('decodes a base64 .eml and forwards the bytes', async () => {
    const { controller, ingest } = setup();
    const eml = 'Subject: x\r\n\r\nAssessment Year: 2025-26';
    await controller.ingest(SESSION, {
      format: 'EML_BASE64',
      content: Buffer.from(eml).toString('base64'),
      filename: 'n.eml',
    });
    const input = ingest.mock.calls[0]?.[1] as { eml: Buffer; attachmentTexts: string[]; filename: string };
    expect(input.eml.toString()).toBe(eml);
    expect(input.attachmentTexts).toEqual([]);
    expect(input.filename).toBe('n.eml');
  });

  it('rejects an unknown format, an unknown key and a non-PDF payload', async () => {
    const { controller, ingest } = setup();
    await expect(controller.ingest(SESSION, { format: 'DOCX', content: 'x' })).rejects.toThrow();
    await expect(controller.ingest(SESSION, { format: 'TEXT', content: 'x', extra: 1 })).rejects.toThrow();
    await expect(
      controller.ingest(SESSION, { format: 'PDF_BASE64', content: Buffer.from('nope').toString('base64') }),
    ).rejects.toThrow(/PDF/);
    expect(ingest).not.toHaveBeenCalled();
  });
});
