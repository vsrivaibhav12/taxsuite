import { Global, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import {
  CaseReadinessService,
  ClientService,
  ComputationService,
  ControlPlaneService,
  DocumentService,
  ExtractionService,
  FirmExpressPolicyService,
  FirmMemberService,
  ImportReconciliationService,
  InlineJobQueue,
  BooksService,
  NoticeService,
  IntimationService,
  TdsCrossYearService,
  FirmPartnerService,
  type FirmPartnerRepository,
  PortalArtifactIntakeService,
  PortalFetchService,
  tallySourceFromEnv,
  ServiceError,
  SessionService,
  TaxCaseService,
  TaxInputService,
  TaxPeriodService,
  TaxpayerIdentityService,
  TaxpayerProfileService,
  type AuditLog,
  type ComputationRepository,
  type ReturnPackageRepository,
  type TaxpayerIdentityRepository,
  type ImportIdentityContextProvider,
  type JobQueue,
  type ObjectStorage,
  type SessionRepository,
  type IdentityRepository,
  type TaxCaseRepository,
  type TaxPeriodDirectory,
  type WorkflowRepository,
  type TaxInputRepository,
  type TaxpayerProfileRepository,
  type ExtractionExecutor,
  type FirmMemberRepository,
  type ClientRepository,
  type BooksRepository,
  type NoticeRepository,
  type PortalFetchRepository,
} from '@taxsuite/application';
import { createProductionExtractionExecutor } from '@taxsuite/document-ingestion';
import {
  PgClientRepository,
  PgComputationRepository,
  PgControlPlaneRepository,
  PgFirmExpressPolicyRepository,
  PgFirmMemberRepository,
  PgIdentityRepository,
  createCaseAutoAdvanceHook,
  PgBooksRepository,
  PgNoticeRepository,
  PgTdsCrossYearRepository,
  PgFirmPartnerRepository,
  PgPortalFetchRepository,
  PgAuditLog,
  PgReturnPackageRepository,
  PgSessionRepository,
  PgTaxCaseRepository,
  PgTaxInputRepository,
  PgTaxPeriodRepository,
  PgTaxpayerIdentityRepository,
  PgTaxpayerProfileRepository,
  PgWorkflowRepository,
  createPool,
} from '@taxsuite/database';
import { objectStorageFromEnv } from '@taxsuite/storage';
import {
  UnconfiguredFieldProtector,
  createFieldProtector,
  parseRetiredKeyList,
  type ContentScanner,
  type SensitiveFieldProtector,
} from '@taxsuite/security';
import type { Pool } from 'pg';
import { sessionPolicyFromEnv } from '../auth/auth-settings.js';
import { apiRuntime } from '../runtime.js';
import { BullMqJobQueue } from './bullmq-job-queue.js';
import { contentScannerFromEnv } from './content-scanner.js';
import { PlaywrightPortalAcquisition } from '@taxsuite/integrations';
import {
  PORTAL_ACQUISITION,
  PORTAL_FETCH_ENABLED,
  PortalFetchCoordinator,
} from '../portal-fetch/portal-fetch.coordinator.js';

export const PG_POOL = 'PG_POOL';
export const SENSITIVE_FIELD_PROTECTOR = 'SENSITIVE_FIELD_PROTECTOR';
export const WORKFLOW_REPOSITORY = 'WORKFLOW_REPOSITORY';
export const TAX_INPUT_REPOSITORY = 'TAX_INPUT_REPOSITORY';
export const COMPUTATION_REPOSITORY = 'COMPUTATION_REPOSITORY';
export const CONTROL_PLANE_REPOSITORY = 'CONTROL_PLANE_REPOSITORY';
export const NOTICE_REPOSITORY = 'NOTICE_REPOSITORY';
export const TDS_CROSS_YEAR_REPOSITORY = 'TDS_CROSS_YEAR_REPOSITORY';
export const FIRM_PARTNER_REPOSITORY = 'FIRM_PARTNER_REPOSITORY';
export const BOOKS_REPOSITORY = 'BOOKS_REPOSITORY';
export const PORTAL_FETCH_REPOSITORY = 'PORTAL_FETCH_REPOSITORY';
export const OBJECT_STORAGE = 'OBJECT_STORAGE';
export const JOB_QUEUE = 'JOB_QUEUE';
export const EXTRACTION_EXECUTOR = 'EXTRACTION_EXECUTOR';
export const CONTENT_SCANNER = 'CONTENT_SCANNER';

/** Pool created by the API itself (closed on shutdown); test-injected pools are not owned. */
let ownedPool: Pool | undefined;
let ownedQueue: { close(): Promise<void> } | undefined;

function unavailablePool(): Pool {
  const fail = async (): Promise<never> => {
    throw new ServiceError(
      'SERVICE_UNAVAILABLE',
      'The database is not configured; set DATABASE_APP_URL before serving workflow requests',
    );
  };
  return { connect: fail, query: fail, end: async () => undefined } as unknown as Pool;
}

function resolvePool(): Pool {
  const override = apiRuntime().pool;
  if (override) return override;
  const connectionString = process.env.DATABASE_APP_URL;
  if (!connectionString) return unavailablePool();
  if (!ownedPool) {
    ownedPool = createPool({ connectionString, applicationName: 'taxsuite-api' });
  }
  return ownedPool;
}

function protectorFromRuntime(): SensitiveFieldProtector {
  const override = apiRuntime().fieldProtector;
  if (override) return override;
  const encryptionKey = process.env.FIELD_ENCRYPTION_KEY;
  const fingerprintKey = process.env.FIELD_FINGERPRINT_KEY;
  if (!encryptionKey || !fingerprintKey) return new UnconfiguredFieldProtector();
  return createFieldProtector({
    encryptionKey,
    fingerprintKey,
    ...(process.env.FIELD_ENCRYPTION_KEY_ID ? { keyId: process.env.FIELD_ENCRYPTION_KEY_ID } : {}),
    retiredEncryptionKeys: parseRetiredKeyList(process.env.FIELD_ENCRYPTION_KEYS_RETIRED),
  });
}

@Global()
@Module({
  providers: [
    { provide: PG_POOL, useFactory: resolvePool },
    { provide: SENSITIVE_FIELD_PROTECTOR, useFactory: protectorFromRuntime },
    { provide: OBJECT_STORAGE, useFactory: (): ObjectStorage => objectStorageFromEnv() },
    {
      provide: EXTRACTION_EXECUTOR,
      useFactory: () => apiRuntime().extractionExecutor ?? createProductionExtractionExecutor(),
    },
    {
      provide: CONTENT_SCANNER,
      useFactory: (): ContentScanner => apiRuntime().contentScanner ?? contentScannerFromEnv(),
    },
    {
      provide: 'CLIENT_REPOSITORY',
      useFactory: (pg: Pool) => new PgClientRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'AUDIT_LOG',
      useFactory: (pg: Pool): AuditLog => new PgAuditLog(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'RETURN_PACKAGE_REPOSITORY',
      useFactory: (pg: Pool): ReturnPackageRepository => new PgReturnPackageRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'TAXPAYER_IDENTITY_REPOSITORY',
      useFactory: (pg: Pool): TaxpayerIdentityRepository => new PgTaxpayerIdentityRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'TAXPAYER_PROFILE_REPOSITORY',
      useFactory: (pg: Pool): TaxpayerProfileRepository => new PgTaxpayerProfileRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'FIRM_MEMBER_REPOSITORY',
      useFactory: (pg: Pool): FirmMemberRepository => new PgFirmMemberRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: FirmExpressPolicyService,
      useFactory: (pg: Pool, audit: AuditLog) =>
        new FirmExpressPolicyService(new PgFirmExpressPolicyRepository(pg), audit),
      inject: [PG_POOL, 'AUDIT_LOG'],
    },
    {
      provide: 'TAX_CASE_REPOSITORY',
      useFactory: (pg: Pool) => new PgTaxCaseRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'TAX_PERIOD_DIRECTORY',
      useFactory: (pg: Pool): TaxPeriodDirectory => new PgTaxPeriodRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'SESSION_REPOSITORY',
      useFactory: (pg: Pool) => new PgSessionRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: 'IDENTITY_REPOSITORY',
      useFactory: (pg: Pool) => new PgIdentityRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: WORKFLOW_REPOSITORY,
      useFactory: (pg: Pool): WorkflowRepository => new PgWorkflowRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: TAX_INPUT_REPOSITORY,
      useFactory: (pg: Pool): TaxInputRepository => new PgTaxInputRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: COMPUTATION_REPOSITORY,
      useFactory: (pg: Pool): ComputationRepository => new PgComputationRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: CONTROL_PLANE_REPOSITORY,
      useFactory: (pg: Pool) => new PgControlPlaneRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: NOTICE_REPOSITORY,
      useFactory: (pg: Pool): NoticeRepository => new PgNoticeRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: TDS_CROSS_YEAR_REPOSITORY,
      useFactory: (pg: Pool) => new PgTdsCrossYearRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: FIRM_PARTNER_REPOSITORY,
      useFactory: (pg: Pool): FirmPartnerRepository => new PgFirmPartnerRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: BOOKS_REPOSITORY,
      useFactory: (pg: Pool): BooksRepository => new PgBooksRepository(pg),
      inject: [PG_POOL],
    },
    {
      // The Tally connector address must be loopback; anything else leaves the slot unconfigured.
      provide: BooksService,
      useFactory: (repository: BooksRepository) =>
        new BooksService(repository, tallySourceFromEnv(process.env.TALLY_CONNECTOR_URL)),
      inject: [BOOKS_REPOSITORY],
    },
    {
      provide: PORTAL_FETCH_REPOSITORY,
      useFactory: (pg: Pool): PortalFetchRepository => new PgPortalFetchRepository(pg),
      inject: [PG_POOL],
    },
    {
      provide: PORTAL_ACQUISITION,
      useFactory: () => apiRuntime().portalAcquisition ?? new PlaywrightPortalAcquisition(),
    },
    {
      provide: PORTAL_FETCH_ENABLED,
      useValue: process.env.PORTAL_FETCH_ENABLED === 'true' || process.env.NODE_ENV !== 'production',
    },
    {
      provide: PortalFetchService,
      useFactory: (repository: PortalFetchRepository, audit: AuditLog) =>
        new PortalFetchService(repository, audit),
      inject: [PORTAL_FETCH_REPOSITORY, 'AUDIT_LOG'],
    },
    {
      provide: PortalArtifactIntakeService,
      useFactory: (repository: WorkflowRepository, documents: DocumentService) =>
        new PortalArtifactIntakeService(repository, documents),
      inject: [WORKFLOW_REPOSITORY, DocumentService],
    },
    {
      provide: PortalFetchCoordinator,
      useFactory: (
        service: PortalFetchService,
        intake: PortalArtifactIntakeService,
        identities: TaxpayerIdentityService,
        acquisition,
        enabled: boolean,
      ) => new PortalFetchCoordinator(service, intake, identities, acquisition, enabled),
      inject: [
        PortalFetchService,
        PortalArtifactIntakeService,
        TaxpayerIdentityService,
        PORTAL_ACQUISITION,
        PORTAL_FETCH_ENABLED,
      ],
    },
    {
      provide: TdsCrossYearService,
      useFactory: (repository: PgTdsCrossYearRepository, cases: TaxCaseRepository) =>
        new TdsCrossYearService(repository, cases),
      inject: [TDS_CROSS_YEAR_REPOSITORY, 'TAX_CASE_REPOSITORY'],
    },
    {
      provide: NoticeService,
      useFactory: (repository: NoticeRepository) => new NoticeService(repository),
      inject: [NOTICE_REPOSITORY],
    },
    {
      provide: IntimationService,
      useFactory: (
        clients: ClientRepository,
        cases: TaxCaseRepository,
        packages: ReturnPackageRepository,
        computations: ComputationService,
        protector: SensitiveFieldProtector,
      ) =>
        new IntimationService({
          clients,
          cases,
          packages,
          protector,
          runs: {
            loadRunOutput: async (actor, caseId, runId) =>
              (await computations.getRun(actor, caseId, runId)).output,
          },
        }),
      inject: [
        'CLIENT_REPOSITORY',
        'TAX_CASE_REPOSITORY',
        'RETURN_PACKAGE_REPOSITORY',
        ComputationService,
        SENSITIVE_FIELD_PROTECTOR,
      ],
    },
    {
      provide: FirmPartnerService,
      useFactory: (repository: FirmPartnerRepository, inputs: TaxInputService) =>
        new FirmPartnerService(repository, inputs),
      inject: [FIRM_PARTNER_REPOSITORY, TaxInputService],
    },
    {
      provide: ControlPlaneService,
      useFactory: (repository, audit: AuditLog) => new ControlPlaneService(repository, audit),
      inject: [CONTROL_PLANE_REPOSITORY, 'AUDIT_LOG'],
    },
    {
      provide: SessionService,
      useFactory: (sessions: SessionRepository, identities: IdentityRepository) =>
        new SessionService(sessions, identities, sessionPolicyFromEnv()),
      inject: ['SESSION_REPOSITORY', 'IDENTITY_REPOSITORY'],
    },
    {
      provide: ClientService,
      useFactory: (repository, protector) => new ClientService(repository, protector),
      inject: ['CLIENT_REPOSITORY', SENSITIVE_FIELD_PROTECTOR],
    },
    {
      provide: TaxpayerProfileService,
      useFactory: (repository: TaxpayerProfileRepository) =>
        new TaxpayerProfileService(repository),
      inject: ['TAXPAYER_PROFILE_REPOSITORY'],
    },
    {
      provide: TaxpayerIdentityService,
      useFactory: (
        repository: TaxpayerIdentityRepository,
        clients: ClientRepository,
        protector: SensitiveFieldProtector,
        audit: AuditLog,
      ) => new TaxpayerIdentityService(repository, clients, protector, audit),
      inject: [
        'TAXPAYER_IDENTITY_REPOSITORY',
        'CLIENT_REPOSITORY',
        SENSITIVE_FIELD_PROTECTOR,
        'AUDIT_LOG',
      ],
    },
    {
      provide: FirmMemberService,
      useFactory: (repository: FirmMemberRepository) => new FirmMemberService(repository),
      inject: ['FIRM_MEMBER_REPOSITORY'],
    },
    {
      provide: TaxCaseService,
      useFactory: (repository, readiness: CaseReadinessService) =>
        new TaxCaseService(repository, async (actor, caseId) => {
          // The server re-derives readiness from persisted data; nothing from the browser is trusted.
          const result = await readiness.assess(actor, caseId);
          if (result.submission.allowed) return null;
          return result.submission.reasons.map((reason) => reason.message).join('; ');
        }),
      inject: ['TAX_CASE_REPOSITORY', CaseReadinessService],
    },
    {
      provide: CaseReadinessService,
      useFactory: (
        cases: TaxCaseRepository,
        inputs: TaxInputService,
        profiles: TaxpayerProfileService,
        documents: DocumentService,
        computations: ComputationService,
      ) => new CaseReadinessService(cases, inputs, profiles, documents, computations),
      inject: [
        'TAX_CASE_REPOSITORY',
        TaxInputService,
        TaxpayerProfileService,
        DocumentService,
        ComputationService,
      ],
    },
    {
      provide: TaxPeriodService,
      useFactory: (directory) => new TaxPeriodService(directory),
      inject: ['TAX_PERIOD_DIRECTORY'],
    },
    {
      provide: ExtractionService,
      useFactory: (
        repository: WorkflowRepository,
        storage: ObjectStorage,
        executor: ExtractionExecutor,
        protector: SensitiveFieldProtector,
        pg: Pool,
      ) =>
        new ExtractionService(
          repository,
          storage,
          executor,
          {
            provider: repository as WorkflowRepository & ImportIdentityContextProvider,
            protector: protector instanceof UnconfiguredFieldProtector ? null : protector,
          },
          createCaseAutoAdvanceHook(pg),
        ),
      inject: [
        WORKFLOW_REPOSITORY,
        OBJECT_STORAGE,
        EXTRACTION_EXECUTOR,
        SENSITIVE_FIELD_PROTECTOR,
        PG_POOL,
      ],
    },
    {
      provide: JOB_QUEUE,
      useFactory: (extraction: ExtractionService): JobQueue => {
        if ((process.env.QUEUE_DRIVER ?? 'inline') === 'bullmq') {
          const url = process.env.REDIS_URL;
          if (!url) {
            throw new ServiceError(
              'SERVICE_UNAVAILABLE',
              'QUEUE_DRIVER=bullmq requires REDIS_URL',
            );
          }
          ownedQueue = new BullMqJobQueue({ url });
          return ownedQueue as unknown as JobQueue;
        }
        const logger = new Logger('InlineJobQueue');
        return new InlineJobQueue(
          async (job) => {
            if (job.name === 'document.extract') {
              await extraction.processJob(job.firmId, job.jobId);
              return;
            }
            throw new Error(`No inline processor is registered for job "${job.name}"`);
          },
          (error) => logger.error(error instanceof Error ? error.message : String(error)),
        );
      },
      inject: [ExtractionService],
    },
    {
      provide: DocumentService,
      useFactory: (
        workflow: WorkflowRepository,
        storage: ObjectStorage,
        queue: JobQueue,
        scanner: ContentScanner,
        pg: Pool,
      ) =>
        new DocumentService(workflow, storage, queue, scanner, {
          publicBaseUrl: process.env.PUBLIC_BASE_URL ?? '',
          onCaseChanged: createCaseAutoAdvanceHook(pg),
        }),
      inject: [WORKFLOW_REPOSITORY, OBJECT_STORAGE, JOB_QUEUE, CONTENT_SCANNER, PG_POOL],
    },
    {
      provide: TaxInputService,
      useFactory: (
        inputs: TaxInputRepository,
        workflow: WorkflowRepository,
        cases: TaxCaseRepository,
        releases: ComputationService,
        pg: Pool,
      ) =>
        new TaxInputService(
          inputs,
          workflow,
          cases,
          { listReleases: (framework) => releases.listReleases(framework) },
          createCaseAutoAdvanceHook(pg),
        ),
      inject: [
        TAX_INPUT_REPOSITORY,
        WORKFLOW_REPOSITORY,
        'TAX_CASE_REPOSITORY',
        ComputationService,
        PG_POOL,
      ],
    },
    {
      provide: ImportReconciliationService,
      useFactory: (
        inputs: TaxInputRepository,
        workflow: WorkflowRepository,
        cases: TaxCaseRepository,
        clients: ClientRepository,
        profiles: TaxpayerProfileRepository,
        documents: DocumentService,
      ) =>
        new ImportReconciliationService(
          inputs,
          workflow,
          cases,
          {
            async clientFor(firmId, clientId) {
              const client = await clients.findById(firmId, clientId);
              if (!client) return null;
              const profile = await profiles.find(firmId, clientId);
              return {
                displayName: client.displayName,
                clientKind: client.clientKind,
                residentialStatus: profile?.residentialStatusDefault ?? null,
                citizenship: profile?.citizenshipCountry ?? null,
                taxpayerCategory: profile?.taxpayerCategory ?? null,
              };
            },
          },
          {
            review: (actor, documentId, factId, decision, options) =>
              documents.reviewExtractedFact(actor, documentId, factId, decision, options),
          },
        ),
      inject: [
        TAX_INPUT_REPOSITORY,
        WORKFLOW_REPOSITORY,
        'TAX_CASE_REPOSITORY',
        'CLIENT_REPOSITORY',
        'TAXPAYER_PROFILE_REPOSITORY',
        DocumentService,
      ],
    },
    {
      provide: ComputationService,
      useFactory: (
        computations: ComputationRepository,
        cases: TaxCaseRepository,
        inputs: TaxInputRepository,
        workflow: WorkflowRepository,
      ) =>
        new ComputationService(computations, cases, inputs, workflow, {
          allowEngineeringTestRelease: process.env.NODE_ENV !== 'production',
        }),
      inject: [
        COMPUTATION_REPOSITORY,
        'TAX_CASE_REPOSITORY',
        TAX_INPUT_REPOSITORY,
        WORKFLOW_REPOSITORY,
      ],
    },
  ],
  exports: [
    ClientService,
    FirmMemberService,
    FirmExpressPolicyService,
    TaxpayerProfileService,
    TaxpayerIdentityService,
    TaxCaseService,
    TaxPeriodService,
    SessionService,
    DocumentService,
    ExtractionService,
    TaxInputService,
    ImportReconciliationService,
    ComputationService,
    ControlPlaneService,
    CaseReadinessService,
    BooksService,
    NoticeService,
    IntimationService,
    TdsCrossYearService,
    FirmPartnerService,
    PortalFetchService,
    PortalArtifactIntakeService,
    PortalFetchCoordinator,
    PORTAL_FETCH_REPOSITORY,
    WORKFLOW_REPOSITORY,
    TAX_INPUT_REPOSITORY,
    COMPUTATION_REPOSITORY,
    CONTROL_PLANE_REPOSITORY,
    NOTICE_REPOSITORY,
    'RETURN_PACKAGE_REPOSITORY',
    'AUDIT_LOG',
    SENSITIVE_FIELD_PROTECTOR,
    OBJECT_STORAGE,
    JOB_QUEUE,
    PG_POOL,
  ],
})
export class PersistenceModule implements OnModuleDestroy {
  async onModuleDestroy(): Promise<void> {
    const queue = ownedQueue;
    ownedQueue = undefined;
    if (queue) await queue.close().catch(() => undefined);
    const pool = ownedPool;
    ownedPool = undefined;
    if (pool) await pool.end().catch(() => undefined);
  }
}
