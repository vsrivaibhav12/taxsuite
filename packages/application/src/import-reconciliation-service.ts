import type { UUID } from '@taxsuite/domain';
import type { ExtractedFactView, WorkflowRepository } from './document-workflow';
import { ServiceError, type ActorContext } from './errors';
import {
  reconcileImports,
  type EnteredCredit,
  type EnteredOtherSource,
  type EnteredSalary,
  type ImportedFact,
} from './import-reconciliation';
import {
  LOCKED_CASE_STATUSES,
  type ReconciliationItemRecord,
  type ReconciliationRecord,
  type ResolutionCode,
  type TaxInputRepository,
} from './tax-inputs';
import type { TaxCaseRecord, TaxCaseRepository } from './tax-cases';

export const IMPORT_RECONCILIATION_TYPE = 'IMPORTS_VS_ENTERED';
const IMPORT_DOCUMENT_TYPES = [
  'AIS',
  'AIS_RAW',
  'FORM_26AS',
  'FORM_26AS_RAW',
  'TAXPAYER_PREFILL',
  'TAXPAYER_PREFILL_RAW',
] as const;
const MONEY = /^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/;

/**
 * MARK_AIS_FEEDBACK records that the preparer will give feedback on the AIS line in the income-tax
 * portal. It is record-only: nothing is sent to the portal (R14), the imported facts stay proposals,
 * and the item is stored as ESCALATED with a tagged note. ASSUMPTION_OWNER_UNVERIFIED: no separate
 * resolution code is added; it stays an open item for readiness until the AIS is updated.
 */
export type ImportDecision = 'ACCEPT' | 'CORRECT' | 'REJECT' | 'ESCALATE' | 'MARK_AIS_FEEDBACK';
export const AIS_FEEDBACK_NOTE_TAG = '[AIS_FEEDBACK] ';

/** Client and profile facts a prefill is compared with; read-only. */
export interface ReconciliationPeople {
  clientFor(
    firmId: UUID,
    clientId: UUID,
  ): Promise<{
    displayName: string;
    clientKind: string | null;
    residentialStatus: string | null;
    citizenship: string | null;
    taxpayerCategory: string | null;
  } | null>;
}

/** The existing extracted-fact review, so a decision confirms through the same audited path. */
export interface ExtractedFactReviewer {
  review(
    actor: ActorContext,
    documentId: UUID,
    factId: UUID,
    decision: 'ACCEPT' | 'CORRECT' | 'REJECT',
    options: { correctedValue?: unknown; note?: string },
  ): Promise<unknown>;
}

interface LoadedFact {
  fact: ImportedFact;
  raw: ExtractedFactView;
  documentId: UUID;
}

/**
 * Reconciles imported taxpayer data with the entered schedules and confirmed
 * Form 16 facts, and records reviewer decisions on the differences.
 *
 * It never writes an income item, deduction or tax credit: a decision confirms,
 * corrects or rejects the *imported proposal* through the ordinary fact review,
 * and records the outcome on the discrepancy item. Entered values stay exactly as
 * the preparer left them.
 */
export class ImportReconciliationService {
  constructor(
    private readonly inputs: TaxInputRepository,
    private readonly workflow: WorkflowRepository,
    private readonly cases: TaxCaseRepository,
    private readonly people: ReconciliationPeople,
    private readonly reviewer: ExtractedFactReviewer,
  ) {}

  async run(
    actor: ActorContext,
    caseId: UUID,
    sourceDocumentIds?: readonly UUID[],
  ): Promise<ReconciliationRecord> {
    const taxCase = await this.requireCase(actor, caseId, true);
    const period = await this.cases.findPeriodByCode(taxCase.periodCode);
    const [income, credits, confirmed, loaded, person] = await Promise.all([
      this.inputs.listIncomeItems(actor.firmId, caseId),
      this.inputs.listTaxCredits(actor.firmId, caseId),
      this.workflow.listTaxFacts(actor.firmId, caseId, { status: 'CONFIRMED' }),
      this.loadImportedFacts(actor, caseId, false, sourceDocumentIds),
      this.people.clientFor(actor.firmId, taxCase.clientId),
    ]);

    const text = (value: unknown): string | null =>
      typeof value === 'string' && MONEY.test(value) ? value : null;
    const fact = (code: string) => confirmed.find((entry) => entry.factCode === code)?.value;

    const salary: EnteredSalary[] = income
      .filter((item) => item.headCode === 'SALARY')
      .map((item) => ({
        id: item.id,
        sourceName: item.sourceName,
        gross: item.grossAmount,
        exempt: item.exemptAmount,
        taxable: item.taxableAmount,
      }));
    const otherSources: EnteredOtherSource[] = income
      .filter((item) => item.headCode === 'OTHER_SOURCES')
      .map((item) => ({
        id: item.id,
        subheadCode: item.subheadCode,
        sourceCategory:
          typeof item.details?.['sourceCategory'] === 'string'
            ? (item.details['sourceCategory'] as string)
            : null,
        gross: item.grossAmount,
      }));
    const enteredCredits: EnteredCredit[] = credits.map((credit) => ({
      id: credit.id,
      creditType: credit.creditType,
      amount: credit.amountClaimed,
      payer: credit.deductorOrBank,
    }));

    const result = reconcileImports({
      imports: loaded.map((entry) => entry.fact),
      salary,
      otherSources,
      credits: enteredCredits,
      form16: {
        salaryTaxable: text(fact('SALARY_TAXABLE')),
        tdsDeducted: text(fact('TDS_DEDUCTED')),
      },
      profile: {
        clientName: person?.displayName ?? '',
        clientKind: person?.clientKind ?? null,
        residentialStatus: person?.residentialStatus ?? null,
        citizenship: person?.citizenship ?? null,
        identityCategory: person?.taxpayerCategory ?? null,
        assessmentYear: period?.assessmentYearLabel ?? null,
      },
    });

    const record = await this.inputs.insertReconciliation({
      firmId: actor.firmId,
      caseId,
      reconciliationType: IMPORT_RECONCILIATION_TYPE,
      sourceA: 'ENTERED',
      sourceB: 'IMPORTS',
      summary: { ...result.summary, performedBy: actor.userId },
      items: result.items.map((item) => ({
        ...item,
        resolutionCode: null,
        resolutionNote: null,
        reviewedBy: null,
        reviewedAt: null,
        version: 1,
      })),
      actorId: actor.userId,
    });
    await this.audit(
      actor,
      caseId,
      'RECONCILIATION_RUN',
      record.id,
      'CREATE',
      null,
      record.summary,
    );
    return record;
  }

