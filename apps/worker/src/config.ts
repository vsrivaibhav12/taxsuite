import { z } from 'zod';

/** Queue names from Technical Specification section 9.1. */
export const QUEUE_NAMES = [
  'document-ingestion',
  'spreadsheet-import',
  'reconciliation',
  'return-generation',
  'notifications',
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: z.string().url(),
  /** Jobs each queue processes at once. */
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
  WORKER_QUEUES: z
    .string()
    .optional()
    .transform((value) =>
      value
        ? value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : [...QUEUE_NAMES],
    )
    .pipe(z.array(z.enum(QUEUE_NAMES))),
});

export type WorkerEnv = z.infer<typeof EnvSchema>;

export function loadWorkerEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid worker environment: ${details}`);
  }
  return result.data;
}
