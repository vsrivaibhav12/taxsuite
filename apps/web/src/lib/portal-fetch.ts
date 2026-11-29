import type { components } from '@taxsuite/api-client';

export type PortalFetchRun = components['schemas']['PortalFetchRun'];
export type PortalFetchArtifact = components['schemas']['PortalFetchArtifact'];
export type PortalArtifactKind = PortalFetchArtifact['kind'];

export const PORTAL_ARTIFACT_OPTIONS: ReadonlyArray<{
  kind: PortalArtifactKind;
  label: string;
  detail: string;
}> = [
  { kind: 'PREFILL_JSON', label: 'Prefill JSON', detail: 'Taxpayer data for the case AY' },
  {
    kind: 'AIS_JSON',
    label: 'AIS JSON',
    detail: 'Structured transactions; CAPTCHA may be required',
  },
  { kind: 'AIS_PDF', label: 'AIS PDF', detail: 'Review copy; large files may be queued' },
  { kind: 'TIS_PDF', label: 'TIS PDF', detail: 'Taxpayer Information Summary' },
  { kind: 'FORM_26AS_TXT', label: 'Form 26AS text', detail: 'Structured tax-credit statement' },
  { kind: 'FORM_26AS_PDF', label: 'Form 26AS PDF', detail: 'Review copy from TRACES' },
];

export const PORTAL_RUN_LABELS: Readonly<Record<PortalFetchRun['state'], string>> = {
  DRAFT: 'Ready to launch',
  AUTH_REQUIRED: 'Login required',
  RUNNING: 'Fetching',
  NEEDS_USER_ACTION: 'Action required in browser',
  GENERATING: 'Waiting for portal generation',
  COMPLETED: 'Completed',
  COMPLETED_WITH_ERRORS: 'Completed with issues',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed',
};

export const PORTAL_INGESTION_LABELS: Readonly<
  Record<PortalFetchArtifact['ingestionStatus'], string>
> = {
  NOT_READY: 'Not downloaded',
  VALIDATING: 'Validating file',
  REGISTERING: 'Registering original',
  QUEUED: 'Extraction queued',
  REVIEW_REQUIRED: 'Proposals ready for review',
  STORED_UNREAD: 'Original stored; layout not read',
  COMPLETED: 'Stored as evidence',
  REJECTED_IDENTITY: 'Rejected: wrong client or period',
  EXTRACTION_FAILED: 'Extraction failed',
  SCAN_FAILED: 'Content scan failed',
  ALREADY_PRESENT: 'Already registered',
};

export const USER_ACTION_LABELS: Readonly<Record<string, string>> = {
  LOGIN_OR_OTP_REQUIRED: 'Log in and complete any OTP in the visible browser.',
  CAPTCHA_OR_DOWNLOAD_CONFIRMATION_REQUIRED:
    'Complete the portal CAPTCHA or download confirmation in the visible browser.',
  DOWNLOAD_CONFIRMATION_REQUIRED: 'Confirm the download in the visible browser if prompted.',
};

export function portalArtifactLabel(kind: PortalArtifactKind): string {
  return PORTAL_ARTIFACT_OPTIONS.find((option) => option.kind === kind)?.label ?? kind;
}

export function isActivePortalRun(run: PortalFetchRun): boolean {
  return ['AUTH_REQUIRED', 'RUNNING', 'NEEDS_USER_ACTION', 'GENERATING'].includes(run.state);
}
