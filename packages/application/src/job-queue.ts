import type { UUID } from '@taxsuite/domain';

export interface QueuedJob {
  jobId: UUID;
  firmId: UUID;
  name: string;
  payload: unknown;
}

/** Enqueue-only port. Job state is owned by PostgreSQL, not by the broker. */
export interface JobQueue {
  enqueue(job: QueuedJob): Promise<void>;
}

export type InlineJobProcessor = (job: QueuedJob) => Promise<void>;

/**
 * Development driver: runs the processor in-process after enqueue. It preserves
 * the same job lifecycle as BullMQ but is not durable and must not be used for
 * production workers. Failures are recorded on the job row by the processor.
 */
export class InlineJobQueue implements JobQueue {
  constructor(
    private readonly processor: InlineJobProcessor,
    private readonly onError: (error: unknown, job: QueuedJob) => void = () => undefined,
  ) {}

  async enqueue(job: QueuedJob): Promise<void> {
    try {
      await this.processor(job);
    } catch (error) {
      this.onError(error, job);
    }
  }
}
