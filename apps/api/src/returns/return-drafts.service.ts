import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Injectable } from '@nestjs/common';
// Nest injects ComputationService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  ComputationService,
  ServiceError,
  TaxpayerIdentityService,
  TaxpayerProfileService,
  sha256Canonical,
  type ActorContext,
} from '@taxsuite/application';
import { ROLE_PERMISSIONS, type RoleCode } from '@taxsuite/security';
import type { TaxComputationOutput, UUID } from '@taxsuite/domain';
import {
  buildForm3cdDraft,
  createAy202627Bundle,
  formatDecimal,
  type Form3cdDraft,
  parseMoney,
  projectAdvanceTax,
  type AdvanceTaxProjection,
  type Decimal,
} from '@taxsuite/tax-engine';
import {
  ITR1_AY2026_27_ADAPTER_VERSION,
  buildItr1Ay2026_27Draft,
  buildItr2Ay2026_27Draft,
  buildItr3Ay2026_27Draft,
  buildItr4Ay2026_27Draft,
  buildFilingPack,
  checkPortalRules,
  ITR1_CATEGORY_BD_BUSINESS_RULES,
  ITR4_CATEGORY_BD_BUSINESS_RULES,
  type ItrDraftResult,
  type PresumptiveSummaryRow,
  type RegimeComparisonReport,
  classifyDraftIssues,
  type ClassifiedDraftIssue,
  type MappingEntry,
} from '@taxsuite/itr-adapters';
import {
  Draft04StructuralValidator,
  candidatePinForForm,
  type SchemaReleasePin,
  type ValidationIssue,
} from '@taxsuite/validation';

const SCHEMA_RELATIVE = path.join(
  'knowledge-base',
  '04_Forms_and_Schemas',
  'AY_2026_27',
  'ITR_1',
);

/**
 * Finds the archived schema folder. ITR_SCHEMA_DIR wins when set; otherwise the
 * knowledge base is looked up from this file upward, so the result does not
 * depend on how many folders deep a build places the compiled file.
 */
export function resolveSchemaDir(
  startDir: string = path.dirname(fileURLToPath(import.meta.url)),
  override: string | undefined = process.env.ITR_SCHEMA_DIR,
): string {
  if (override) return path.resolve(override);
  let dir = startDir;
  for (;;) {
    const candidate = path.join(dir, SCHEMA_RELATIVE);
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new ServiceError(
        'SERVICE_UNAVAILABLE',
        'The archived ITR-1 schema folder was not found; set ITR_SCHEMA_DIR',
      );
    }
    dir = parent;
  }
}

/**
 * The schema file of a pinned release. ITR_SCHEMA_DIR names the ITR-1 folder; another form's
 * folder is its sibling (ITR_4 next to ITR_1), unless the file is also in the named folder.
 */
export function resolveSchemaFile(pin: Pick<SchemaReleasePin, 'formCode' | 'schemaFileName'>): string {
  const primary = path.join(resolveSchemaDir(), pin.schemaFileName);
  if (existsSync(primary)) return primary;
  const sibling = path.join(
    resolveSchemaDir(),
    '..',
    `ITR_${pin.formCode.replace(/\D/g, '')}`,
    pin.schemaFileName,
  );
  return existsSync(sibling) ? sibling : primary;
}

/**
 * ITR-3 when the run has business income on regular books; ITR-4 for presumptive business or professional income. ITR-2 when ITR-1 cannot carry the case:
 * more than two properties, a house property loss to carry forward or brought forward, or total
 * income above Rs 50 lakh. Otherwise ITR-1.
 */
