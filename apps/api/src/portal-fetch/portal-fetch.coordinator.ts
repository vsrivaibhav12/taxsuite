import { Injectable, Logger } from '@nestjs/common';
import {
  ServiceError,
  type ActorContext,
  type PortalAcquisition,
  type PortalArtifactPatch,
  type PortalDownload,
  type PortalFetchArtifactRecord,
  type PortalFetchRunRecord,
} from '@taxsuite/application';
import type {
  PortalArtifactIntakeService,
  PortalFetchService,
  TaxpayerIdentityService,
} from '@taxsuite/application';
import {
  PortalArtifactError,
  type PortalArtifactIdentity,
  decryptAisJson,
  extractForm26asText,
  jobProducedProposals,
  validatePortalDownload,
  verifyAisIdentity,
  verifyForm26asIdentity,
  verifyPrefillIdentity,
} from '@taxsuite/integrations';

export const PORTAL_ACQUISITION = 'PORTAL_ACQUISITION';
export const PORTAL_FETCH_ENABLED = 'PORTAL_FETCH_ENABLED';

@Injectable()
export class PortalFetchCoordinator {
  private readonly logger = new Logger(PortalFetchCoordinator.name);
  private readonly activeRuns = new Set<string>();

  constructor(
    private readonly service: PortalFetchService,
    private readonly intake: PortalArtifactIntakeService,
    private readonly identities: TaxpayerIdentityService,
    private readonly acquisition: PortalAcquisition,
    private readonly enabled: boolean,
  ) {}

  status(): { enabled: boolean; mode: 'LOCAL_VISIBLE_BROWSER' } {
    return { enabled: this.enabled, mode: 'LOCAL_VISIBLE_BROWSER' };
  }

  private requireEnabled(): void {
    if (!this.enabled) {
      throw new ServiceError(
        'SERVICE_UNAVAILABLE',
        'Local portal acquisition is disabled; set PORTAL_FETCH_ENABLED=true on the preparer machine',
      );
    }
  }

  async launch(actor: ActorContext, runId: string): Promise<PortalFetchRunRecord> {
    this.requireEnabled();
    const run = await this.service.launch(actor, runId);
    this.start(actor, run.id);
    return run;
  }

  async resume(actor: ActorContext, runId: string): Promise<PortalFetchRunRecord> {
    this.requireEnabled();
    const run = await this.service.get(actor, runId);
    if (this.activeRuns.has(runId)) return run;
    if (!['NEEDS_USER_ACTION', 'GENERATING', 'RUNNING', 'AUTH_REQUIRED'].includes(run.state)) {
      throw new ServiceError('CONFLICT', `Portal fetch run is ${run.state} and cannot be resumed`);
    }
    const resumed = await this.service.transitionRun(actor, runId, 'RUNNING');
    this.start(actor, runId);
    return resumed;
  }

  async retry(actor: ActorContext, artifactId: string): Promise<PortalFetchRunRecord> {
    this.requireEnabled();
    const run = await this.service.retryArtifact(actor, artifactId);
    await this.service.transitionRun(actor, run.id, 'RUNNING');
    this.start(actor, run.id);
    return run;
  }

  async cancel(actor: ActorContext, runId: string): Promise<PortalFetchRunRecord> {
    const run = await this.service.cancel(actor, runId);
    await this.acquisition.cancel(runId);
    this.activeRuns.delete(runId);
    return run;
  }

