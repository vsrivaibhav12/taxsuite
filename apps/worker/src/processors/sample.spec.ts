import { describe, expect, it } from 'vitest';
import { resolveProcessor } from './index';
import { SAMPLE_JOB_NAME, processSampleJob } from './sample';

describe('sample worker processor', () => {
  it('echoes validated non-tax payloads with an injected clock', () => {
    const result = processSampleJob({ message: 'ping' }, () => new Date('2026-11-15T10:00:00Z'));
    expect(result).toEqual({ echoed: 'ping', processedAt: '2026-11-15T10:00:00.000Z' });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('rejects payloads that do not match the job contract', () => {
    expect(() => processSampleJob({ message: '' })).toThrow();
    expect(() => processSampleJob({ message: 42 })).toThrow();
    expect(() => processSampleJob(null)).toThrow();
  });

  it('resolves only registered job names', () => {
    expect(resolveProcessor(SAMPLE_JOB_NAME)).toBeTypeOf('function');
    expect(resolveProcessor('document.extract')).toBeTypeOf('function');
    expect(resolveProcessor('unenqueued.job')).toBeUndefined();
  });
});