export function formForRun(output: {
  incomeByHead: Record<string, string | undefined>;
  totalIncome?: string;
  selectedRegimeDetail?: {
    businessBooks?: unknown;
    houseProperty?: {
      properties: unknown[];
      lossCarriedForward: string;
      broughtForwardSetOff: string;
    };
  };
}): 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4' {
  if (output.incomeByHead['BUSINESS_PROFESSION'] !== undefined) {
    // Regular books of account (a balance sheet and profit and loss account) are ITR-3; presumptive
    // income alone stays ITR-4.
    return output.selectedRegimeDetail?.businessBooks !== undefined ? 'ITR-3' : 'ITR-4';
  }
  const hp = output.selectedRegimeDetail?.houseProperty;
  const nonZero = (value: string | undefined): boolean => Number(value ?? '0') !== 0;
  if (
    (hp &&
      (hp.properties.length > 2 ||
        nonZero(hp.lossCarriedForward) ||
        nonZero(hp.broughtForwardSetOff))) ||
    Number(output.totalIncome ?? '0') > 5_000_000
  ) {
    return 'ITR-2';
  }
  return 'ITR-1';
}

export interface ReturnDraftGate {
  id: 'GATE_A' | 'GATE_B' | 'GATE_C' | 'RUN';
  label: string;
  /** UNVERIFIED never blocks; it marks work the owner has not yet verified (see docs/VERIFICATION_REGISTER.md). */
  status: 'OPEN' | 'PASSED' | 'UNVERIFIED';
  detail: string;
}

export type ReturnDraftIssue = ClassifiedDraftIssue;

export type DraftActor = ActorContext & { roles: readonly RoleCode[] };

/**
 * Identity values (PAN, DOB, bank accounts) are read only for roles that already
 * edit client data or approve returns. Everyone else still gets the draft, with
 * the identity sections reported as gaps.
 */
export function mayViewIdentity(roles: readonly RoleCode[]): boolean {
  return roles.some((role) => {
    const granted = ROLE_PERMISSIONS[role] ?? [];
    return granted.includes('client:write') || granted.includes('package:approve');
  });
}

function maskTail(value: string, keep: number): string {
  return value.length <= keep
    ? 'X'.repeat(value.length)
    : 'X'.repeat(value.length - keep) + value.slice(-keep);
}

type Json = Record<string, unknown>;

function child(node: unknown, key: string): Json | undefined {
  const value = (node as Json | undefined)?.[key];
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Json)
    : undefined;
}

/**
 * A copy of the payload that is safe to render in the browser. The package hash
 * is always taken over the unmasked payload, so masking never changes it. Masked
 * values are written as text, so the copy is for display only.
 */
export function maskPayloadForDisplay(payload: Json): Json {
  const copy = structuredClone(payload) as Json;
  const root = child(copy, 'ITR');
  const itr = child(root, 'ITR1') ?? child(root, 'ITR4') ?? child(root, 'ITR2');
  if (!itr) return copy;

  const personal = child(itr, 'PersonalInfo') ?? child(child(itr, 'PartA_GEN1'), 'PersonalInfo');
  if (personal && typeof personal.PAN === 'string') personal.PAN = maskTail(personal.PAN, 4);

  const declaration = child(child(itr, 'Verification'), 'Declaration');
  if (declaration && typeof declaration.AssesseeVerPAN === 'string') {
    declaration.AssesseeVerPAN = maskTail(declaration.AssesseeVerPAN, 4);
  }

  const address = child(personal, 'Address');
  if (address && typeof address.MobileNo === 'number') {
    address.MobileNo = maskTail(String(address.MobileNo), 4);
  }
  if (address && typeof address.EmailAddress === 'string') {
    const [local = '', domain = ''] = address.EmailAddress.split('@');
    address.EmailAddress = `${local.slice(0, 1)}***@${domain}`;
  }

  const refund = child(itr, 'Refund') ?? child(child(itr, 'PartB_TTI'), 'Refund');
  const banks = child(refund, 'BankAccountDtls')?.AddtnlBankDetails;
  if (Array.isArray(banks)) {
    for (const bank of banks as Json[]) {
      if (typeof bank.BankAccountNo === 'string') {
        bank.BankAccountNo = maskTail(bank.BankAccountNo, 4);
      }
    }
  }
  return copy;
}

/**
 * Gates that must all pass before a draft can become a filing package. The
 * same list is shown on the draft and on every frozen package.
 */
