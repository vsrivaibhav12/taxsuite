export * from './portal-artifacts';
export * from './playwright-portal-acquisition';

export type IntegrationKind =
  'TALLY_CONNECTOR' | 'AIS_TIS_26AS' | 'FORM_16' | 'BROKER_REPORT' | 'ERI_GATEWAY';

export type IntegrationStatus = 'PLANNED' | 'AVAILABLE' | 'DISABLED';

export interface IntegrationDescriptor {
  kind: IntegrationKind;
  status: IntegrationStatus;
  reason?: string;
}

export const INTEGRATIONS: readonly IntegrationDescriptor[] = [
  {
    kind: 'ERI_GATEWAY',
    status: 'DISABLED',
    reason:
      'Enabled only after current official API specs, sandbox access, credentials and written authorisation are confirmed.',
  },
];
