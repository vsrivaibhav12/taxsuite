import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_ACTIONS,
  ServiceError,
  sha256Canonical,
  type AuditLog,
  type ReturnPackageRecord,
  type ReturnPackageRepository,
  type ReturnReviewDecision,
  type ReturnReviewRecord,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import { ROLE_PERMISSIONS, type SensitiveFieldProtector } from '@taxsuite/security';
import { SENSITIVE_FIELD_PROTECTOR } from '../persistence/persistence.module.js';
// Nest injects the draft service through constructor metadata, which needs the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  ReturnDraftService,
  maskPayloadForDisplay,
  mayViewIdentity,
  releaseGates,
  type DraftActor,
  type ReturnDraftGate,
} from './return-drafts.service.js';

export const RETURN_PACKAGE_REPOSITORY = 'RETURN_PACKAGE_REPOSITORY';

export interface ReturnPackageReviewView {
  id: UUID;
  reviewerId: UUID;
  decision: ReturnReviewDecision;
  kind: ReturnReviewRecord['approvalKind'];
  /** Plain-language label so a review is never mistaken for a filing approval. */
  label: string;
  note: string;
  payloadSha256: string;
  decidedAt: string;
}

export interface ReturnPackageView {
  id: UUID;
  caseId: UUID;
  runId: UUID;
  version: number;
  kind: ReturnPackageRecord['packageKind'];
  formCode: string;
  adapterVersion: string;
  schemaRelease: {
    schemaReleaseId: string;
    schemaVersion: string;
    schemaSha256: string;
    approvalStatus: 'CANDIDATE' | 'APPROVED';
  };
  resultStatus: ReturnPackageRecord['resultStatus'];
  payloadSha256: string;
  validationIssueCount: number;
  identityIncluded: boolean;
  createdBy: UUID | null;
  createdAt: string;
  /** True only for the newest version of the case. */
  current: boolean;
  /** A newer version exists; reviews of this one no longer count. */
  superseded: boolean;
  reviews: ReturnPackageReviewView[];
  /** The newest approving review, only while the package is current. */
  activeReview: ReturnPackageReviewView | null;
  gates: ReturnDraftGate[];
  disclaimer: string;
  /** Masked for display; omitted for roles that may not read identity data. */
  payload: Record<string, unknown> | null;
  payloadMasked: true;
  exportable: false;
}

const REVIEW_LABEL: Record<ReturnReviewRecord['approvalKind'], string> = {
  REVIEW_ACKNOWLEDGEMENT: 'Review acknowledgement - not a filing approval',
  FILING_APPROVAL: 'Filing approval',
};

function canApprove(actor: DraftActor): boolean {
  return actor.roles.some((role) => (ROLE_PERMISSIONS[role] ?? []).includes('package:approve'));
}

@Injectable()
export class ReturnPackagesService {
  constructor(
    private readonly drafts: ReturnDraftService,
    @Inject(RETURN_PACKAGE_REPOSITORY) private readonly repository: ReturnPackageRepository,
    @Inject(SENSITIVE_FIELD_PROTECTOR) private readonly protector: SensitiveFieldProtector,
    @Inject('AUDIT_LOG') private readonly audit: AuditLog,
  ) {}

  private reviewView(review: ReturnReviewRecord): ReturnPackageReviewView {
    return {
      id: review.id,
      reviewerId: review.reviewerId,
      decision: review.decision,
      kind: review.approvalKind,
      label: REVIEW_LABEL[review.approvalKind],
      note: review.note,
      payloadSha256: review.payloadSha256,
      decidedAt: review.decidedAt,
    };
  }

  /** Decrypts and masks the stored payload. Every call is audited by the caller. */
  private maskedPayloadOf(record: ReturnPackageRecord): Record<string, unknown> {
    const raw = JSON.parse(this.protector.reveal(record.payloadCiphertext)) as Record<
      string,
      unknown
    >;
    return maskPayloadForDisplay(raw);
  }

