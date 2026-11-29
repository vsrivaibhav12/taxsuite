import type { UUID } from '@taxsuite/domain';
import type {
  PortalArtifactPatch,
  PortalFetchArtifactRecord,
  PortalFetchRunRecord,
} from './portal-fetch';

export interface PortalDownload {
  kind: PortalFetchArtifactRecord['kind'];
  filename: string;
  bytes: Buffer;
  suggestedFilename?: string;
}

export interface PortalAcquisitionHooks {
  onState(artifactId: UUID, patch: PortalArtifactPatch): Promise<void>;
  onDownload(
    artifact: PortalFetchArtifactRecord,
    download: PortalDownload,
  ): Promise<PortalArtifactPatch>;
}

/** Browser/vendor boundary. Implementations must never receive portal credentials. */
export interface PortalAcquisition {
  execute(run: PortalFetchRunRecord, hooks: PortalAcquisitionHooks): Promise<void>;
  cancel(runId: UUID): Promise<void>;
}
