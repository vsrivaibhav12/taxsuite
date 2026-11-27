import type { ReturnAdapter } from '@taxsuite/tax-engine';

/**
 * Adapter releases approved for use. Empty until the CA product owner signs off an
 * exact form/schema release (ITR-002A / ITR-002B). Never register an adapter for
 * a schema that has not been pinned and archived.
 */
export const APPROVED_RETURN_ADAPTERS: readonly ReturnAdapter[] = [];

export type { ReturnAdapter };

export * from './itr1-ay2026-27';
export { buildItr2Ay2026_27Draft } from './itr2-ay2026-27';

export * from './draft-validation';
export { checkPortalRules } from './portal-rules';
export type { PortalRuleViolation } from './portal-rules';