  private view(
    record: ReturnPackageRecord,
    reviews: ReturnReviewRecord[],
    payload: Record<string, unknown> | null,
  ): ReturnPackageView {
    const current = record.latestVersion === record.packageVersion;
    const views = reviews.map((review) => this.reviewView(review));
    return {
      id: record.id,
      caseId: record.caseId,
      runId: record.calculationRunId,
      version: record.packageVersion,
      kind: record.packageKind,
      formCode: record.formCode,
      adapterVersion: record.adapterVersion,
      schemaRelease: {
        schemaReleaseId: record.schemaPinId,
        schemaVersion: record.schemaVersion,
        schemaSha256: record.schemaSha256,
        approvalStatus: record.schemaApprovalStatus,
      },
      resultStatus: record.resultStatus,
      payloadSha256: record.payloadSha256,
      validationIssueCount: record.validationIssueCount,
      identityIncluded: record.identityIncluded,
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      current,
      superseded: !current,
      reviews: views,
      activeReview: current ? (views.find((review) => review.decision === 'APPROVED') ?? null) : null,
      gates: releaseGates({
        engineeringRelease: record.resultStatus !== 'STATUTORY',
        finalRun: record.resultStatus === 'STATUTORY',
        schemaApprovalStatus: record.schemaApprovalStatus,
        schemaVersion: record.schemaVersion,
      }),
      disclaimer:
        'REVIEW DRAFT - NOT FOR FILING. A review acknowledgement records that the exact payload was read; it is not a filing approval and unlocks nothing.',
      payload,
      payloadMasked: true,
      exportable: false,
    };
  }

  /**
   * Freezes the current draft. The payload contains identity data, so freezing
   * needs a role that may read it; the frozen copy is encrypted at rest.
   */
  async freeze(actor: DraftActor, caseId: UUID, runId: UUID): Promise<{ created: boolean; package: ReturnPackageView }> {
    if (!mayViewIdentity(actor.roles)) {
      throw new ServiceError(
        'FORBIDDEN',
        'Freezing a return draft needs a role that may read identity data',
      );
    }
    const assembled = await this.drafts.assemble(actor, caseId, runId, 'RETURN_FREEZE');
    if (!assembled.view.identityIncluded) {
      throw new ServiceError('CONFLICT', 'The draft was built without identity data');
    }
    const protectedPayload = this.protector.protect(JSON.stringify(assembled.rawPayload));
    const pin = assembled.view.schemaRelease;
    // A statutory, schema-valid draft becomes a FILING_PACKAGE when its release rows exist.
    const releaseRows =
      assembled.run.resultStatus === 'STATUTORY' && assembled.validationIssueCount === 0
        ? await this.repository.findReleaseRows({
            framework: 'ACT_1961',
            periodCode: 'AY2026-27',
            formCode: assembled.view.formCode,
            schemaVersion: pin.schemaVersion,
            adapterVersion: assembled.view.adapterVersion,
          })
        : null;
    const stored = await this.repository.insert({
      firmId: actor.firmId,
      caseId,
      calculationRunId: runId,
      packageKind: releaseRows ? 'FILING_PACKAGE' : 'REVIEW_DRAFT',
      formSchemaReleaseId: releaseRows?.formSchemaReleaseId ?? null,
      adapterReleaseId: releaseRows?.adapterReleaseId ?? null,
      formCode: assembled.view.formCode,
      adapterVersion: assembled.view.adapterVersion,
      schemaPinId: pin.schemaReleaseId,
      schemaVersion: pin.schemaVersion,
      schemaSha256: pin.schemaSha256,
      schemaApprovalStatus: releaseRows ? 'APPROVED' : pin.approvalStatus,
      calculationOutputSha256: assembled.run.outputSha256,
      resultStatus: assembled.run.resultStatus,
      payloadSha256: sha256Canonical(assembled.rawPayload),
      payloadCiphertext: protectedPayload.ciphertext,
      keyId: this.protector.keyId,
      mapping: assembled.view.mapping,
      validationIssueCount: assembled.validationIssueCount,
      identityIncluded: true,
      createdBy: actor.userId,
    });
    return {
      created: stored.created,
      package: this.view(
        stored.record,
        await this.reviewsOf(actor, caseId, stored.record.id),
        assembled.view.payload,
      ),
    };
  }