export function releaseGates(basis: {
  engineeringRelease: boolean;
  finalRun: boolean;
  schemaApprovalStatus: 'CANDIDATE' | 'APPROVED';
  schemaVersion: string;
  formCode?: 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4';
}): ReturnDraftGate[] {
  return [
    {
      id: 'RUN',
      label: 'Computation basis',
      status: !basis.engineeringRelease && basis.finalRun ? 'PASSED' : 'OPEN',
      detail: basis.engineeringRelease
        ? 'The run used the non-statutory engineering release; it is not a tax result.'
        : basis.finalRun
          ? 'FINAL run on a statutory release.'
          : 'The run is a PREVIEW.',
    },
    {
      id: 'GATE_A',
      label: `Mapping verification - ${basis.formCode ?? 'ITR-1'} field subset and mapping`,
      status: 'UNVERIFIED',
      detail: 'The mapping in this draft is built from the published form and has not yet been verified by the owner.',
    },
    {
      id: 'GATE_B',
      label: 'Schema verification - form, schema, validation and utility pairing',
      status: basis.schemaApprovalStatus === 'APPROVED' ? 'PASSED' : 'UNVERIFIED',
      detail: `Schema ${basis.schemaVersion} is ${basis.schemaApprovalStatus}; the owner has not yet verified the pairing.`,
    },
    {
      id: 'GATE_C',
      label: 'Golden-case verification - expected JSON confirmed by the owner',
      status: 'UNVERIFIED',
      detail: 'Golden cases are engineering-derived and not yet confirmed by the owner.',
    },
  ];
}

/** Everything a draft or a frozen package needs, including the unmasked payload. */
export interface FilingPackView {
  caseId: UUID;
  runId: UUID;
  formCode: string;
  assessmentYear: string;
  payloadSha256: string;
  readiness: 'READY_FOR_REVIEW' | 'BLOCKED';
  blockers: string[];
  regimeComparison: RegimeComparisonReport;
  presumptive: PresumptiveSummaryRow[];
  /** Reviewer-readable pack; carries no identity data. */
  markdown: string;
}

export interface AssembledDraft {
  view: ReturnDraftView;
  /** Unmasked. Never return this to a browser; it is hashed and encrypted only. */
  rawPayload: Record<string, unknown>;
  run: { outputSha256: string; resultStatus: 'STATUTORY' | 'NOT_A_TAX_RESULT' };
  validationIssueCount: number;
  computation: TaxComputationOutput;
  draft: ItrDraftResult;
  issues: ValidationIssue[];
}

export interface ReturnDraftView {
  caseId: UUID;
  clientId: UUID;
  runId: UUID;
  formCode: 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4';
  assessmentYear: '2026-27';
  adapterVersion: string;
  schemaRelease: Pick<
    SchemaReleasePin,
    | 'schemaReleaseId'
    | 'schemaFileName'
    | 'schemaVersion'
    | 'schemaSha256'
    | 'approvalStatus'
    | 'sourceUrl'
    | 'retrievedOn'
    | 'releaseDate'
    | 'utilityVersion'
  >;
  disclaimer: string;
  payload: Record<string, unknown>;
  payloadSha256: string;
  mapping: MappingEntry[];
  validation: {
    passed: boolean;
    issueCount: number;
    /** Issues the schema raises because data is not mapped yet (expected, not a defect). */
    incompleteMappingCount: number;
    /** Issues about a value the adapter did write (not expected). */
    schemaDefectCount: number;
    /** Capped; the count above is the full total. */
    issues: ReturnDraftIssue[];
  };
  gates: ReturnDraftGate[];
  /** False when the caller's role may not read identity data; those sections are then gaps. */
  identityIncluded: boolean;
  /** The payload above has PAN, mobile, email and account numbers masked for display. */
  payloadMasked: true;
  exportable: false;
}

const ISSUE_CAP = 200;

/**
 * The department issues software IDs (SW + 8 digits) to vendors; the firm sets its own
 * here. Without one, CreationInfo stays a reported gap rather than an invented value.
 */
