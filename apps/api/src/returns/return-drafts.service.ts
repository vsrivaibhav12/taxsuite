import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Injectable } from '@nestjs/common';
// Nest injects ComputationService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ComputationService, ServiceError, sha256Canonical, type ActorContext } from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import {
  ITR1_AY2026_27_ADAPTER_VERSION,
  buildItr1Ay2026_27Draft,
  type MappingEntry,
} from '@taxsuite/itr-adapters';
import {
  CANDIDATE_ITR1_SCHEMA_V1_1,
  Draft04StructuralValidator,
  type SchemaReleasePin,
} from '@taxsuite/validation';

const here = path.dirname(fileURLToPath(import.meta.url));
// apps/api/{src,dist}/returns -> repository root
const SCHEMA_DIR = path.resolve(
  here,
  '../../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1',
);

export interface ReturnDraftGate {
  id: 'GATE_A' | 'GATE_B' | 'GATE_C' | 'RUN';
  label: string;
  status: 'OPEN' | 'PASSED';
  detail: string;
}

export interface ReturnDraftIssue {
  code: string;
  path: string;
  message: string;
}

export interface ReturnDraftView {
  caseId: UUID;
  runId: UUID;
  formCode: 'ITR-1';
  assessmentYear: '2026-27';
  adapterVersion: string;
  schemaRelease: Pick<
    SchemaReleasePin,
    'schemaReleaseId' | 'schemaFileName' | 'schemaVersion' | 'schemaSha256' | 'approvalStatus'
  >;
  disclaimer: string;
  payload: Record<string, unknown>;
  payloadSha256: string;
  mapping: MappingEntry[];
  validation: {
    passed: boolean;
    issueCount: number;
    /** Capped; the count above is the full total. */
    issues: ReturnDraftIssue[];
  };
  gates: ReturnDraftGate[];
  exportable: false;
}

const ISSUE_CAP = 200;

@Injectable()
export class ReturnDraftService {
  private validator: Draft04StructuralValidator | null = null;

  constructor(private readonly computations: ComputationService) {}

  private structuralValidator(): Draft04StructuralValidator {
    if (!this.validator) {
      const bytes = readFileSync(path.join(SCHEMA_DIR, CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName));
      // Hash and Draft-04 checks run inside the constructor; a mismatch throws.
      this.validator = new Draft04StructuralValidator(
        { pin: CANDIDATE_ITR1_SCHEMA_V1_1, schemaBytes: bytes },
        { allowCandidate: true },
      );
    }
    return this.validator;
  }

  async build(actor: ActorContext, caseId: UUID, runId: UUID): Promise<ReturnDraftView> {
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
        'The ITR-1 candidate adapter covers AY 2026-27 under the Income-tax Act, 1961 only',
      );
    }

    const engineeringRelease = run.resultStatus !== 'STATUTORY';
    const draft = buildItr1Ay2026_27Draft({ input, computation: run.output, engineeringRelease });
    const result = this.structuralValidator().validate(draft.payload);
    const pin = CANDIDATE_ITR1_SCHEMA_V1_1;

    const gates: ReturnDraftGate[] = [
      {
        id: 'RUN',
        label: 'Computation basis',
        status: !engineeringRelease && run.computationMode === 'FINAL' ? 'PASSED' : 'OPEN',
        detail: engineeringRelease
          ? 'The run used the non-statutory engineering release; it is not a tax result.'
          : run.computationMode === 'FINAL'
            ? 'FINAL run on a statutory release.'
            : 'The run is a PREVIEW.',
      },
      {
        id: 'GATE_A',
        label: 'Gate A - CA approval of the ITR-1 field subset and mapping',
        status: 'OPEN',
        detail: 'The mapping in this draft is a candidate and has not been reviewed by the CA.',
      },
      {
        id: 'GATE_B',
        label: 'Gate B - approved form, schema, validation and utility pairing',
        status: pin.approvalStatus === 'APPROVED' ? 'PASSED' : 'OPEN',
        detail: `Schema ${pin.schemaVersion} is ${pin.approvalStatus}; activation needs the CA reviewer.`,
      },
      {
        id: 'GATE_C',
        label: 'Gate C - CA-approved golden case with independently derived expected JSON',
        status: 'OPEN',
        detail: 'No CA-approved golden fixture exists.',
      },
    ];

    return {
      caseId,
      runId,
      formCode: 'ITR-1',
      assessmentYear: '2026-27',
      adapterVersion: ITR1_AY2026_27_ADAPTER_VERSION,
      schemaRelease: {
        schemaReleaseId: pin.schemaReleaseId,
        schemaFileName: pin.schemaFileName,
        schemaVersion: pin.schemaVersion,
        schemaSha256: pin.schemaSha256,
        approvalStatus: pin.approvalStatus,
      },
      disclaimer:
        'REVIEW DRAFT - NOT FOR FILING. Candidate mapping on a candidate schema; export is disabled until Gates A, B and C pass.',
      payload: draft.payload,
      payloadSha256: sha256Canonical(draft.payload),
      mapping: draft.mapping,
      validation: {
        passed: result.passed,
        issueCount: result.issues.length,
        issues: result.issues.slice(0, ISSUE_CAP).map((issue) => ({
          code: issue.code,
          path: issue.path ?? '/',
          message: issue.message,
        })),
      },
      gates,
      exportable: false,
    };
  }
}
