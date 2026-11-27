'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../lib/api';
import {
  CLASSIFICATION_LABELS,
  READINESS_STATE_LABELS,
  sectionHref,
  snapshotStateLabel,
  type CaseReadiness,
  type ReadinessClassification,
  type ReadinessItem,
  type ReadinessState,
} from '../../../lib/readiness';
import {
  caseLabel,
  caseStatusClass,
  caseStatusLabel,
  dueDateLabel,
  factValueText,
  frameworkLabel,
  periodLabel,
  problemText,
  purposeLabel,
  reconciliationSummaryText,
  shortId,
  utcTimestamp,
} from '../../../lib/workbench';
import { ElectionsEditor } from '../../../components/election-editor';
import {
  INCOME_CATEGORIES,
  memberName,
  type FirmMember,
  type IncomeHead,
  type TaxpayerProfile,
} from '../../../lib/wizard';
import {
  TaxSummaryRail,
  WorkspaceToc,
  type WorkspaceSectionLink,
} from '../../../components/workspace-shell';
import { OtherSourcesSchedule } from '../../../components/other-sources-schedule';
import { SalarySchedule } from '../../../components/salary-schedule';
import { DeductionSchedule } from '../../../components/deduction-schedule';
import { CreditSchedule } from '../../../components/credit-schedule';
import { ImportsReconciliation } from '../../../components/imports-reconciliation';
import { PriorYearMissingItems } from '../../../components/prior-year-missing-items';
import { PreviewPanel } from '../../../components/preview-panel';
import { CaseProgress } from '../../../components/case-progress';
import { TaxpayerProfileForm } from '../../../components/taxpayer-profile-form';

type TaxCase = components['schemas']['TaxCase'];
type TaxPeriod = components['schemas']['TaxPeriod'];
type Client = components['schemas']['Client'];
type SourceDocument = components['schemas']['SourceDocument'];
type TaxFact = components['schemas']['TaxFact'];
type IncomeItem = components['schemas']['IncomeItem'];
type TaxCredit = components['schemas']['TaxCredit'];
type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxElection = components['schemas']['TaxElection'];
type SnapshotCompleteness = components['schemas']['SnapshotCompleteness'];
type ReconciliationSummary = components['schemas']['ReconciliationSummary'];
type ReconciliationItem = components['schemas']['ReconciliationItem'];
type CalculationRun = components['schemas']['CalculationRun'];
type InputSnapshotSummary = components['schemas']['InputSnapshotSummary'];

interface Section<T> {
  items: T[] | null;
  error: string | null;
}

interface Single<T> {
  value: T | null;
  error: string | null;
}

interface ReconciliationView {
  summary: ReconciliationSummary;
  items: ReconciliationItem[] | null;
  latest: boolean;
  itemsError: string | null;
}

interface WorkspaceData {
  taxCase: TaxCase;
  etag: string | null;
  client: Client | null;
  clientError: string | null;
  period: TaxPeriod | null;
  members: FirmMember[] | null;
  membersError: string | null;
  profile: TaxpayerProfile | null;
  profileEtag: string | null;
  profileError: string | null;
  documents: Section<SourceDocument>;
  facts: Section<TaxFact>;
  income: Section<IncomeItem>;
  credits: Section<TaxCredit>;
  deductions: Section<DeductionClaim>;
  elections: Section<TaxElection>;
  completeness: Single<SnapshotCompleteness>;
  reconciliations: Section<ReconciliationView>;
  runs: Section<CalculationRun>;
  snapshots: Section<InputSnapshotSummary>;
  readiness: Single<CaseReadiness>;
  loadedAt: string;
}

const API = '/api/v1';

const WORKSPACE_SECTIONS: WorkspaceSectionLink[] = [
  { id: 'readiness-heading', label: 'Preparation' },
  { id: 'progress-heading', label: 'Case status' },
  { id: 'profile-heading', label: 'Basic information' },
  { id: 'income-heading', label: 'Salary and other sources' },
  { id: 'deductions-heading', label: 'Deductions' },
  { id: 'credits-heading', label: 'Taxes paid and TDS' },
  { id: 'elections-heading', label: 'Regime and elections' },
  { id: 'documents-heading', label: 'Documents and facts' },
  { id: 'imports-heading', label: 'Imports and reconciliation' },
  { id: 'reconciliations-heading', label: 'Reconciliation' },
  { id: 'runs-heading', label: 'Preview' },
];

const LOCKED_STATUSES: ReadonlySet<string> = new Set([
  'APPROVED',
  'RETURN_PREPARED',
  'FILED',
  'CLOSED',
  'CANCELLED',
]);

const SEVERITY_CLASSES: Readonly<Record<ReadinessClassification, string>> = Object.freeze({
  BLOCKING: 'missing-blocker',
  REVIEW_REQUIRED: 'missing-warning',
  WARNING: 'missing-warning',
  INFORMATION: 'missing-not-started',
  RESOLVED: 'missing-not-started',
});

const READINESS_CLASSES: Readonly<Record<ReadinessState, string>> = Object.freeze({
  COMPLETE: 'readiness-complete',
  ACTION_REQUIRED: 'readiness-action',
  BLOCKED: 'readiness-blocked',
  NOT_STARTED: 'readiness-not-started',
});

