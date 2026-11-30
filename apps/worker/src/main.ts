import { Worker, type Job } from 'bullmq';
import { loadWorkerEnv, type QueueName } from './config';
import { resolveProcessor } from './processors';
import { redisConnectionFromUrl } from './redis';

/**
 * Unregistered jobs fail loudly instead of being acknowledged, so failed work
 * stays visible in PostgreSQL and BullMQ until its processor ticket is done.
 */
async function dispatch(job: Job): Promise<unknown> {
  const processor = resolveProcessor(job.name);
  if (!processor) {
    throw new Error(
      `No processor implemented for job "${job.name}" on queue "${job.queueName}". ` +
        'See JOB-001 and the owning feature ticket.',
    );
  }
  return processor(job.data);
}

async function main(): Promise<void> {
  const env = loadWorkerEnv();
  const connection = redisConnectionFromUrl(env.REDIS_URL);
  const workers = env.WORKER_QUEUES.map(
    (queue: QueueName) =>
      new Worker(queue, dispatch, {
        connection,
        concurrency: env.WORKER_CONCURRENCY,
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 1000 },
      }),
  );

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}; closing ${workers.length} worker(s).`);
    await Promise.all(workers.map((worker) => worker.close()));
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await Promise.all(workers.map((worker) => worker.waitUntilReady()));
  console.log(
    `Worker connected to Redis; listening on ${env.WORKER_QUEUES.join(', ')} ` +
      '(processors: document.extract).',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
