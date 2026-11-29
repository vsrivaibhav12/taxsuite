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
type CanvasReadModel = components['schemas']['CanvasReadModel'];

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
 * Reads everything the canvas shows: one request for the case itself (GET .../canvas) plus the
 * three firm-wide lists. Nothing is computed here; a section that failed to load is reported by
 * name, never shown as empty.
 */
export async function loadCanvasData(
  caseId: string,
  /**
   * After a schedule save, the firm-wide lists (clients, assigned cases, firm members) cannot have
   * changed, so they are carried over from the previous load instead of fetched again.
   */
  reuse?: Pick<CanvasData, 'assignedCases' | 'clients' | 'members'>,
): Promise<CanvasData> {
  const { value: model } = await json<CanvasReadModel>(`${API}/tax-cases/${caseId}/canvas`);
  const failed: string[] = [...model.failed];
  const lists = async <T>(label: string, url: string): Promise<T[]> => {
    try {
      return (await json<{ items: T[] }>(url)).value.items;
    } catch {
      failed.push(label);
      return [];
    }
  };
  const [assignedCases, clients, members] = reuse
    ? [reuse.assignedCases, reuse.clients, reuse.members]
    : await Promise.all([
        lists<TaxCase>(
          'Assigned cases',
          `${API}/tax-cases?assignedTo=me&assignedRole=either&limit=100`,
        ),
        lists<Client>('Clients', `${API}/clients?limit=100`),
        lists<FirmMember>('Firm members', `${API}/firm-members`),
      ]);

  return {
    taxCase: model.taxCase,
    taxCaseEtag: model.taxCaseEtag,
    client: model.client,
    profile: model.profile,
    profileEtag: model.profileEtag,
    documents: model.documents,
    facts: model.facts,
    income: model.income,
    credits: model.credits,
    deductions: model.deductions,
    elections: model.elections,
    capitalTransactions: model.capitalTransactions,
    losses: model.losses,
    runs: model.runs,
    packages: model.packages,
    readiness: model.readiness,
    assignedCases,
    clients,
    members,
    failed,
    loadedAt: model.loadedAt,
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
