import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
// Nest injects TaxInputService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CaseReadinessService,
  ImportReconciliationService,
  RESOLUTION_CODES,
  readinessToBulkResult,
  runBulk,
  ServiceError,
  TaxInputService,
} from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const Uuid = z.string().uuid();
const BulkReadinessBody = z
  .object({ caseIds: z.array(z.string().uuid()).min(1).max(200) })
  .strict();
const FACT_STATUSES = ['PROPOSED', 'CONFIRMED', 'DISPUTED', 'SUPERSEDED'] as const;

const FactListQuery = z.object({
  factCode: z.string().max(100).optional(),
  status: z.enum(FACT_STATUSES).optional(),
});

const FactCreate = z
  .object({
    factCode: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{1,63}$/),
    value: z.unknown().refine((value) => value !== undefined, 'value is required'),
    valueType: z.string().trim().min(1).max(40),
    sourceDocumentId: Uuid.nullable().optional(),
    sourceReference: z.string().max(300).nullable().optional(),
  })
  .strict();

const ReconciliationCreate = z
  .object({
    reconciliationType: z.enum([
      'FORM16_TDS_VS_TAX_CREDITS',
      'FORM16_SALARY_VS_INCOME_ITEMS',
      'IMPORTS_VS_ENTERED',
    ]),
    sourceA: z.string().trim().min(1).max(100),
    sourceB: z.string().trim().min(1).max(100),
    parameters: z.record(z.string(), z.unknown()).optional(),
    sourceDocumentIds: z
      .array(z.string().uuid())
      .max(100)
      .refine((items) => new Set(items).size === items.length)
      .optional(),
  })
  .strict();

const ReconciliationItemsQuery = z.object({
  matchStatus: z
    .enum(['MATCHED', 'MISMATCHED', 'MISSING_A', 'MISSING_B', 'POSSIBLE_DUPLICATE', 'NEEDS_REVIEW'])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const ReconciliationListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const SnapshotCreate = z
  .object({
    override: z
      .object({
        reason: z.string().trim().min(10).max(1000),
        token: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .strict()
      .optional(),
  })
  .strict();

const ReconciliationResolve = z
  .object({
    resolutionCode: z.enum(RESOLUTION_CODES),
    note: z.string().trim().min(5).max(2000),
  })
  .strict();

const ImportDecision = z
  .object({
    decision: z.enum(['ACCEPT', 'CORRECT', 'REJECT', 'ESCALATE', 'MARK_AIS_FEEDBACK']),
    note: z.string().trim().min(5).max(2000),
    correctedValue: z
      .string()
      .regex(/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/)
      .optional(),
  })
  .strict();

function versionOf(value: string | undefined): number {
  if (!value) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      {
        path: '/If-Match',
        code: 'REQUIRED',
        message: 'Send the ETag (version) returned with the item',
      },
    ]);
  }
  const match = /^"?(\d+)"?$/.exec(value.trim());
  if (!match?.[1]) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match must contain the item version');
  }
  return Number(match[1]);
}

@Controller('tax-cases')
export class TaxFactsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Get(':caseId/facts')
  @RequirePermission('case:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const filter = parse(FactListQuery, query);
    const items = await this.inputs.listTaxFacts(
      actorOf(session),
      parse(Uuid, caseId),
      {
        ...(filter.factCode !== undefined ? { factCode: filter.factCode } : {}),
        ...(filter.status !== undefined ? { status: filter.status } : {}),
      },
    );
    return { items };
  }

  @Post(':caseId/facts')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.createTaxFact(
      actorOf(session),
      parse(Uuid, caseId),
      parse(FactCreate, body),
    );
    response.status(201);
    response.setHeader('ETag', `"${record.version}"`);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/facts/${record.id}`);
    return record;
  }

  @Post(':caseId/facts/:factId/confirm')
  @RequirePermission('fact:confirm')
  async confirm(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('factId') factId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const record = await this.inputs.confirmTaxFact(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, factId),
    );
    response.setHeader('ETag', `"${record.version}"`);
    return record;
  }
}

@Controller('tax-cases')
export class InputSnapshotsController {
  constructor(private readonly inputs: TaxInputService) {}

  @Post(':caseId/input-snapshots')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(SnapshotCreate, body ?? {});
    const snapshot = await this.inputs.createSnapshot(actorOf(session), parse(Uuid, caseId), input);
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/input-snapshots/${snapshot.id}`);
    return {
      id: snapshot.id,
      caseId: snapshot.caseId,
      snapshotVersion: snapshot.snapshotVersion,
      sha256: snapshot.sha256,
      createdBy: snapshot.createdBy,
      createdAt: snapshot.createdAt,
    };
  }

  @Get(':caseId/input-snapshot-requirements')
  @RequirePermission('case:read')
  async requirements(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    return this.inputs.checkCompleteness(actorOf(session), parse(Uuid, caseId));
  }

  @Get(':caseId/input-snapshots')
  @RequirePermission('case:read')
  async list(@CurrentSession() session: ServerSession, @Param('caseId') caseId: string) {
    const items = await this.inputs.listSnapshots(actorOf(session), parse(Uuid, caseId));
    return { items };
  }

  @Get(':caseId/input-snapshots/:snapshotId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('snapshotId') snapshotId: string,
  ) {
    return this.inputs.getSnapshot(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, snapshotId),
    );
  }
}

