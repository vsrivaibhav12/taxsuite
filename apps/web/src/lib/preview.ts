import type { components } from '@taxsuite/api-client';
import { apiFetch } from './api';
import type { InputsPayload } from './preview-summary';
import { problemText } from './workbench';

type CalculationRun = components['schemas']['CalculationRun'];
type InputSnapshotSummary = components['schemas']['InputSnapshotSummary'];
type RuleReleaseSummary = components['schemas']['RuleReleaseSummary'];
type SnapshotCompleteness = components['schemas']['SnapshotCompleteness'];

const API = '/api/v1';

export async function loadSnapshotInputs(
  caseId: string,
  snapshotId: string,
): Promise<InputsPayload> {
  const response = await apiFetch(`${API}/tax-cases/${caseId}/input-snapshots/${snapshotId}`);
  if (!response.ok) throw new Error(await failure(response));
  const body = (await response.json()) as { payload?: InputsPayload };
  return body.payload ?? {};
}

async function failure(response: Response): Promise<string> {
  if (response.status === 403) {
    return 'You do not have permission to prepare a preview in this firm.';
  }
  return problemText(response);
}

export async function loadReleases(framework: string): Promise<RuleReleaseSummary[]> {
  const response = await apiFetch(
    `${API}/rule-releases?framework=${encodeURIComponent(framework)}`,
  );
  if (!response.ok) throw new Error(await failure(response));
  const body = (await response.json()) as { items: RuleReleaseSummary[] };
  return body.items;
}

export async function loadRequirements(caseId: string): Promise<SnapshotCompleteness> {
  const response = await apiFetch(`${API}/tax-cases/${caseId}/input-snapshot-requirements`);
  if (!response.ok) throw new Error(await failure(response));
  return (await response.json()) as SnapshotCompleteness;
}

/**
 * Freezes the current structured inputs and confirmed facts. An override is
 * required while blockers exist and must carry the token just returned by the
 * requirements check.
 */
export async function freezeSnapshot(
  caseId: string,
  override: { reason: string; token: string } | null,
): Promise<InputSnapshotSummary> {
  const response = await apiFetch(`${API}/tax-cases/${caseId}/input-snapshots`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(override ? { override } : {}),
  });
  if (!response.ok) throw new Error(await failure(response));
  return (await response.json()) as InputSnapshotSummary;
}

export async function runPreview(
  caseId: string,
  snapshotId: string,
  ruleReleaseCode: string,
): Promise<CalculationRun> {
  const response = await apiFetch(`${API}/tax-cases/${caseId}/calculations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ruleReleaseCode, snapshotId, mode: 'PREVIEW' }),
  });
  if (!response.ok) throw new Error(await failure(response));
  return (await response.json()) as CalculationRun;
}

/** Client-side mirror of the snapshot override contract (10–1000 characters). */
export function overrideReasonError(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length === 0) {
    return 'Give a reason for previewing incomplete data, for example the data still outstanding.';
  }
  if (trimmed.length < 10) {
    return 'Give at least 10 characters so the reason is meaningful.';
  }
  if (trimmed.length > 1000) {
    return 'Keep the reason to 1000 characters or fewer.';
  }
  return null;
}
