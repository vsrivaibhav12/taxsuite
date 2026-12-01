import { Pool } from 'pg';

export { PgAuditLog, insertAuditEvent } from './audit';
export { PgClientRepository } from './client-repository';
export { PgComputationRepository } from './pg-computation-repository';
export { PgControlPlaneRepository } from './pg-control-plane-repository';
export { PgFirmMemberRepository } from './firm-member-repository';
export {
  PgCaseAutoAdvanceStore,
  PgFirmExpressPolicyRepository,
  createCaseAutoAdvanceHook,
} from './case-auto-advance-store';
export { PgIdentityRepository } from './identity-repository';
export { PgNoticeRepository } from './notice-repository';
export { PgTdsCrossYearRepository } from './tds-cross-year-repository';
export { PgFirmPartnerRepository } from './firm-partner-repository';
export { PgPortalFetchRepository } from './portal-fetch-repository';
export { PgBooksRepository } from './books-repository';
export { PgReturnPackageRepository } from './return-package-repository';
export { PgSessionRepository } from './session-repository';
export { PgTaxCaseRepository } from './tax-case-repository';
export { PgTaxInputRepository } from './pg-tax-input-repository';
export { PgTaxpayerIdentityRepository } from './taxpayer-identity-repository';
export { PgTaxpayerProfileRepository } from './taxpayer-profile-repository';
export { PgTaxPeriodRepository } from './tax-period-repository';
export { PgWorkflowRepository } from './pg-workflow-repository';
export { setTenant, withTenant } from './tenant';
export {
  assertRestrictedDatabaseRole,
  inspectRuntimeRole,
  type RuntimeRoleReport,
} from './role-guard';
export { requireAppDatabaseUrl } from './test-support';

export interface PoolOptions {
  connectionString: string;
  max?: number;
  applicationName?: string;
}

export function createPool(options: PoolOptions): Pool {
  return new Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    application_name: options.applicationName ?? 'taxsuite',
  });
}
