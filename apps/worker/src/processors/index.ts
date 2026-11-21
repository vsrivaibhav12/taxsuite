import { processDocumentExtract } from './document-extract';
import { SAMPLE_JOB_NAME, processSampleJob } from './sample';

export type JobProcessor = (payload: unknown) => unknown | Promise<unknown>;

/**
 * Queue-agnostic job registry. Document extraction is wired to the application
 * extraction service; reconciliation and return-generation processors still
 * need their owning tickets and approved rule releases before registration.
 */
const PROCESSORS: Readonly<Record<string, JobProcessor>> = Object.freeze({
  [SAMPLE_JOB_NAME]: (payload) => processSampleJob(payload),
  'document.extract': (payload) => processDocumentExtract(payload),
});

export function resolveProcessor(jobName: string): JobProcessor | undefined {
  return PROCESSORS[jobName];
}
