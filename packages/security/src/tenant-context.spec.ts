import { describe, expect, it } from 'vitest';
import { TenantContextError, currentTenant, requireTenant, runWithTenant } from './tenant-context';

const context = {
  firmId: '22222222-2222-4222-8222-222222222222',
  userId: '11111111-1111-4111-8111-111111111111',
  correlationId: 'corr-1',
  roles: ['TAX_PREPARER' as const],
};

describe('tenant context propagation', () => {
  it('has no context outside a bound scope', () => {
    expect(currentTenant()).toBeUndefined();
    expect(() => requireTenant()).toThrow(TenantContextError);
  });

  it('binds context for the duration of the work only', () => {
    const seen = runWithTenant(context, () => requireTenant());
    expect(seen.firmId).toBe(context.firmId);
    expect(currentTenant()).toBeUndefined();
  });

  it('freezes the bound context so callers cannot rewrite the tenant', () => {
    runWithTenant(context, () => {
      const bound = requireTenant();
      expect(Object.isFrozen(bound)).toBe(true);
      expect(bound).not.toBe(context);
    });
  });

  it('keeps concurrent tenants isolated', async () => {
    const other = {
      ...context,
      firmId: '33333333-3333-4333-8333-333333333333',
      correlationId: 'corr-2',
    };

    const readAfterDelay = (firmId: string) =>
      runWithTenant(firmId === other.firmId ? other : context, async () => {
        await new Promise((resolve) => setTimeout(resolve, firmId === other.firmId ? 5 : 1));
        return requireTenant().firmId;
      });

    const [first, second] = await Promise.all([
      readAfterDelay(context.firmId),
      readAfterDelay(other.firmId),
    ]);

    expect(first).toBe(context.firmId);
    expect(second).toBe(other.firmId);
  });

  it('does not leak context back to the caller after async work', async () => {
    await runWithTenant(context, async () => {
      await Promise.resolve();
      expect(requireTenant().correlationId).toBe('corr-1');
    });
    expect(currentTenant()).toBeUndefined();
  });
});