async function loadJson<T>(url: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sectionOf<T>(result: PromiseSettledResult<{ items: T[] }>): Section<T> {
  return result.status === 'fulfilled'
    ? { items: result.value.items, error: null }
    : { items: null, error: messageOf(result.reason) };
}

function singleOf<T>(result: PromiseSettledResult<T>): Single<T> {
  return result.status === 'fulfilled'
    ? { value: result.value, error: null }
    : { value: null, error: messageOf(result.reason) };
}

function SectionProblem({ label, error }: { label: string; error: string | null }) {
  if (!error) return null;
  return (
    <p className="problem" role="alert">
      {label} are unavailable: {error}
    </p>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="muted">{children}</p>;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function liveRun(runs: CalculationRun[] | null): CalculationRun | null {
  if (!runs) return null;
  const live = runs.filter((run) => run.supersededByRunId === null);
  return [...live].sort((a, b) => b.runSequence - a.runSequence)[0] ?? null;
}

type RunDecision = CalculationRun['approvals'][number];

/** A rejection is a recorded decision even though only an approval is "active". */
function latestDecisionOf(run: CalculationRun): RunDecision | null {
  const live = run.approvals.filter((approval) => approval.invalidatedAt === null);
  return [...live].sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0] ?? null;
}

function decisionLabel(decision: RunDecision): string {
  return `${decision.decision} · ${
    decision.approvalKind === 'STATUTORY_APPROVAL'
      ? 'statutory approval'
      : 'engineering acknowledgement'
  }`;
}

async function loadProfile(
  clientId: string,
): Promise<{ profile: TaxpayerProfile; etag: string | null }> {
  const response = await apiFetch(`${API}/clients/${clientId}/taxpayer-profile`);
  if (!response.ok) throw new Error(await problemText(response));
  return {
    profile: (await response.json()) as TaxpayerProfile,
    etag: response.headers.get('etag'),
  };
}

async function loadWorkspace(caseId: string): Promise<WorkspaceData> {
  const caseResponse = await apiFetch(`${API}/tax-cases/${caseId}`);
  if (!caseResponse.ok) throw new Error(await problemText(caseResponse));
  const taxCase = (await caseResponse.json()) as TaxCase;
  const etag = caseResponse.headers.get('etag');

  const [clientResult, profileResult, periodsResult, membersResult] = await Promise.allSettled([
    loadJson<Client>(`${API}/clients/${taxCase.clientId}`),
    loadProfile(taxCase.clientId),
    loadJson<{ items: TaxPeriod[] }>(`${API}/tax-periods`),
    loadJson<{ items: FirmMember[] }>(`${API}/firm-members`),
  ]);

  const [
    documentsResult,
    factsResult,
    incomeResult,
    creditsResult,
    deductionsResult,
    electionsResult,
    completenessResult,
    reconciliationsResult,
    runsResult,
    snapshotsResult,
    readinessResult,
  ] = await Promise.allSettled([
    loadJson<{ items: SourceDocument[] }>(`${API}/tax-cases/${caseId}/documents`),
    loadJson<{ items: TaxFact[] }>(`${API}/tax-cases/${caseId}/facts`),
    loadJson<{ items: IncomeItem[] }>(`${API}/tax-cases/${caseId}/income-items`),
    loadJson<{ items: TaxCredit[] }>(`${API}/tax-cases/${caseId}/tax-credits`),
    loadJson<{ items: DeductionClaim[] }>(`${API}/tax-cases/${caseId}/deductions`),
    loadJson<{ items: TaxElection[] }>(`${API}/tax-cases/${caseId}/elections`),
    loadJson<SnapshotCompleteness>(`${API}/tax-cases/${caseId}/input-snapshot-requirements`),
    loadJson<{ items: ReconciliationSummary[] }>(
      `${API}/tax-cases/${caseId}/reconciliations?limit=25`,
    ),
    loadJson<{ items: CalculationRun[] }>(`${API}/tax-cases/${caseId}/calculations?limit=25`),
    loadJson<{ items: InputSnapshotSummary[] }>(`${API}/tax-cases/${caseId}/input-snapshots`),
    loadJson<CaseReadiness>(`${API}/tax-cases/${caseId}/readiness`),
  ]);

  const periods = periodsResult.status === 'fulfilled' ? periodsResult.value.items : [];
  const period = periods.find((item) => item.periodCode === taxCase.periodCode) ?? null;

  let reconciliations: Section<ReconciliationView>;
  if (reconciliationsResult.status === 'rejected') {
    reconciliations = { items: null, error: messageOf(reconciliationsResult.reason) };
  } else {
    const summaries = reconciliationsResult.value.items;
    const latestByType = new Map<string, string>();
    for (const summary of summaries) {
      if (!latestByType.has(summary.reconciliationType)) {
        latestByType.set(summary.reconciliationType, summary.id);
      }
    }
    const views = await Promise.all(
      summaries.map(async (summary): Promise<ReconciliationView> => {
        if (latestByType.get(summary.reconciliationType) !== summary.id) {
          return { summary, items: null, latest: false, itemsError: null };
        }
        try {
          const page = await loadJson<{ items: ReconciliationItem[] }>(
            `${API}/tax-cases/${caseId}/reconciliations/${summary.id}/items?limit=100`,
          );
          return { summary, items: page.items, latest: true, itemsError: null };
        } catch (error) {
          return { summary, items: null, latest: true, itemsError: messageOf(error) };
        }
      }),
    );
    reconciliations = { items: views, error: null };
  }

  return {
    taxCase,
    etag,
    client: clientResult.status === 'fulfilled' ? clientResult.value : null,
    clientError: clientResult.status === 'rejected' ? messageOf(clientResult.reason) : null,
    period,
    members: membersResult.status === 'fulfilled' ? membersResult.value.items : null,
    membersError: membersResult.status === 'rejected' ? messageOf(membersResult.reason) : null,
    profile: profileResult.status === 'fulfilled' ? profileResult.value.profile : null,
    profileEtag: profileResult.status === 'fulfilled' ? profileResult.value.etag : null,
    profileError: profileResult.status === 'rejected' ? messageOf(profileResult.reason) : null,
    documents: sectionOf(documentsResult),
    facts: sectionOf(factsResult),
    income: sectionOf(incomeResult),
    credits: sectionOf(creditsResult),
    deductions: sectionOf(deductionsResult),
    elections: sectionOf(electionsResult),
    completeness: singleOf(completenessResult),
    reconciliations,
    runs: sectionOf(runsResult),
    snapshots: sectionOf(snapshotsResult),
    readiness: singleOf(readinessResult),
    loadedAt: new Date().toISOString(),
  };
}

/**
 * Case workspace: preparation, basic information, the income schedules,
 * deduction claims, credits and elections, the evidence sections and the
 * computation history. Edits save through the existing versioned APIs; saving
 * a value is never a confirmation, and nothing here computes tax, approves a
 * run or files.
 */
export function CaseWorkspace({ caseId }: { caseId: string }) {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRefreshError(null);
    if (data) setRefreshing(true);
    else setLoading(true);

    void (async () => {
      try {
        const next = await loadWorkspace(caseId);
        if (cancelled) return;
        setData(next);
        setError(null);
        setLoading(false);
        setRefreshing(false);
      } catch (failure) {
        if (cancelled) return;
        if (data) {
          setRefreshError(messageOf(failure));
          setRefreshing(false);
        } else {
          setError(messageOf(failure));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // `data` is read only to decide between the first load and a refresh.
  }, [caseId, reloadKey]);

  const readiness = data?.readiness.value ?? null;

  if (loading) {
    return (
      <main id="main-content" className="review-shell">
        <p className="muted" role="status">
          Loading the case workspace…
        </p>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main id="main-content" className="review-shell">
        <p className="eyebrow">Case workspace</p>
        <h1>Case unavailable</h1>
        <p className="problem" role="alert">
          {error ?? 'The case could not be loaded.'}
        </p>
        <a className="button-link" href="/">
          ← Work dashboard
        </a>
      </main>
    );
  }

  const { taxCase, client, period, members } = data;
  const locked = LOCKED_STATUSES.has(taxCase.status);
  const currentRun = liveRun(data.runs.items);
  const currentDecision = currentRun ? latestDecisionOf(currentRun) : null;
  const confirmed = data.facts.items?.filter((fact) => fact.status === 'CONFIRMED').length ?? 0;
  const proposed = data.facts.items?.filter((fact) => fact.status === 'PROPOSED').length ?? 0;
  const disputed = data.facts.items?.filter((fact) => fact.status === 'DISPUTED').length ?? 0;
  const engineeringRuns = data.runs.items?.some((run) => run.resultStatus === 'NOT_A_TAX_RESULT');

  return (
    <main id="main-content" className="review-shell case-workspace">
      <header className="review-header">
        <div>
          <p className="eyebrow">
            {client ? (
              client.displayName
            ) : (
              <span title={taxCase.clientId}>Client {shortId(taxCase.clientId)}</span>
            )}
          </p>
          <h1>{caseLabel(taxCase.caseReference, taxCase.id)}</h1>
          <p className="lede">
            {frameworkLabel(taxCase.framework)} ·{' '}
            {period ? periodLabel(period) : taxCase.periodCode}
          </p>
        </div>
        <div className="workspace-refresh">
          <a className="button-link primary" href={`/cases/${caseId}/canvas`}>
            Open canvas
          </a>
          <button
            type="button"
            className="secondary"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={refreshing}
          >
            {refreshing ? 'Refreshing…' : 'Refresh workspace'}
          </button>
          <p className="small muted" role="status">
            Loaded {utcTimestamp(data.loadedAt)}
            {refreshing ? ' · refreshing' : ''}
          </p>
          <a className="link" href="/">
            ← Work dashboard
          </a>
        </div>
      </header>

      {refreshError ? (
        <p className="problem" role="alert">
          Refresh failed: {refreshError}. Showing the data loaded at {utcTimestamp(data.loadedAt)}.
        </p>
      ) : null}

      <p className="notice">
        Preparation workspace. You can record the taxpayer profile, salary, other income, deduction
        claims, credits and elections here; every save goes through the existing versioned APIs and
        a stale page is rejected rather than overwritten. Recording a value is not a confirmation:
        only facts are confirmed, and only in their own audited screen. Readiness is derived from
        recorded evidence; nothing here computes tax, approves a run or files.
      </p>

      <div className="workspace-body">
        <WorkspaceToc sections={WORKSPACE_SECTIONS} />
        <div className="workspace-sections">
          <section className="panel" aria-labelledby="readiness-heading">
            <h2 id="readiness-heading">Case readiness</h2>
            {!readiness ? (
              <p className="problem" role="alert">
                Readiness could not be read from the server:{' '}
                {data.readiness.error ?? 'unknown error'}
              </p>
            ) : (
              <>
                <p className="small" data-testid="overall-readiness" data-state={readiness.overall}>
                  Overall: <strong>{READINESS_STATE_LABELS[readiness.overall]}</strong> ·{' '}
                  {plural(readiness.counts.BLOCKING, 'blocking item')} ·{' '}
                  {plural(readiness.counts.REVIEW_REQUIRED, 'reviewer decision')} ·{' '}
                  {plural(readiness.counts.WARNING, 'warning')} ·{' '}
                  {snapshotStateLabel(readiness.snapshot)}
                </p>
                <div className="readiness-grid">
                  <ReadinessCard
                    code="preparation"
                    title="Preparation progress"
                    state={readiness.dimensions.preparation.state}
                    summary={readiness.dimensions.preparation.summary}
                  >
                    <ul className="readiness-steps">
                      {readiness.dimensions.preparation.steps.map((step) => (
                        <li key={step.code} className={step.done ? 'step-done' : 'step-open'}>
                          <span aria-hidden="true">{step.done ? '✓' : '○'}</span>{' '}
                          {step.done ? (
                            step.label
                          ) : (
                            <a href={sectionHref(caseId, taxCase.clientId, step.section)}>
                              {step.label}
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  </ReadinessCard>
                  <ReadinessCard
                    code="tax-data"
                    title="Tax-data readiness"
                    state={readiness.dimensions.taxData.state}
                    summary={readiness.dimensions.taxData.summary}
                  >
                    <dl className="readiness-counts">
                      <dt>Genuine blockers</dt>
                      <dd>{readiness.dimensions.taxData.blockerCount}</dd>
                      <dt>Warnings</dt>
                      <dd>{readiness.dimensions.taxData.warningCount}</dd>
                      <dt>Work not started</dt>
                      <dd>{readiness.dimensions.taxData.notStartedCount}</dd>
                    </dl>
                    <p className="small muted">
                      {readiness.dimensions.taxData.requirementsAvailable
                        ? `${plural(
                            readiness.dimensions.taxData.blockerCount +
                              readiness.dimensions.taxData.warningCount +
                              readiness.dimensions.taxData.notStartedCount,
                            'snapshot requirement',
                          )} unmet.`
                        : 'Snapshot requirements could not be read.'}
                    </p>
                  </ReadinessCard>
                  <ReadinessCard
                    code="approval"
                    title="Approval readiness"
                    state={readiness.dimensions.approval.state}
                    summary={readiness.dimensions.approval.summary}
                  >
                    <p className="small muted">
                      {readiness.dimensions.approval.runId
                        ? `Latest live run #${readiness.dimensions.approval.runSequence ?? '?'}.`
                        : 'No live computation run.'}
                    </p>
                    <p>
                      <a
                        href={
                          readiness.dimensions.approval.runId
                            ? `/cases/${caseId}/calculations/${readiness.dimensions.approval.runId}`
                            : `#runs-heading`
                        }
                      >
                        {readiness.dimensions.approval.runId
                          ? 'Open the computation run'
                          : 'Go to computation history'}
                      </a>
                    </p>
                  </ReadinessCard>
                </div>
              </>
            )}
          </section>

          <CaseProgress
            caseId={caseId}
            status={taxCase.status}
            etag={data.etag}
            submission={readiness?.submission ?? null}
            sectionLink={(section) => sectionHref(caseId, taxCase.clientId, section)}
            onChanged={() => setReloadKey((key) => key + 1)}
          />

          <section className="panel" aria-labelledby="missing-info-heading">
            <h2 id="missing-info-heading">Missing information</h2>
            <p className="muted">
              Items are separated into genuine blockers, warnings and work that has not started.
              Every item links to the place where it is recorded or reviewed.
            </p>
            {!readiness ? null : readiness.items.filter(
                (item) => item.classification !== 'RESOLVED',
              ).length === 0 ? (
              <p className="state state-accepted" role="status">
                No outstanding items from the current evidence.
              </p>
            ) : (
              <ul className="missing-list">
                {readiness?.items
                  .filter((item) => item.classification !== 'RESOLVED')
                  .map((item) => (
                    <MissingItem
                      key={item.id}
                      item={item}
                      href={sectionHref(caseId, taxCase.clientId, item.section, item.targetId)}
                    />
                  ))}
              </ul>
            )}
          </section>

          <section className="panel" aria-labelledby="profile-heading">
            <h2 id="profile-heading">Basic information</h2>
            <p className="muted">
              Identity, residence and representative status for this client. The profile is stored
              once per client and applies to every tax year; saving it records the values for later
              review and does not confirm any fact of this case.
            </p>
            <dl className="detail">
              <dt>Tax period</dt>
              <dd>{period ? periodLabel(period) : taxCase.periodCode}</dd>
              <dt>Framework</dt>
              <dd>{frameworkLabel(taxCase.framework)}</dd>
            </dl>
            {data.profileError ? (
              <p className="problem" role="alert">
                The taxpayer profile is unavailable: {data.profileError}
              </p>
            ) : (
              <TaxpayerProfileForm
                clientId={taxCase.clientId}
                profile={data.profile}
                etag={data.profileEtag}
                showMeta
                onSaved={(profile, etag) =>
                  setData((current) =>
                    current
                      ? { ...current, profile, profileEtag: etag, profileError: null }
                      : current,
                  )
                }
                onReload={() => setReloadKey((key) => key + 1)}
              />
            )}
            <p className="small muted">
              {client ? client.displayName : `Client ${shortId(taxCase.clientId)}`} ·{' '}
              {data.profile?.recorded ? 'Profile recorded' : 'Profile not recorded yet'}
            </p>
          </section>

          <section className="panel" aria-labelledby="case-details-heading">
            <h2 id="case-details-heading">Case and assignments</h2>
            <SectionProblem label="Firm members" error={data.membersError} />
            {data.clientError ? (
              <p className="problem" role="alert">
                Client details are unavailable: {data.clientError}
              </p>
            ) : null}
            <dl className="detail">
              <dt>Status</dt>
              <dd>
                <span className={`state ${caseStatusClass(taxCase.status)}`}>
                  {caseStatusLabel(taxCase.status)}
                </span>
              </dd>
              <dt>Purpose</dt>
              <dd>{purposeLabel(taxCase.purpose)}</dd>
              <dt>Tax period</dt>
              <dd>{period ? periodLabel(period) : taxCase.periodCode}</dd>
              <dt>Framework</dt>
              <dd>{frameworkLabel(taxCase.framework)}</dd>
              <dt>Preparer</dt>
              <dd>
                {taxCase.assignedPreparerId ? (
                  <span title={taxCase.assignedPreparerId}>
                    {memberName(members ?? [], taxCase.assignedPreparerId)}
                  </span>
                ) : (
                  'Unassigned'
                )}
              </dd>
              <dt>Reviewer</dt>
              <dd>
                {taxCase.assignedReviewerId ? (
                  <span title={taxCase.assignedReviewerId}>
                    {memberName(members ?? [], taxCase.assignedReviewerId)}
                  </span>
                ) : (
                  'Unassigned'
                )}
              </dd>
              <dt>Due date</dt>
              <dd>{dueDateLabel(taxCase.dueDate)}</dd>
              <dt>Case version</dt>
              <dd>{taxCase.version}</dd>
              <dt>Client</dt>
              <dd>
                {client ? (
                  <>
                    {client.displayName} · {client.clientKind} · PAN{' '}
                    {client.panMasked ?? 'not recorded'} · Email{' '}
                    {client.emailMasked ?? 'not recorded'}
                  </>
                ) : (
                  <span title={taxCase.clientId}>Client {shortId(taxCase.clientId)}</span>
                )}
              </dd>
            </dl>
          </section>

          <section className="panel" aria-labelledby="case-setup-heading">
            <h2 id="case-setup-heading">Case setup</h2>
            <p className="muted">
              The income categories this case expects to collect. This is typed case-setup
              information: it creates no income amount, income item or confirmed fact.
            </p>
            {setupNotice ? (
              <p className="state state-accepted" role="status">
                {setupNotice}
              </p>
            ) : null}
            <CaseSetupEditor
              key={`${taxCase.id}:${taxCase.version}`}
              taxCase={taxCase}
              etag={data.etag}
              locked={locked}
              onSaved={(next, etag) => {
                setData((current) => (current ? { ...current, taxCase: next, etag } : current));
                setSetupNotice(`Case setup saved at version ${next.version}.`);
              }}
            />
          </section>

          <section className="panel" aria-labelledby="income-heading">
            <h2 id="income-heading">Salary and other sources</h2>
            <p className="muted">
              Amounts are recorded as entered, with the source reference that supports them. The
              workspace does not compute a taxable amount or tax, and recording an item does not
              confirm a fact.
            </p>
            <SectionProblem label="Income items" error={data.income.error} />
            {data.income.items ? (
              <>
                <SalarySchedule
                  caseId={caseId}
                  items={data.income.items}
                  documents={data.documents.items ?? []}
                  locked={locked}
                  onChanged={() => setReloadKey((key) => key + 1)}
                />
                <OtherSourcesSchedule
                  caseId={caseId}
                  items={data.income.items}
                  documents={data.documents.items ?? []}
                  locked={locked}
                  onChanged={() => setReloadKey((key) => key + 1)}
                />
              </>
            ) : null}
            <div className="wizard-subsection">
              <h3>House property</h3>
              <p className="notice">
                House property is not available in this phase. Its scope and legal requirements are
                not approved, so no entry is offered here.
              </p>
            </div>
          </section>

          <section className="panel" aria-labelledby="deductions-heading">
            <h2 id="deductions-heading">Deductions (Chapter VI-A)</h2>
            <p className="muted">
              Each claim records the provision code, the amount claimed and the evidence you hold.
              Caps and eligibility are applied by the computation from released rules, not in this
              form, and recording a claim does not confirm a fact.
            </p>
            <SectionProblem label="Deduction claims" error={data.deductions.error} />
            {data.deductions.items ? (
              <DeductionSchedule
                caseId={caseId}
                items={data.deductions.items}
                documents={data.documents.items ?? []}
                locked={locked}
                onChanged={() => setReloadKey((key) => key + 1)}
              />
            ) : null}
          </section>

          <section className="panel" aria-labelledby="credits-heading">
            <h2 id="credits-heading">Taxes paid and TDS</h2>
            <p className="muted">
              Credits are recorded as claimed. Matching against the deductor or bank statement is
              recorded separately; a claimed credit is not a confirmed fact.
            </p>
            <SectionProblem label="Tax credits" error={data.credits.error} />
            {data.credits.items ? (
              <CreditSchedule
                caseId={caseId}
                items={data.credits.items}
                documents={data.documents.items ?? []}
                locked={locked}
                onChanged={() => setReloadKey((key) => key + 1)}
              />
            ) : null}
          </section>

          <section className="panel" aria-labelledby="elections-heading">
            <h2 id="elections-heading">Regime and elections</h2>
            <p className="muted">
              Elections are recorded as declared. The regime applied to a run is resolved from these
              elections and the released rule instructions, never chosen because its computed tax is
              lower. A conflicting election is surfaced as a blocker rather than silently resolved.
            </p>
            <p className="small muted">
              Case-declared regime (display only): {taxCase.selectedRegimeCode ?? 'not recorded'}.
              The election record below is the declaration the computation reads.
            </p>
            <SectionProblem label="Elections" error={data.elections.error} />
            {data.elections.items ? (
              <ElectionsEditor
                caseId={caseId}
                framework={taxCase.framework ?? ''}
                items={data.elections.items}
                locked={locked}
                onChanged={() => setReloadKey((key) => key + 1)}
              />
            ) : null}
          </section>

          <section className="panel" aria-labelledby="documents-heading">
            <h2 id="documents-heading">Documents and facts</h2>
            <p className="muted">
              Documents are evidence; facts are proposals until a reviewer confirms them. Only
              confirmed facts feed a computation snapshot, and confirmation happens in the facts
              screen, not here.
            </p>
            <h3>Documents</h3>
            <SectionProblem label="Documents" error={data.documents.error} />
            {data.documents.items && data.documents.items.length === 0 ? (
              <Empty>No documents recorded for this case.</Empty>
            ) : null}
            {data.documents.items && data.documents.items.length > 0 ? (
              <div className="table-scroll">
                <table className="trace-table">
                  <thead>
                    <tr>
                      <th scope="col">File</th>
                      <th scope="col">Type</th>
                      <th scope="col">Status</th>
                      <th scope="col">Uploaded</th>
                      <th scope="col">Scan</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.documents.items.map((document) => (
                      <tr key={document.id}>
                        <td>{document.filename}</td>
                        <td>{document.documentType}</td>
                        <td>{document.status}</td>
                        <td>{utcTimestamp(document.uploadedAt)}</td>
                        <td>{document.scanStatus}</td>
                        <td>
                          <a href={`/review/${document.id}`}>Open review</a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <h3>Recorded facts</h3>
            <SectionProblem label="Recorded facts" error={data.facts.error} />
            {data.facts.items ? (
              <p className="small muted">
                {plural(confirmed, 'confirmed fact')} · {plural(proposed, 'proposed fact')} ·{' '}
                {plural(disputed, 'disputed fact')}. Only confirmed facts feed a computation
                snapshot.
              </p>
            ) : null}
            {data.facts.items && data.facts.items.length === 0 ? (
              <Empty>No tax facts are recorded for this case.</Empty>
            ) : null}
            {data.facts.items && data.facts.items.length > 0 ? (
              <div className="table-scroll">
                <table className="trace-table">
                  <thead>
                    <tr>
                      <th scope="col">Fact</th>
                      <th scope="col">Value</th>
                      <th scope="col">Type</th>
                      <th scope="col">Status</th>
                      <th scope="col">Confirmed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.facts.items.map((fact) => (
                      <tr key={fact.id}>
                        <td>
                          <code>{fact.factCode}</code>
                        </td>
                        <td>{factValueText(fact.value)}</td>
                        <td>{fact.valueType}</td>
                        <td>
                          <span
                            className={`state ${
                              fact.status === 'CONFIRMED'
                                ? 'state-accepted'
                                : fact.status === 'DISPUTED'
                                  ? 'state-rejected'
                                  : ''
                            }`}
                          >
                            {fact.status}
                          </span>
                        </td>
                        <td>{utcTimestamp(fact.confirmedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          <section className="panel" aria-labelledby="imports-heading">
            <h2 id="imports-heading">Imports and reconciliation</h2>
            <p className="muted">
              Import AIS, Form 26AS or prefill data as proposals, compare it with what was entered
              and with Form 16, and decide each difference. Imported values never overwrite an
              entered value and stay proposals until a reviewer confirms them.
            </p>
            <ImportsReconciliation
              caseId={caseId}
              documents={data.documents.items ?? []}
              locked={locked}
              onChanged={() => setReloadKey((key) => key + 1)}
            />
          </section>

          <section className="panel" aria-labelledby="prior-year-heading">
            <h2 id="prior-year-heading">Compare with last year&apos;s return</h2>
            <PriorYearMissingItems
              caseId={caseId}
              assessmentYearLabel={data.period?.assessmentYearLabel ?? null}
            />
          </section>

          <section className="panel" aria-labelledby="reconciliations-heading">
            <h2 id="reconciliations-heading">Reconciliation runs</h2>
            <SectionProblem label="Reconciliation runs" error={data.reconciliations.error} />
            {data.reconciliations.items && data.reconciliations.items.length === 0 ? (
              <Empty>No reconciliation runs recorded for this case.</Empty>
            ) : null}
            {data.reconciliations.items && data.reconciliations.items.length > 0 ? (
              <>
                <div className="table-scroll">
                  <table className="trace-table">
                    <thead>
                      <tr>
                        <th scope="col">Type</th>
                        <th scope="col">Sources</th>
                        <th scope="col">Status</th>
                        <th scope="col">Outcome</th>
                        <th scope="col">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.reconciliations.items.map((view) => (
                        <tr key={view.summary.id}>
                          <td>{view.summary.reconciliationType}</td>
                          <td>
                            {view.summary.sourceA} ↔ {view.summary.sourceB}
                          </td>
                          <td>{view.summary.status}</td>
                          <td>{reconciliationSummaryText(view.summary.summary ?? null)}</td>
                          <td>{utcTimestamp(view.summary.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {data.reconciliations.items
                  .filter((view) => view.latest)
                  .map((view) => (
                    <ReconciliationItems key={view.summary.id} view={view} />
                  ))}
              </>
            ) : null}
          </section>

          <section className="panel" aria-labelledby="runs-heading">
            <h2 id="runs-heading">Calculation runs</h2>
            {engineeringRuns ? (
              <p className="notice">
                These are engineering outputs on a synthetic rules release. They are not tax results
                and cannot be filed.
              </p>
            ) : null}
            <SectionProblem label="Calculation runs" error={data.runs.error} />
            <PreviewPanel
              key={`${taxCase.id}:${taxCase.version}`}
              caseId={caseId}
              framework={taxCase.framework ?? ''}
              inputs={{
                confirmedFacts: (data.facts.items ?? []).filter(
                  (fact) => fact.status === 'CONFIRMED',
                ),
                incomeItems: data.income.items ?? [],
                deductionClaims: data.deductions.items ?? [],
                taxCredits: data.credits.items ?? [],
                taxElections: data.elections.items ?? [],
              }}
              onRan={() => setReloadKey((key) => key + 1)}
            />
            {data.runs.items && data.runs.items.length === 0 ? (
              <Empty>No computation runs recorded for this case.</Empty>
            ) : null}
            {data.runs.items && data.runs.items.length > 0 ? (
              <div className="table-scroll">
                <table className="trace-table">
                  <thead>
                    <tr>
                      <th scope="col">Run</th>
                      <th scope="col">Mode</th>
                      <th scope="col">Status</th>
                      <th scope="col">Result</th>
                      <th scope="col">Release</th>
                      <th scope="col">Approval</th>
                      <th scope="col">Computed</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.runs.items.map((run) => {
                      const decision = latestDecisionOf(run);
                      return (
                        <tr key={run.id}>
                          <td>#{run.runSequence}</td>
                          <td>{run.computationMode}</td>
                          <td>
                            {run.status}
                            {run.supersededByRunId ? ' · superseded' : ''}
                          </td>
                          <td>
                            {run.resultStatus === 'NOT_A_TAX_RESULT'
                              ? 'Not a tax result'
                              : 'Statutory'}
                          </td>
                          <td>
                            <code>{run.ruleReleaseCode}</code>
                          </td>
                          <td>
                            {decision
                              ? `${decisionLabel(decision)}${
                                  decision.decisionNote ? ` · ${decision.decisionNote}` : ''
                                }`
                              : run.approvals.length > 0
                                ? 'No live decision'
                                : 'Not decided'}
                          </td>
                          <td>{utcTimestamp(run.computedAt)}</td>
                          <td>
                            <a href={`/cases/${caseId}/calculations/${run.id}`}>Open run</a>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          <section className="panel" aria-labelledby="approval-heading">
            <h2 id="approval-heading">Review decision</h2>
            {currentRun ? (
              <>
                <dl className="detail">
                  <dt>Latest live run</dt>
                  <dd>
                    #{currentRun.runSequence} · {currentRun.status} ·{' '}
                    {currentRun.resultStatus === 'NOT_A_TAX_RESULT'
                      ? 'Not a tax result'
                      : 'Statutory'}
                  </dd>
                  <dt>Computed</dt>
                  <dd>{utcTimestamp(currentRun.computedAt)}</dd>
                  <dt>Decision</dt>
                  <dd>
                    {currentDecision ? decisionLabel(currentDecision) : 'No decision recorded'}
                  </dd>
                  {currentDecision ? (
                    <>
                      <dt>Decided</dt>
                      <dd>
                        {utcTimestamp(currentDecision.decidedAt)} by{' '}
                        {memberName(members ?? [], currentDecision.approverId)}
                      </dd>
                      <dt>Note</dt>
                      <dd>{currentDecision.decisionNote || 'No note recorded'}</dd>
                      <dt>Payload hash</dt>
                      <dd>
                        <code title={currentDecision.outputSha256}>
                          {currentDecision.outputSha256.slice(0, 16)}…
                        </code>
                      </dd>
                    </>
                  ) : null}
                </dl>
                <p>
                  <a href={`/cases/${caseId}/calculations/${currentRun.id}`}>
                    Open the latest computation run
                  </a>
                </p>
              </>
            ) : (
              <Empty>No live computation run exists, so no review decision can apply.</Empty>
            )}
          </section>
        </div>
        <TaxSummaryRail caseId={caseId} run={currentRun} />
      </div>
    </main>
  );
}

function ReadinessCard({
  code,
  title,
  state,
  summary,
  children,
}: {
  code: string;
  title: string;
  state: ReadinessState;
  summary: string;
  children: ReactNode;
}) {
  return (
    <article
      className="readiness-card"
      data-readiness={code}
      data-state={state}
      aria-label={`${title}: ${READINESS_STATE_LABELS[state]}`}
    >
      <h3>{title}</h3>
      <span className={`readiness-state ${READINESS_CLASSES[state]}`}>
        {READINESS_STATE_LABELS[state]}
      </span>
      <p>{summary}</p>
      {children}
    </article>
  );
}

function MissingItem({ item: issue, href }: { item: ReadinessItem; href: string }) {
  return (
    <li className={`missing-item ${SEVERITY_CLASSES[issue.classification]}`}>
      <span className={`readiness-state ${SEVERITY_CLASSES[issue.classification]}`}>
        {issue.workState === 'NOT_STARTED' && issue.classification !== 'BLOCKING'
          ? 'Not started'
          : issue.workState === 'NOT_STARTED'
            ? 'Not started · blocks submission'
            : CLASSIFICATION_LABELS[issue.classification]}
      </span>
      <div>
        <strong>{issue.title}</strong>
        <p className="small muted">{issue.detail}</p>
        <p className="small">
          <a href={href}>Open</a>{' '}
          <span className="muted">
            {issue.dimension === 'preparation'
              ? 'Preparation'
              : issue.dimension === 'taxData'
                ? 'Tax data'
                : 'Approval'}
          </span>
        </p>
      </div>
    </li>
  );
}

function ReconciliationItems({ view }: { view: ReconciliationView }) {
  if (view.itemsError) {
    return (
      <p className="problem" role="alert">
        Items for the latest {view.summary.reconciliationType} run are unavailable:{' '}
        {view.itemsError}
      </p>
    );
  }
  const unresolved =
    view.items?.filter((item) => item.matchStatus !== 'MATCHED' && item.resolutionCode === null) ??
    [];
  if (view.summary.status === 'FAILED') {
    return (
      <p className="problem" role="alert">
        The latest {view.summary.reconciliationType} run failed; no source comparison exists.
      </p>
    );
  }
  if (unresolved.length === 0) {
    return (
      <p className="small muted">
        Latest {view.summary.reconciliationType} run: no unresolved differences.
      </p>
    );
  }
  return (
    <div className="wizard-subsection">
      <h3>
        Unresolved differences in the latest {view.summary.reconciliationType} run (
        {unresolved.length})
      </h3>
      <div className="table-scroll">
        <table className="trace-table">
          <thead>
            <tr>
              <th scope="col">Match</th>
              <th scope="col">Source A</th>
              <th scope="col">Source B</th>
              <th scope="col">Difference</th>
              <th scope="col">Explanation</th>
            </tr>
          </thead>
          <tbody>
            {unresolved.map((item) => (
              <tr key={item.id}>
                <td>{item.matchStatus}</td>
                <td>
                  {item.sourceAReference ?? '—'} ({item.amountA ?? '—'})
                </td>
                <td>
                  {item.sourceBReference ?? '—'} ({item.amountB ?? '—'})
                </td>
                <td className="numeric">{item.differenceAmount ?? '—'}</td>
                <td>{item.explanation ?? 'No explanation recorded'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CaseSetupEditor({
  taxCase,
  etag,
  locked,
  onSaved,
}: {
  taxCase: TaxCase;
  etag: string | null;
  locked: boolean;
  onSaved: (taxCase: TaxCase, etag: string | null) => void;
}) {
  const initial = taxCase.caseSetup?.incomeSourceCategories ?? [];
  const [selected, setSelected] = useState<IncomeHead[]>([...initial]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = [...selected].sort().join(',') !== [...initial].sort().join(',');
  const recorded = taxCase.caseSetup;

  function toggle(code: IncomeHead): void {
    setSelected((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code],
    );
  }

  async function save(): Promise<void> {
    if (locked || saving) return;
    if (selected.length === 0) {
      setError('Select at least one income source category.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases/${taxCase.id}/case-setup`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': etag ?? `"${taxCase.version}"`,
        },
        body: JSON.stringify({ schemaVersion: 1, incomeSourceCategories: selected }),
      });
      if (response.ok) {
        const next = (await response.json()) as TaxCase;
        onSaved(next, response.headers.get('etag') ?? etag);
        return;
      }
      setError(
        response.status === 412
          ? 'This case changed since it was loaded. Refresh the workspace and try again.'
          : response.status === 409
            ? 'This case is locked; case setup cannot change.'
            : await problemText(response),
      );
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <fieldset className="wizard-fieldset" disabled={locked || saving}>
      <legend>Income source categories</legend>
      <div className="choice-list">
        {INCOME_CATEGORIES.map((category) => (
          <label key={category.code} className="choice-card">
            <input
              type="checkbox"
              value={category.code}
              checked={selected.includes(category.code)}
              onChange={() => toggle(category.code)}
            />
            <span>
              <strong>{category.label}</strong>
              <span className="small muted">{category.hint}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="small muted">
        {recorded
          ? `Recorded ${utcTimestamp(recorded.recordedAt)} · ${plural(
              recorded.incomeSourceCategories.length,
              'category',
              'categories',
            )}.`
          : 'No categories recorded yet.'}
      </p>
      {locked ? (
        <p className="notice notice-danger">
          This case is {caseStatusLabel(taxCase.status)}; case setup is immutable.
        </p>
      ) : null}
      {error ? (
        <p className="problem" role="alert">
          {error}
        </p>
      ) : null}
      {!locked ? (
        <button
          type="button"
          className="primary"
          onClick={() => void save()}
          disabled={!dirty || saving || selected.length === 0}
        >
          {saving ? 'Saving case setup…' : 'Save case setup'}
        </button>
      ) : null}
    </fieldset>
  );
}
