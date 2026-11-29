import type { ContentScanner, OidcClient, SensitiveFieldProtector } from '@taxsuite/security';
import type { ExtractionExecutor, PortalAcquisition } from '@taxsuite/application';
import type { Pool } from 'pg';
import type { SessionResolver } from './auth/session.js';

export interface ApiRuntimeOverrides {
  pool?: Pool;
  sessionResolver?: SessionResolver;
  fieldProtector?: SensitiveFieldProtector;
  contentScanner?: ContentScanner;
  /** Test seam for synthetic fixtures; production always uses the shared factory. */
  extractionExecutor?: ExtractionExecutor;
  /** Test seam for acquisition workflows without a live portal. */
  portalAcquisition?: PortalAcquisition;
  /** Test seam: exercises the cookie-session flow without a live Keycloak. */
  oidcClient?: OidcClient;
  oidcRealm?: string;
}

let overrides: ApiRuntimeOverrides = {};

/** Test/runtime composition point; production uses environment-derived defaults. */
export function configureApiRuntime(next: ApiRuntimeOverrides): void {
  overrides = next;
}

export function apiRuntime(): ApiRuntimeOverrides {
  return overrides;
}
