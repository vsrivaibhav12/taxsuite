import { z } from 'zod';

/** Non-tax sample job used to prove the worker dispatch path end to end. */
export const SAMPLE_JOB_NAME = 'system.echo';

export const samplePayloadSchema = z.object({
  message: z.string().min(1).max(500),
});

export interface SampleResult {
  echoed: string;
  processedAt: string;
}

export function processSampleJob(
  payload: unknown,
  now: () => Date = () => new Date(),
): SampleResult {
  const parsed = samplePayloadSchema.parse(payload);
  return Object.freeze({ echoed: parsed.message, processedAt: now().toISOString() });
}