  private reviewsOf(actor: DraftActor, caseId: UUID, packageId: UUID): Promise<ReturnReviewRecord[]> {
    return this.repository.listReviews(actor.firmId, caseId, packageId);
  }

  async get(actor: DraftActor, caseId: UUID, packageId: UUID): Promise<ReturnPackageView> {
    const record = await this.repository.find(actor.firmId, caseId, packageId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Return package not found in this case');
    let payload: Record<string, unknown> | null = null;
    if (mayViewIdentity(actor.roles)) {
      await this.audit.record({
        firmId: actor.firmId,
        actorId: actor.userId,
        caseId,
        entityType: 'return_package',
        entityId: packageId,
        actionCode: AUDIT_ACTIONS.PACKAGE_PAYLOAD_REVEALED,
        reason: 'PACKAGE_VIEW',
        after: { version: record.packageVersion, keyId: record.keyId },
      });
      payload = this.maskedPayloadOf(record);
    }
    return this.view(record, await this.reviewsOf(actor, caseId, packageId), payload);
  }

  async list(actor: DraftActor, caseId: UUID): Promise<ReturnPackageView[]> {
    const records = await this.repository.list(actor.firmId, caseId);
    return Promise.all(
      records.map(async (record) =>
        this.view(record, await this.reviewsOf(actor, caseId, record.id), null),
      ),
    );
  }

  /**
   * Records a review of one exact payload. The caller states the hash they read;
   * a mismatch means the package was replaced under them and nothing is recorded.
   */
  async review(
    actor: DraftActor,
    caseId: UUID,
    packageId: UUID,
    input: { decision: ReturnReviewDecision; note: string; payloadSha256: string },
  ): Promise<ReturnPackageView> {
    if (!canApprove(actor)) {
      throw new ServiceError('FORBIDDEN', 'Reviewing a return package needs approval authority');
    }
    const record = await this.repository.find(actor.firmId, caseId, packageId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Return package not found in this case');
    if (record.createdBy === actor.userId) {
      throw new ServiceError('CONFLICT', 'The preparer of a return package cannot review it');
    }
    if (record.latestVersion !== record.packageVersion) {
      throw new ServiceError(
        'CONFLICT',
        `Version ${record.packageVersion} is superseded by version ${record.latestVersion}; review the current version`,
      );
    }
    if (input.payloadSha256 !== record.payloadSha256) {
      throw new ServiceError(
        'CONFLICT',
        'The payload hash you reviewed does not match this package; reload and review again',
      );
    }
    await this.repository.insertReview({
      firmId: actor.firmId,
      caseId,
      packageId,
      reviewerId: actor.userId,
      decision: input.decision,
      approvalKind: record.packageKind === 'FILING_PACKAGE' ? 'FILING_APPROVAL' : 'REVIEW_ACKNOWLEDGEMENT',
      note: input.note,
      payloadSha256: record.payloadSha256,
    });
    return this.get(actor, caseId, packageId);
  }

  /**
   * A filing approval needs a statutory FINAL run, a FILING_PACKAGE, passing
   * validation and a current version. Verification items (UNVERIFIED) never
   * block. While any blocking gate is OPEN the request is refused with the
   * gates named, and nothing is recorded.
   */
  async requestFilingApproval(actor: DraftActor, caseId: UUID, packageId: UUID): Promise<never> {
    if (!canApprove(actor)) {
      throw new ServiceError('FORBIDDEN', 'Approving a return package needs approval authority');
    }
    const record = await this.repository.find(actor.firmId, caseId, packageId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Return package not found in this case');
    const open = this.view(record, [], null)
      .gates.filter((gate) => gate.status === 'OPEN')
      .map((gate) => gate.label);
    await this.audit.record({
      firmId: actor.firmId,
      actorId: actor.userId,
      caseId,
      entityType: 'return_package',
      entityId: packageId,
      actionCode: AUDIT_ACTIONS.PACKAGE_FILING_APPROVAL_REFUSED,
      after: { version: record.packageVersion, openGateCount: open.length },
    });
    throw new ServiceError(
      'CONFLICT',
      `A filing approval is not available. Open gates: ${open.join('; ') || 'package kind is a review draft'}`,
    );
  }
}
