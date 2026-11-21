import { AsyncLocalStorage } from 'node:async_hooks';
import type { UUID } from '@taxsuite/domain';
import type { RoleCode } from './principal';

export interface TenantContext {
  firmId: UUID;
  userId: UUID;
  correlationId: string;
  roles: readonly RoleCode[];
}

export class TenantContextError extends Error {
  constructor(message = 'No tenant context is established for this operation') {
    super(message);
    this.name = 'TenantContextError';
  }
}

const storage = new AsyncLocalStorage<TenantContext>();

/** Binds a tenant to the async call tree. Context never crosses firm boundaries. */
export function runWithTenant<T>(context: TenantContext, work: () => T): T {
  return storage.run(Object.freeze({ ...context }), work);
}

export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

export function requireTenant(): TenantContext {
  const context = storage.getStore();
  if (!context) throw new TenantContextError();
  return context;
}