  private start(actor: ActorContext, runId: string): void {
    if (this.activeRuns.has(runId)) return;
    this.activeRuns.add(runId);
    void this.execute(actor, runId)
      .catch(async (error: unknown) => {
        this.logger.error(
          `Portal fetch ${runId} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        const run = await this.service.get(actor, runId).catch(() => null);
        if (run && run.state !== 'CANCELLED') {
          await this.service.transitionRun(actor, runId, 'FAILED').catch(() => undefined);
        }
      })
      .finally(() => {
        this.activeRuns.delete(runId);
      });
  }

  private async execute(actor: ActorContext, runId: string): Promise<void> {
    const run = await this.service.get(actor, runId);
    await this.acquisition.execute(run, {
      onState: async (artifactId, patch) => {
        await this.service.transitionArtifact(actor, artifactId, patch);
      },
      onDownload: async (artifact, download) =>
        this.registerDownload(actor, run, artifact, download),
    });
    const current = await this.service.get(actor, runId);
    if (current.state === 'CANCELLED') return;
    if (
      current.artifacts.some(
        (item) =>
          item.fetchStatus === 'FAILED' ||
          item.ingestionStatus === 'REJECTED_IDENTITY' ||
          item.ingestionStatus === 'EXTRACTION_FAILED' ||
          item.ingestionStatus === 'SCAN_FAILED',
      )
    ) {
      await this.service.transitionRun(actor, runId, 'COMPLETED_WITH_ERRORS');
    } else if (current.artifacts.some((item) => item.fetchStatus === 'GENERATING')) {
      await this.service.transitionRun(actor, runId, 'GENERATING');
    } else if (
      current.artifacts.some(
        (item) => item.fetchStatus === 'NEEDS_USER_ACTION' || item.fetchStatus === 'AUTH_REQUIRED',
      )
    ) {
      await this.service.transitionRun(actor, runId, 'NEEDS_USER_ACTION');
    } else {
      await this.service.transitionRun(actor, runId, 'COMPLETED');
    }
  }

  /**
   * Ingests a file the user downloaded from the portal in their own browser (the TaxSuite Chrome
   * extension). It records a one-artifact portal-fetch run so the same state, audit trail and
   * identity gates (right taxpayer, right assessment year) apply as for a local acquisition run.
   * Nothing here contacts the portal, and the file is only a proposal until a preparer confirms it.
   */
  async ingestCapture(
    actor: ActorContext,
    caseId: string,
    input: {
      kind: PortalDownload['kind'];
      filename: string;
      bytes: Buffer;
      idempotencyKey: string;
      authorisationReference: string;
    },
  ): Promise<PortalFetchRunRecord> {
    const created = await this.service.create(
      actor,
      caseId,
      {
        authenticationMode: 'TAXPAYER',
        artifactKinds: [input.kind],
        authorisationReference: input.authorisationReference,
      },
      input.idempotencyKey,
    );
    // A replayed idempotency key returns the earlier run without ingesting the file twice.
    if (created.state !== 'DRAFT') return created;
    const artifact = created.artifacts[0];
    if (!artifact) throw new ServiceError('CONFLICT', 'The capture run has no artifact');
    await this.service.launch(actor, created.id);
    await this.service.transitionRun(actor, created.id, 'RUNNING');
    try {
      const patch = await this.registerDownload(actor, created, artifact, {
        kind: input.kind,
        filename: input.filename,
        bytes: input.bytes,
      });
      await this.service.transitionArtifact(actor, artifact.id, patch);
      await this.service.transitionRun(actor, created.id, 'COMPLETED');
    } catch (error) {
      await this.service.transitionRun(actor, created.id, 'COMPLETED_WITH_ERRORS');
      if (error instanceof PortalArtifactError) {
        throw new ServiceError('VALIDATION_FAILED', error.message, [
          { path: '/file', code: error.code, message: error.message },
        ]);
      }
      throw error;
    }
    return this.service.get(actor, created.id);
  }

  private async resolveIdentity(
    actor: ActorContext,
    run: PortalFetchRunRecord,
  ): Promise<PortalArtifactIdentity> {
    const resolved = await this.identities.resolveForReturn(actor, run.clientId, false, {
      purpose: 'PORTAL_ARTIFACT_DECRYPTION',
      caseId: run.caseId,
    });
    return {
      pan: resolved.pan,
      dateOfBirth: resolved.identity?.dateOfBirth ?? null,
      assessmentYear: run.assessmentYear,
      financialYear: run.financialYear,
    };
  }

  private metadata(
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    parentDocumentId?: string,
    transformation?: string,
  ): Record<string, unknown> {
    return {
      origin: 'OFFICIAL_PORTAL_DOWNLOAD',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      portalFetchRunId: run.id,
      portalFetchArtifactId: artifact.id,
      portalWorkflowVersion: 'itd.portal.2026-11.candidate',
      assessmentYear: run.assessmentYear,
      financialYear: run.financialYear,
      retrievedAt: new Date().toISOString(),
      ...(parentDocumentId ? { parentDocumentId } : {}),
      ...(transformation ? { transformation } : {}),
    };
  }

  private async registerDownload(
    actor: ActorContext,
    run: PortalFetchRunRecord,
    artifact: PortalFetchArtifactRecord,
    download: PortalDownload,
  ): Promise<PortalArtifactPatch> {
    try {
      validatePortalDownload(download);
      await this.service.transitionArtifact(actor, artifact.id, { ingestionStatus: 'VALIDATING' });
      const identity =
        artifact.kind === 'AIS_PDF' ||
        artifact.kind === 'TIS_PDF' ||
        artifact.kind === 'FORM_26AS_PDF'
          ? null
          : await this.resolveIdentity(actor, run);
      const originalBytes = download.bytes;
      let originalType = 'PORTAL_ORIGINAL';
      let originalMime = 'application/octet-stream';
      let derivativeBytes: Buffer | null = null;
      let derivativeType: string | null = null;
      let derivativeMime: string | null = null;
      let transformation: string | undefined;

      if (artifact.kind === 'PREFILL_JSON') {
        if (!identity) throw new Error('Prefill identity was not resolved');
        verifyPrefillIdentity(originalBytes, identity);
        originalType = 'TAXPAYER_PREFILL_RAW';
        originalMime = 'application/json';
      } else if (artifact.kind === 'AIS_JSON') {
        if (!identity) throw new Error('AIS identity was not resolved');
        derivativeBytes = decryptAisJson(originalBytes, identity);
        verifyAisIdentity(derivativeBytes, identity);
        originalType = 'AIS_DOWNLOAD';
        derivativeType = 'AIS_RAW';
        derivativeMime = 'application/json';
        transformation = 'AES_256_CBC_DECRYPT';
      } else if (artifact.kind === 'FORM_26AS_TXT') {
        if (!identity) throw new Error('Form 26AS identity was not resolved');
        const isZip = originalBytes[0] === 0x50 && originalBytes[1] === 0x4b;
        derivativeBytes = extractForm26asText(originalBytes, identity);
        verifyForm26asIdentity(derivativeBytes, identity);
        originalType = isZip ? 'FORM_26AS_DOWNLOAD' : 'FORM_26AS_RAW';
        originalMime = isZip ? 'application/zip' : 'text/plain';
        if (isZip) {
          derivativeType = 'FORM_26AS_RAW';
          derivativeMime = 'text/plain';
          transformation = 'ZIP_EXTRACT';
        }
      } else {
        originalType = artifact.kind;
        originalMime = 'application/pdf';
      }

      await this.service.transitionArtifact(actor, artifact.id, { ingestionStatus: 'REGISTERING' });
      const original = await this.intake.register(actor, run.caseId, {
        documentType: originalType,
        filename: download.filename,
        mimeType: originalMime,
        bytes: originalBytes,
        metadata: this.metadata(run, artifact),
        idempotencyKey: `portal-fetch:${artifact.id}:original`,
      });
      let derivative = original;
      if (derivativeBytes && derivativeType && derivativeMime) {
        derivative = await this.intake.register(actor, run.caseId, {
          documentType: derivativeType,
          filename:
            download.filename.replace(/\.[^.]+$/, '') +
            `.${derivativeType === 'AIS_RAW' ? 'json' : 'txt'}`,
          mimeType: derivativeMime,
          bytes: derivativeBytes,
          metadata: this.metadata(run, artifact, original.document.id, transformation),
          idempotencyKey: `portal-fetch:${artifact.id}:derivative`,
        });
      }
      const needsParser =
        derivativeType !== null ||
        artifact.kind === 'PREFILL_JSON' ||
        artifact.kind === 'FORM_26AS_TXT';
      const proposals = needsParser && jobProducedProposals(derivative.job);
      const duplicate = derivative.duplicate;
      derivativeBytes = null;
      return {
        fetchStatus: duplicate ? 'ALREADY_PRESENT' : 'DOWNLOADED',
        ingestionStatus: duplicate
          ? 'ALREADY_PRESENT'
          : needsParser
            ? proposals
              ? 'REVIEW_REQUIRED'
              : 'STORED_UNREAD'
            : 'COMPLETED',
        originalDocumentId: original.document.id,
        derivativeDocumentId: derivative.document.id,
        originalSha256: original.sha256,
        retrievedAt: new Date().toISOString(),
        errorCode: null,
        userActionCode: null,
      };
    } catch (error) {
      const code =
        error instanceof PortalArtifactError ? error.code : 'ARTIFACT_REGISTRATION_FAILED';
      const identityFailure = ['WRONG_CLIENT', 'WRONG_PERIOD', 'IDENTITY_UNVERIFIABLE'].includes(
        code,
      );
      await this.service.transitionArtifact(actor, artifact.id, {
        fetchStatus: 'FAILED',
        ingestionStatus: identityFailure ? 'REJECTED_IDENTITY' : 'NOT_READY',
        errorCode: code,
      });
      throw error;
    }
  }
}