function softwareIdentityFromEnv() {
  const swCreatedBy = process.env.TAXSUITE_SW_CREATED_BY;
  if (!swCreatedBy || !/^SW\d{8}$/.test(swCreatedBy)) return {};
  const jsonCreatedBy = process.env.TAXSUITE_JSON_CREATED_BY ?? swCreatedBy;
  return {
    softwareIdentity: {
      swVersionNo: process.env.TAXSUITE_SW_VERSION ?? '1.0',
      swCreatedBy,
      jsonCreatedBy: /^SW\d{8}$/.test(jsonCreatedBy) ? jsonCreatedBy : swCreatedBy,
      intermediaryCity: process.env.TAXSUITE_INTERMEDIARY_CITY ?? 'Delhi',
      jsonCreationDate: new Date().toISOString().slice(0, 10),
    },
  };
}

@Injectable()
export class ReturnDraftService {
  private readonly validators = new Map<string, Draft04StructuralValidator>();

  constructor(
    private readonly computations: ComputationService,
    private readonly identities: TaxpayerIdentityService,
    private readonly profiles: TaxpayerProfileService,
  ) {}

  private structuralValidator(pin: SchemaReleasePin): Draft04StructuralValidator {
    let validator = this.validators.get(pin.schemaSha256);
    if (!validator) {
      const bytes = readFileSync(resolveSchemaFile(pin));
      // Hash and Draft-04 checks run inside the constructor; a mismatch throws.
      validator = new Draft04StructuralValidator(
        { pin, schemaBytes: bytes },
        { allowCandidate: true },
      );
      this.validators.set(pin.schemaSha256, validator);
    }
    return validator;
  }

  async build(actor: DraftActor, caseId: UUID, runId: UUID): Promise<ReturnDraftView> {
    return (await this.assemble(actor, caseId, runId, 'RETURN_DRAFT')).view;
  }

