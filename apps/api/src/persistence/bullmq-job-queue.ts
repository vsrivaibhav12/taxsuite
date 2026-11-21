import { Queue } from 'bullmq';
import type { JobQueue, QueuedJob } from '@taxsuite/application';

export interface BullMqJobQueueOptions {
  url: string;
  /** BullMQ requires maxRetriesPerRequest=null for blocking connections. */
  connection?: { host: string; port: number; password?: string; db?: number };
}

function connectionFromUrl(url: string): NonNullable<BullMqJobQueueOptions['connection']> {
  const parsed = new URL(url);
  const connection: NonNullable<BullMqJobQueueOptions['connection']> = {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 6379,
  };
  if (parsed.password) connection.password = decodeURIComponent(parsed.password);
  if (parsed.pathname && parsed.pathname !== '/') {
    const db = Number(parsed.pathname.slice(1));
    if (Number.isInteger(db)) connection.db = db;
  }
  return connection;
}

/**
 * Production enqueue driver. Job state still lives in PostgreSQL; Redis only
 * carries the work item, so a lost broker message can be replayed from the
 * `background_jobs` row with the same idempotency key.
 */
export class BullMqJobQueue implements JobQueue {
  private readonly queues = new Map<string, Queue>();

  constructor(private readonly options: BullMqJobQueueOptions) {}

  private queueFor(name: string): Queue {
    const existing = this.queues.get(name);
    if (existing) return existing;
    const created = new Queue(name, {
      connection: this.options.connection ?? connectionFromUrl(this.options.url),
    });
    this.queues.set(name, created);
    return created;
  }

  async enqueue(job: QueuedJob): Promise<void> {
    await this.queueFor(queueNameFor(job)).add(job.name, job.payload, {
      jobId: job.jobId,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 500 },
      removeOnFail: { count: 5_000 },
    });
  }

  async close(): Promise<void> {
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
    this.queues.clear();
  }
}

const QUEUE_BY_JOB: Readonly<Record<string, string>> = Object.freeze({
  'document.extract': 'document-ingestion',
});

function queueNameFor(job: QueuedJob): string {
  const name = QUEUE_BY_JOB[job.name];
  if (!name) throw new Error(`No BullMQ queue is registered for job "${job.name}"`);
  return name;
}
