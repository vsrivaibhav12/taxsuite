import { describe, expect, it } from 'vitest';
import { resolveProcessor } from './index';

describe('worker processor registry', () => {
  it('registers document extraction', () => {
    expect(resolveProcessor('document.extract')).toBeTypeOf('function');
  });

  it('leaves unregistered job names unresolved so dispatch fails loudly', () => {
    expect(resolveProcessor('unenqueued.job')).toBeUndefined();
    expect(resolveProcessor('system.echo')).toBeUndefined();
  });

  it('rejects a malformed extraction payload before touching the database', async () => {
    const processor = resolveProcessor('document.extract');
    await expect(
      Promise.resolve().then(() => processor?.({ jobId: 'not-a-uuid' })),
    ).rejects.toThrow();
  });
});