  async assemble(
    actor: DraftActor,
    caseId: UUID,
    runId: UUID,
    purpose: 'RETURN_DRAFT' | 'RETURN_FREEZE',
  ): Promise<AssembledDraft> {
    const run = await this.computations.getRun(actor, caseId, runId);
    if (run.status !== 'SUCCEEDED' || !run.output) {
      throw new ServiceError(
        'CONFLICT',
        'This run produced no computation output, so no return draft can be built',
      );
    }
    const input = await this.computations.getRunInput(actor, caseId, runId);
    if (
      input.case.taxPeriod.framework !== 'ACT_1961' ||
      input.case.taxPeriod.assessmentYearLabel !== 'AY 2026-27'
    ) {
      throw new ServiceError(
        'CONFLICT',
        'The ITR-1, ITR-2, ITR-3 and ITR-4 candidate adapters cover AY 2026-27 under the Income-tax Act, 1961 only',
      );
    }

    const engineeringRelease = run.resultStatus !== 'STATUTORY';
    const identityIncluded = mayViewIdentity(actor.roles);
    let identity;
    if (identityIncluded) {
      const profile = await this.profiles.get(actor, input.case.clientId);
      identity = await this.identities.resolveForReturn(
        actor,
        input.case.clientId,
        profile.representativeAssessee,
        { purpose, caseId },
      );
    }
    const formCode = formForRun(run.output);
    const pin = candidatePinForForm(formCode);
    if (!pin) {
      throw new ServiceError('CONFLICT', `No schema release is pinned for ${formCode}`);
    }
    const build =
      formCode === 'ITR-4'
        ? buildItr4Ay2026_27Draft
        : formCode === 'ITR-3'
          ? buildItr3Ay2026_27Draft
          : formCode === 'ITR-2'
            ? buildItr2Ay2026_27Draft
            : buildItr1Ay2026_27Draft;
    const draft = build({
      input,
      computation: run.output,
      engineeringRelease,
      ...(identity ? { identity } : {}),
      wholeRupeeRounding: !engineeringRelease,
      ...softwareIdentityFromEnv(),
    });
    const result = this.structuralValidator(pin).validate(draft.payload);
    // Portal Category A arithmetic rules count as validation issues: a return that breaks one
    // would be rejected at upload, so it must not become a filing package.
    const portalViolations = checkPortalRules(draft.payload);
    const classified = [
      ...classifyDraftIssues(result.issues, draft.mapping),
      ...portalViolations.map(
        (violation): ClassifiedDraftIssue => ({
          code: `PORTAL_RULE_${violation.rule}`,
          path: violation.pointer,
          pointer: violation.pointer,
          message: `Portal validation rule ${violation.rule}: ${violation.message}`,
          category: 'SCHEMA_DEFECT',
        }),
      ),
    ];
    // A field the draft could not source is a validation issue even when the schema does not
    // require it: a filing package must not silently leave out income or a schedule.
    const covered = new Set(classified.map((issue) => issue.pointer));
    for (const entry of draft.mapping) {
      if (entry.status.startsWith('MAPPED') || covered.has(entry.path)) continue;
      classified.push({
        code: 'MAPPING_GAP',
        path: entry.path,
        pointer: entry.path,
        message: `Not mapped (${entry.status}): ${entry.note ?? entry.source}`,
        category: 'INCOMPLETE_MAPPING',
        mappingStatus: entry.status,
      });
    }
    const gates = releaseGates({
      engineeringRelease,
      finalRun: run.computationMode === 'FINAL',
      schemaApprovalStatus: pin.approvalStatus,
      schemaVersion: pin.schemaVersion,
      formCode,
    });

    const view: ReturnDraftView = {
      caseId,
      clientId: input.case.clientId,
      runId,
      formCode,
      assessmentYear: '2026-27',
      adapterVersion: ITR1_AY2026_27_ADAPTER_VERSION,
      schemaRelease: {
        schemaReleaseId: pin.schemaReleaseId,
        schemaFileName: pin.schemaFileName,
        schemaVersion: pin.schemaVersion,
        schemaSha256: pin.schemaSha256,
        approvalStatus: pin.approvalStatus,
        sourceUrl: pin.sourceUrl,
        retrievedOn: pin.retrievedOn,
        releaseDate: pin.releaseDate,
        utilityVersion: pin.utilityVersion,
      },
      disclaimer:
        'REVIEW DRAFT - NOT FOR FILING. Mapping, schema pairing and golden cases are owner-unverified; a package exports only from a statutory FINAL run with no validation issues, after a second person approves it.',
      payload: maskPayloadForDisplay(draft.payload),
      payloadSha256: sha256Canonical(draft.payload),
      mapping: draft.mapping,
      validation: {
        passed: result.passed && portalViolations.length === 0,
        issueCount: classified.length,
        incompleteMappingCount: classified.filter((i) => i.category === 'INCOMPLETE_MAPPING')
          .length,
        schemaDefectCount: classified.filter((i) => i.category === 'SCHEMA_DEFECT').length,
        issues: classified.slice(0, ISSUE_CAP),
      },
      gates,
      identityIncluded,
      payloadMasked: true,
      exportable: false,
    };
    return {
      view,
      rawPayload: draft.payload,
      run: { outputSha256: run.outputSha256, resultStatus: run.resultStatus },
      validationIssueCount: classified.length,
      computation: run.output,
      draft,
      issues: [
        ...result.issues,
        ...portalViolations.map(
          (violation): ValidationIssue => ({
            code: `PORTAL_RULE_${violation.rule}`,
            path: violation.pointer,
            message: violation.message,
            severity: 'ERROR',
          }),
        ),
        ...(formCode === 'ITR-1' || formCode === 'ITR-4'
          ? (formCode === 'ITR-1'
              ? ITR1_CATEGORY_BD_BUSINESS_RULES
              : ITR4_CATEGORY_BD_BUSINESS_RULES
            ).flatMap((rule) =>
              rule.evaluate(draft.payload, {
                formCode,
                assessmentYear: '2026-27',
                schemaReleaseId: pin.schemaReleaseId,
              }),
            )
          : []),
      ],
    };
  }