  async decide(
    actor: ActorContext,
    caseId: UUID,
    runId: UUID,
    itemId: UUID,
    request: {
      expectedVersion: number;
      decision: ImportDecision;
      note: string;
      correctedValue?: string;
    },
  ): Promise<ReconciliationItemRecord> {
    await this.requireCase(actor, caseId, true);
    const feedback = request.decision === 'MARK_AIS_FEEDBACK';
    const typed = request.note.trim();
    const note = feedback ? `${AIS_FEEDBACK_NOTE_TAG}${typed}` : typed;
    if (typed.length < 5 || note.length > 2000) {
      throw invalid('/note', 'note must contain 5 to 2000 characters');
    }
    const run = await this.inputs.findReconciliation(actor.firmId, caseId, runId);
    if (!run) throw new ServiceError('NOT_FOUND', 'Reconciliation run not found in this case');
    if (run.reconciliationType !== IMPORT_RECONCILIATION_TYPE) {
      throw new ServiceError(
        'CONFLICT',
        'Only an imports reconciliation run takes reviewer decisions',
      );
    }
    const item = run.items.find((entry) => entry.id === itemId);
    if (!item) throw new ServiceError('NOT_FOUND', 'Reconciliation item not found in this run');
    if (item.version !== request.expectedVersion) {
      throw new ServiceError(
        'PRECONDITION_FAILED',
        'The reconciliation item changed since it was read; refresh and retry',
      );
    }
    if (item.matchStatus === 'MATCHED') {
      throw new ServiceError('CONFLICT', 'A matched item needs no decision');
    }
    if (item.resolutionCode !== null && item.resolutionCode !== 'ESCALATED') {
      throw new ServiceError('CONFLICT', `This item is already resolved as ${item.resolutionCode}`);
    }

    const factIds = Array.isArray(item.itemData['factIds'])
      ? (item.itemData['factIds'] as string[])
      : [];
    const correctable = item.itemData['correctable'] as { factId: string; field: string } | null;
    let correctedField: { factId: string; field: string; value: string } | null = null;
    if (request.decision === 'CORRECT') {
      if (!correctable) {
        throw invalid(
          '/decision',
          'CORRECT applies only to an item backed by a single imported record with one amount',
        );
      }
      if (!request.correctedValue || !MONEY.test(request.correctedValue)) {
        throw invalid(
          '/correctedValue',
          'correctedValue must be a decimal amount with at most two decimals',
        );
      }
      correctedField = { ...correctable, value: request.correctedValue };
    }

    if (request.decision !== 'ESCALATE' && !feedback && factIds.length > 0) {
      const loaded = new Map(
        (await this.loadImportedFacts(actor, caseId, true)).map((entry) => [entry.fact.id, entry]),
      );
      const plan: Array<{
        entry: LoadedFact;
        decision: 'ACCEPT' | 'CORRECT' | 'REJECT';
        value?: unknown;
      }> = [];
      for (const factId of factIds) {
        const entry = loaded.get(factId);
        if (!entry) {
          throw new ServiceError(
            'CONFLICT',
            'An imported record behind this item is no longer available',
          );
        }
        const state = entry.raw.reviewState;
        const isCorrection = correctedField?.factId === factId;
        // Accepting a possible duplicate keeps one record and rejects the repeats, so the
        // credit exists once as a confirmed fact.
        const isRepeat =
          item.matchStatus === 'POSSIBLE_DUPLICATE' &&
          request.decision === 'ACCEPT' &&
          factId !== factIds[0];
        const rejecting = request.decision === 'REJECT' || isRepeat;
        const target = rejecting ? 'REJECTED' : isCorrection ? 'CORRECTED' : 'ACCEPTED';
        const alreadyAccepted =
          !rejecting &&
          request.decision === 'ACCEPT' &&
          (state === 'ACCEPTED' || state === 'CORRECTED');
        if (state === target || alreadyAccepted) continue;
        if (state !== 'PENDING') {
          throw new ServiceError(
            'CONFLICT',
            `An imported record behind this item was already reviewed as ${state}`,
          );
        }
        plan.push({
          entry,
          decision: rejecting ? 'REJECT' : isCorrection ? 'CORRECT' : 'ACCEPT',
          ...(isCorrection && correctedField
            ? {
                value: {
                  ...(entry.raw.extractedValue as Record<string, unknown>),
                  [correctedField.field]: correctedField.value,
                },
              }
            : {}),
        });
      }
      for (const step of plan) {
        await this.reviewer.review(
          actor,
          step.entry.documentId,
          step.entry.fact.id,
          step.decision,
          {
            note,
            ...(step.value !== undefined ? { correctedValue: step.value } : {}),
          },
        );
      }
    }

    const resolutionCode: ResolutionCode =
      request.decision === 'ACCEPT'
        ? 'ACCEPTED'
        : request.decision === 'CORRECT'
          ? 'CORRECTED'
          : request.decision === 'REJECT'
            ? 'REJECTED'
            : 'ESCALATED';
    const updated = await this.inputs.resolveReconciliationItem({
      firmId: actor.firmId,
      caseId,
      runId,
      itemId,
      expectedVersion: request.expectedVersion,
      resolutionCode,
      note,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
    await this.audit(actor, caseId, 'RECONCILIATION_ITEM', updated.id, 'UPDATE', item, updated);
    return updated;
  }

  /**
   * The facts of the latest successful extraction of each import document. Rejected
   * facts are left out of a run but are still found when a decision looks one up.
   */
  private async loadImportedFacts(
    actor: ActorContext,
    caseId: UUID,
    includeRejected = false,
    sourceDocumentIds?: readonly UUID[],
  ): Promise<LoadedFact[]> {
    if (sourceDocumentIds?.length === 0) {
      throw new ServiceError('VALIDATION_FAILED', 'sourceDocumentIds cannot be empty');
    }
    const selected = sourceDocumentIds ? new Set(sourceDocumentIds) : null;
    const documents = (await this.workflow.listDocuments(actor.firmId, caseId)).filter(
      (document) =>
        (IMPORT_DOCUMENT_TYPES as readonly string[]).includes(document.documentType) &&
        (!selected || selected.has(document.id)),
    );
    const loaded: LoadedFact[] = [];
    for (const document of documents) {
      const bundle = await this.workflow.listExtraction(document.id, actor.firmId);
      const latest = [...(bundle?.runs ?? [])]
        .filter((run) => run.status === 'SUCCEEDED' || run.status === 'PARTIAL')
        .sort((a, b) =>
          (b.completedAt ?? b.startedAt ?? '').localeCompare(a.completedAt ?? a.startedAt ?? ''),
        )[0];
      for (const raw of latest?.facts ?? []) {
        if (raw.factCode.startsWith('IMPORT.SOURCE')) continue;
        if (raw.factCode.startsWith('IDENTITY.')) continue;
        if (raw.reviewState === 'REJECTED' && !includeRejected) continue;
        loaded.push({
          raw,
          documentId: document.id,
          fact: {
            id: raw.id,
            documentId: document.id,
            documentType: document.documentType,
            factCode: raw.factCode,
            value: raw.reviewState === 'CORRECTED' ? raw.reviewedValue : raw.extractedValue,
            reviewState: raw.reviewState === 'REJECTED' ? ('PENDING' as const) : raw.reviewState,
          },
        });
      }
    }
    return loaded;
  }

  private async requireCase(
    actor: ActorContext,
    caseId: UUID,
    editable: boolean,
  ): Promise<TaxCaseRecord> {
    const taxCase = await this.cases.findById(actor.firmId, caseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (editable && LOCKED_CASE_STATUSES.has(taxCase.status)) {
      throw new ServiceError('CONFLICT', `The case is ${taxCase.status} and its inputs are locked`);
    }
    return taxCase;
  }

  private async audit(
    actor: ActorContext,
    caseId: UUID,
    entityType: string,
    entityId: UUID,
    actionCode: string,
    before: unknown,
    after: unknown,
  ): Promise<void> {
    await this.workflow.recordRevision({
      firmId: actor.firmId,
      caseId,
      actorId: actor.userId,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
      revision: { entityType, entityId, actionCode, before: before ?? null, after: after ?? null },
    });
    await this.workflow.appendAudit({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType,
      entityId,
      actionCode,
      after,
      ...(actor.correlationId !== undefined ? { correlationId: actor.correlationId } : {}),
    });
  }
}

function invalid(path: string, message: string): ServiceError {
  return new ServiceError('VALIDATION_FAILED', message, [{ path, code: 'INVALID_VALUE', message }]);
}
