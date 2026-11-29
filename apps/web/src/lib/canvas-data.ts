import type { components } from '@taxsuite/api-client';
import { apiFetch } from './api';
import type { CaseReadiness } from './readiness';
import { problemText } from './workbench';

type TaxCase = components['schemas']['TaxCase'];
type Client = components['schemas']['Client'];
type SourceDocument = components['schemas']['SourceDocument'];
type TaxFact = components['schemas']['TaxFact'];
type IncomeItem = components['schemas']['IncomeItem'];
type TaxCredit = components['schemas']['TaxCredit'];
type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxElection = components['schemas']['TaxElection'];
type CalculationRun = components['schemas']['CalculationRun'];
type TaxpayerProfile = components['schemas']['TaxpayerProfile'];
type ReturnReviewPackage = components['schemas']['ReturnReviewPackage'];
type FirmMember = components['schemas']['FirmMember'];
type CapitalTransaction = components['schemas']['CapitalTransaction'];
type LossBalance = components['schemas']['LossBalance'];

export interface CanvasData {
  taxCase: TaxCase;
  taxCaseEtag: string | null;
  client: Client | null;
  profile: TaxpayerProfile | null;
  profileEtag: string | null;
  documents: SourceDocument[];
  facts: TaxFact[];
  income: IncomeItem[];
  credits: TaxCredit[];
  deductions: DeductionClaim[];
  elections: TaxElection[];
  capitalTransactions: CapitalTransaction[];
  losses: LossBalance[];
  runs: CalculationRun[];
  packages: ReturnReviewPackage[];
  readiness: CaseReadiness | null;
  assignedCases: TaxCase[];
  clients: Client[];
  /** Active firm members, for preparer and reviewer names; empty when the list could not be read. */
  members: FirmMember[];
  /** Names of the sections that failed to load; the sheet says so instead of showing an empty list. */
  failed: string[];
  loadedAt: string;
}

const API = '/api/v1';

async function json<T>(url: string): Promise<{ value: T; etag: string | null }> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return { value: (await response.json()) as T, etag: response.headers.get('etag') };
}

/**
 * Reads everything the canvas shows through the existing GET endpoints. Nothing
 * is computed here; a failed section is reported by name, never shown as empty.
 */
export async function loadCanvasData(
  caseId: string,
  /**
   * After a schedule save, the firm-wide lists (clients, assigned cases, firm members) cannot have
   * changed, so they are carried over from the previous load instead of fetched again.
   */
  reuse?: Pick<CanvasData, 'assignedCases' | 'clients' | 'members'>,
): Promise<CanvasData> {
  const { value: taxCase, etag: taxCaseEtag } = await json<TaxCase>(`${API}/tax-cases/${caseId}`);
  const failed: string[] = [];
  const settle = async <T>(label: string, url: string, fallback: T): Promise<T> => {
    try {
      return (await json<T>(url)).value;
    } catch {
      failed.push(label);
      return fallback;
    }
  };
  const items = async <T>(label: string, path: string): Promise<T[]> =>
    (await settle<{ items: T[] }>(label, `${API}/tax-cases/${caseId}/${path}`, { items: [] }))
      .items;

  const [
    client,
    profile,
    documents,
    facts,
    income,
    credits,
    deductions,
    elections,
    capitalTransactions,
    losses,
    runs,
    packages,
    readiness,
    assigned,
    clients,
    members,
  ] = await Promise.all([
    settle<Client | null>('Client', `${API}/clients/${taxCase.clientId}`, null),
    json<TaxpayerProfile>(`${API}/clients/${taxCase.clientId}/taxpayer-profile`).catch(() => {
      failed.push('Taxpayer profile');
      return null;
    }),
    items<SourceDocument>('Documents', 'documents'),
    items<TaxFact>('Facts', 'facts'),
    items<IncomeItem>('Income items', 'income-items'),
    items<TaxCredit>('Tax credits', 'tax-credits'),
    items<DeductionClaim>('Deductions', 'deductions'),
    items<TaxElection>('Elections', 'elections'),
    items<CapitalTransaction>('Capital transactions', 'capital-transactions'),
    items<LossBalance>('Loss balances', 'losses'),
    items<CalculationRun>('Calculation runs', 'calculations?limit=25'),
    items<ReturnReviewPackage>('Return packages', 'return-packages'),
    settle<CaseReadiness | null>('Readiness', `${API}/tax-cases/${caseId}/readiness`, null),
    reuse
      ? Promise.resolve({ items: reuse.assignedCases })
      : settle<{ items: TaxCase[] }>(
          'Assigned cases',
          `${API}/tax-cases?assignedTo=me&assignedRole=either&limit=100`,
          { items: [] },
        ),
    reuse
      ? Promise.resolve({ items: reuse.clients })
      : settle<{ items: Client[] }>('Clients', `${API}/clients?limit=100`, { items: [] }),
    reuse
      ? Promise.resolve({ items: reuse.members })
      : settle<{ items: FirmMember[] }>('Firm members', `${API}/firm-members`, { items: [] }),
  ]);

  return {
    taxCase,
    taxCaseEtag,
    client,
    profile: profile?.value ?? null,
    profileEtag: profile?.etag ?? null,
    documents,
    facts,
    income,
    credits,
    deductions,
    elections,
    capitalTransactions,
    losses,
    runs,
    packages,
    readiness,
    assignedCases: assigned.items,
    clients: clients.items,
    members: members.items,
    failed,
    loadedAt: new Date().toISOString(),
  };
}

/** The newest run that carries output; runs arrive newest first. */
export function latestRunWithOutput(runs: CalculationRun[]): CalculationRun | null {
  return runs.find((run) => run.output) ?? null;
}

/** Newest output-bearing run per applied regime, so a regime appears only if it was actually run. */
export function runsByRegime(runs: CalculationRun[]): Map<string, CalculationRun> {
  const byRegime = new Map<string, CalculationRun>();
  for (const run of runs) {
    const regime = run.output?.selectedRegimeCode;
    if (regime && !byRegime.has(regime)) byRegime.set(regime, run);
  }
  return byRegime;
}

/** Looks a trace line amount up by its engine line code; undefined when the run lacks it. */
export function traceAmount(run: CalculationRun | null, lineCode: string): string | undefined {
  const line = run?.output?.trace?.find((entry) => entry.lineCode === lineCode);
  return line?.amount ?? undefined;
}