  /**
   * Reviewer-facing pack for a run: regime comparison, computation summary, validation, gaps and
   * trace, bound to the payload hash. It carries no identity data and nothing is persisted.
   */
  async filingPack(actor: DraftActor, caseId: UUID, runId: UUID): Promise<FilingPackView> {
    const assembled = await this.assemble(actor, caseId, runId, 'RETURN_DRAFT');
    const gapPaths = assembled.draft.mapping
      .filter((entry) => !entry.status.startsWith('MAPPED'))
      .map((entry) => entry.path);
    const pack = buildFilingPack({
      computation: assembled.computation,
      draft: assembled.draft,
      validationIssues: assembled.issues,
      gapPaths,
      generatedAt: assembled.computation.computedAt,
      ownerVerified: false,
      payloadSha256: assembled.view.payloadSha256,
    });
    return {
      caseId,
      runId,
      formCode: pack.formCode,
      assessmentYear: pack.assessmentYear,
      payloadSha256: pack.payloadSha256,
      readiness: pack.readiness,
      blockers: pack.blockers,
      regimeComparison: pack.regimeComparison,
      presumptive: pack.presumptive,
      markdown: pack.markdown,
    };
  }

  /** Advance-tax schedule from a run's tax before interest, TDS/TCS and advance tax already paid. */
  async advanceTaxProjection(
    actor: DraftActor,
    caseId: UUID,
    runId: UUID,
  ): Promise<AdvanceTaxProjection & { caseId: UUID; runId: UUID }> {
    const run = await this.computations.getRun(actor, caseId, runId);
    if (run.status !== 'SUCCEEDED' || !run.output) {
      throw new ServiceError(
        'CONFLICT',
        'This run produced no computation output, so no advance-tax projection can be built',
      );
    }
    const input = await this.computations.getRunInput(actor, caseId, runId);
    const applied = run.output.regimeComparison?.find((row) => row.applied);
    const sum = (types: string[]): Decimal =>
      input.credits
        .filter((credit) => types.includes(credit.creditType))
        .reduce((total, credit) => total.plus(parseMoney(credit.amountClaimed)), parseMoney('0'));
    const presumptive = input.incomeItems.some(
      (item) => item.headCode === 'BUSINESS_PROFESSION' && item.details['presumptiveScheme'] !== undefined,
    );
    const projection = projectAdvanceTax({
      bundle: createAy202627Bundle(),
      projectedTaxLiability: applied?.taxBeforeInterest ?? '0.00',
      expectedTdsTcs: formatDecimal(sum(['TDS', 'TCS'])),
      paid: input.credits
        .filter((credit) => credit.creditType === 'ADVANCE_TAX' && credit.paymentDate)
        .map((credit) => ({
          paidOn: credit.paymentDate as string,
          amount: credit.amountClaimed,
        })),
      presumptiveBusiness: presumptive,
    });
    return { caseId, runId, ...projection };
  }
  /**
   * Form 3CD particulars drafted from the run's business-books computation and its frozen trial
   * balance. Read-only; nothing is persisted, signed or exportable (R11, R14).
   */
  async form3cd(
    actor: DraftActor,
    caseId: UUID,
    runId: UUID,
  ): Promise<Form3cdDraft & { caseId: UUID; runId: UUID }> {
    const run = await this.computations.getRun(actor, caseId, runId);
    if (run.status !== 'SUCCEEDED' || !run.output) {
      throw new ServiceError(
        'CONFLICT',
        'This run produced no computation output, so no Form 3CD draft can be built',
      );
    }
    const input = await this.computations.getRunInput(actor, caseId, runId);
    const blocks = createAy202627Bundle().parameters['BP.DEPRECIATION.BLOCKS'];
    const blockLabels: Record<string, string> = {};
    if (Array.isArray(blocks)) {
      for (const entry of blocks as Array<{ code?: unknown; label?: unknown }>) {
        if (typeof entry.code === 'string' && typeof entry.label === 'string') {
          blockLabels[entry.code] = entry.label;
        }
      }
    }
    const draft = buildForm3cdDraft({
      businessBooks: run.output.selectedRegimeDetail?.businessBooks,
      input,
      blockLabels,
    });
    return { caseId, runId, ...draft };
  }
}
