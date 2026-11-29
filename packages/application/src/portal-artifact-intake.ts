import { createHash } from 'node:crypto';
import type { UUID } from '@taxsuite/domain';
import type { SourceDocumentView, WorkflowRepository } from './document-workflow';
import type { DocumentService, RegisteredDocument } from './documents';
import type { ActorContext } from './errors';

export interface PortalArtifactRegistrationInput {
  documentType: string;
  filename: string;
  mimeType: string;
  bytes: Buffer;
  metadata: Record<string, unknown>;
  idempotencyKey: string;
}

export interface PortalArtifactRegistrationResult {
  document: SourceDocumentView;
  job: RegisteredDocument['job'] | null;
  sha256: string;
  duplicate: boolean;
}

/** Registers portal originals and derivatives through the ordinary document gate. */
export class PortalArtifactIntakeService {
  constructor(
    private readonly repository: WorkflowRepository,
    private readonly documents: DocumentService,
  ) {}

  async register(
    actor: ActorContext,
    caseId: UUID,
    input: PortalArtifactRegistrationInput,
  ): Promise<PortalArtifactRegistrationResult> {
    const sha256 = createHash('sha256').update(input.bytes).digest('hex');
    const duplicate = await this.repository.findActiveDocumentBySha(actor.firmId, caseId, sha256);
    if (duplicate) {
      return {
        document: {
          id: duplicate.id,
          caseId: duplicate.caseId,
          documentType: duplicate.documentType,
          filename: duplicate.originalFilename,
          mimeType: duplicate.mimeType,
          sizeBytes: duplicate.fileSizeBytes,
          sha256: duplicate.sha256,
          status: duplicate.status,
          uploadedAt: duplicate.uploadedAt,
          pageCount: duplicate.pageCount,
          scanStatus: duplicate.scan.status,
          scanEngine: duplicate.scan.engine,
          scanCompletedAt: duplicate.scan.completedAt,
        },
        job: null,
        sha256,
        duplicate: true,
      };
    }

    const intent = await this.documents.createIntent(actor, caseId, {
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.bytes.length,
      documentType: input.documentType,
      metadata: input.metadata,
    });
    await this.documents.storeUploadedBytes(actor, intent.uploadToken, input.bytes);
    const registered = await this.documents.register(
      actor,
      caseId,
      {
        documentType: input.documentType,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: input.bytes.length,
        uploadToken: intent.uploadToken,
        sha256,
      },
      input.idempotencyKey,
    );
    return { ...registered, sha256, duplicate: false };
  }
}