@Controller('tax-cases')
export class ReconciliationsController {
  constructor(
    private readonly inputs: TaxInputService,
    private readonly importReconciliation: ImportReconciliationService,
  ) {}

  @Post(':caseId/reconciliations')
  @RequirePermission('case:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(ReconciliationCreate, body);
    const record =
      input.reconciliationType === 'IMPORTS_VS_ENTERED'
        ? await this.importReconciliation.run(
            actorOf(session),
            parse(Uuid, caseId),
            input.sourceDocumentIds,
          )
        : await this.inputs.reconcile(actorOf(session), parse(Uuid, caseId), {
            reconciliationType: input.reconciliationType,
            sourceA: input.sourceA,
            sourceB: input.sourceB,
          });
    response.status(201);
    response.setHeader('Location', `/api/v1/tax-cases/${caseId}/reconciliations/${record.id}`);
    return record;
  }

  @Get(':caseId/reconciliations')
  @RequirePermission('case:read')
  async list(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Query() query: unknown,
  ) {
    const input = parse(ReconciliationListQuery, query);
    return this.inputs.listReconciliations(actorOf(session), parse(Uuid, caseId), input.limit);
  }

  @Get(':caseId/reconciliations/:runId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.reconciliation(actorOf(session), parse(Uuid, caseId), parse(Uuid, runId));
  }

  @Get(':caseId/reconciliations/:runId/items')
  @RequirePermission('case:read')
  async items(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
    @Query() query: unknown,
  ) {
    const filter = parse(ReconciliationItemsQuery, query);
    const run = await this.reconciliation(actorOf(session), parse(Uuid, caseId), parse(Uuid, runId));
    const matching = filter.matchStatus
      ? run.items.filter((item) => item.matchStatus === filter.matchStatus)
      : run.items;
    return { items: matching.slice(0, filter.limit), nextCursor: null };
  }

  @Patch(':caseId/reconciliations/:runId/items/:itemId')
  @RequirePermission('case:write')
  async resolveItem(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(ReconciliationResolve, body);
    const item = await this.inputs.resolveReconciliationItem(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, runId),
      parse(Uuid, itemId),
      {
        expectedVersion: versionOf(ifMatch),
        resolutionCode: input.resolutionCode,
        note: input.note,
      },
    );
    response.setHeader('ETag', `"${item.version}"`);
    return item;
  }

  /**
   * Reviewer decision on one discrepancy of an imports reconciliation: accept,
   * correct, reject or escalate. Accepting, correcting or rejecting reviews the
   * imported proposals behind the item through the ordinary fact review; entered
   * schedules are never changed. Requires fact:confirm, which reviewers hold.
   */
  @Post(':caseId/reconciliations/:runId/items/:itemId/decision')
  @HttpCode(200)
  @RequirePermission('fact:confirm')
  async decide(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const input = parse(ImportDecision, body);
    const item = await this.importReconciliation.decide(
      actorOf(session),
      parse(Uuid, caseId),
      parse(Uuid, runId),
      parse(Uuid, itemId),
      {
        expectedVersion: versionOf(ifMatch),
        decision: input.decision,
        note: input.note,
        ...(input.correctedValue !== undefined ? { correctedValue: input.correctedValue } : {}),
      },
    );
    response.setHeader('ETag', `"${item.version}"`);
    return item;
  }

  private async reconciliation(
    actor: ReturnType<typeof actorOf>,
    caseId: string,
    runId: string,
  ) {
    const record = await this.inputs.getReconciliation(actor, caseId, runId);
    if (!record) throw new ServiceError('NOT_FOUND', 'Reconciliation run not found in this case');
    return record;
  }
}

@Controller("tax-cases")
export class CaseReadinessController {
  constructor(private readonly readiness: CaseReadinessService) {}

  /** Authoritative workflow readiness, derived from persisted data on every request. */
  @Post("bulk-readiness")
  @HttpCode(200)
  @RequirePermission("case:read")
  async bulk(@CurrentSession() session: ServerSession, @Body() body: unknown) {
    const { caseIds } = parse(BulkReadinessBody, body);
    const actor = actorOf(session);
    // Read-only: every case goes through the ordinary per-case access check and assessment.
    return runBulk(caseIds, async (caseId) =>
      readinessToBulkResult(await this.readiness.assess(actor, caseId)),
    );
  }

  @Get(":caseId/readiness")
  @RequirePermission("case:read")
  async get(@CurrentSession() session: ServerSession, @Param("caseId") caseId: string) {
    return this.readiness.assess(actorOf(session), parse(Uuid, caseId));
  }
}
