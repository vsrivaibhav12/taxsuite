import { Body, Controller, Get, Inject, Injectable, Param, Post, Res } from '@nestjs/common';
// Nest injects these through constructor metadata, which requires the value imports.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import {
  CapitalLossesService,
  ComputationService,
  ServiceError,
  type ActorContext,
  type LossBalanceEntry,
  type WorkflowRepository,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import { parseMoney } from '@taxsuite/tax-engine';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
import { WORKFLOW_REPOSITORY } from '../persistence/persistence.module.js';

const Uuid = z.string().uuid();
const Apply = z.object({ targetCaseId: Uuid }).strict();

export interface CarryForwardItem {
  lossTypeCode: 'SHORT_TERM' | 'LONG_TERM';
  /** Period the loss arose in; for a brought-forward loss, its original period. */
  originPeriodCode: string;
  amount: string;
  source: 'CURRENT_YEAR' | 'BROUGHT_FORWARD';
  sourceLossId?: UUID;
}

export interface CarryForwardProposal {
  caseId: UUID;
  runId: UUID;
  sourcePeriodCode: string;
  nextPeriodCode: string;
  computationMode: 'PREVIEW' | 'FINAL';
  items: CarryForwardItem[];
  note: string;
}

/**
 * The period code of the year that follows `code`. Income years up to FY2025-26 are financial
 * years under the 1961 Act (`FY...`); from 2026-27 they are tax years under the 2025 Act
 * (`TY...`), so `FY2025-26` is followed by `TY2026-27` and `TY2026-27` by `TY2027-28`.
 * A suffix after the year range is kept.
 */
export function nextPeriodCode(code: string): string | undefined {
  const match = /^(?:FY|TY)(\d{4})-\d{2}(.*)$/.exec(code);
  if (!match) return undefined;
  const next = Number(match[1]) + 1;
  const prefix = next >= 2026 ? 'TY' : 'FY';
  return `${prefix}${next}-${String((next + 1) % 100).padStart(2, '0')}${match[2] ?? ''}`;
}

@Injectable()
export class CapitalLossCarryForwardService {
  constructor(
    private readonly computations: ComputationService,
    private readonly losses: CapitalLossesService,
    @Inject(WORKFLOW_REPOSITORY) private readonly workflow: WorkflowRepository,
  ) {}

  /** What a run leaves to carry forward; reads only, writes nothing. */
  async proposal(actor: ActorContext, caseId: UUID, runId: UUID): Promise<CarryForwardProposal> {
    const taxCase = await this.workflow.findCase(actor.firmId, caseId);
    if (!taxCase) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    const run = await this.computations.getRun(actor, caseId, runId);
    if (run.status !== 'SUCCEEDED' || !run.output) {
      throw new ServiceError(
        'CONFLICT',
        'This run produced no computation output, so there is nothing to carry forward',
      );
    }
    const next = nextPeriodCode(taxCase.periodCode);
    if (!next) {
      throw new ServiceError(
        'CONFLICT',
        `The period code ${taxCase.periodCode} cannot be read, so the next year is unknown`,
      );
    }
    const detail = run.output.selectedRegimeDetail?.capitalGains;
    const items: CarryForwardItem[] = [];
    if (detail) {
      if (parseMoney(detail.carryForward.shortTerm).greaterThan(0)) {
        items.push({
          lossTypeCode: 'SHORT_TERM',
          originPeriodCode: taxCase.periodCode,
          amount: detail.carryForward.shortTerm,
          source: 'CURRENT_YEAR',
        });
      }
      if (parseMoney(detail.carryForward.longTerm).greaterThan(0)) {
        items.push({
          lossTypeCode: 'LONG_TERM',
          originPeriodCode: taxCase.periodCode,
          amount: detail.carryForward.longTerm,
          source: 'CURRENT_YEAR',
        });
      }
      for (const loss of detail.broughtForward) {
        if (loss.lapsed || parseMoney(loss.remaining).lessThanOrEqualTo(0)) continue;
        items.push({
          lossTypeCode: loss.type,
          originPeriodCode: loss.originPeriodCode,
          amount: loss.remaining,
          source: 'BROUGHT_FORWARD',
          sourceLossId: loss.lossId,
        });
      }
    }
    return {
      caseId,
      runId,
      sourcePeriodCode: taxCase.periodCode,
      nextPeriodCode: next,
      computationMode: run.computationMode,
      items,
      note: 'Losses are set off in the order of s.74 and lapse after eight assessment years. The rows are recorded as UNVERIFIED in the next year until a preparer confirms them against the filed return.',
    };
  }

  /**
   * Records the proposal as loss balances in the client's next-year case. Done only on explicit
   * request from a final run, once per run: repeating it returns the rows already recorded.
   */
  async apply(
    actor: ActorContext,
    caseId: UUID,
    runId: UUID,
    targetCaseId: UUID,
  ): Promise<{ created: boolean; items: LossBalanceEntry[]; proposal: CarryForwardProposal }> {
    const proposal = await this.proposal(actor, caseId, runId);
    if (proposal.computationMode !== 'FINAL') {
      throw new ServiceError(
        'CONFLICT',
        'Only a final computation can be carried forward; a preview is not a tax result',
      );
    }
    const source = await this.workflow.findCase(actor.firmId, caseId);
    const target = await this.workflow.findCase(actor.firmId, targetCaseId);
    if (!source || !target) throw new ServiceError('NOT_FOUND', 'Tax case not found in this firm');
    if (target.clientId !== source.clientId) {
      throw new ServiceError('CONFLICT', 'The target case belongs to a different client');
    }
    if (target.periodCode !== proposal.nextPeriodCode) {
      throw new ServiceError(
        'CONFLICT',
        `The target case is for ${target.periodCode}; losses carry forward into ${proposal.nextPeriodCode}`,
      );
    }
    if (proposal.items.length === 0) {
      return { created: false, items: [], proposal };
    }

    const existing: LossBalanceEntry[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.losses.listLossBalances(actor, targetCaseId, {
        ...(cursor ? { cursor } : {}),
        limit: 100,
      });
      existing.push(...page.items.filter((item) => item.details['sourceRunId'] === runId));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    if (existing.length > 0) return { created: false, items: existing, proposal };

    const created: LossBalanceEntry[] = [];
    for (const item of proposal.items) {
      created.push(
        await this.losses.createLossBalance(actor, targetCaseId, {
          // The codes the loss-balance form writes, so the row is editable there and the
          // engine reads its term from the head.
          lossHeadCode:
            item.lossTypeCode === 'SHORT_TERM' ? 'CAPITAL_GAINS_STCL' : 'CAPITAL_GAINS_LTCL',
          lossTypeCode: 'BROUGHT_FORWARD',
          originPeriodCode: item.originPeriodCode,
          openingAmount: item.amount,
          utilisedAmount: '0.00',
          closingAmount: item.amount,
          verifiedStatus: 'UNVERIFIED',
          sourceReference: `Carried forward from calculation run ${runId}`,
          details: {
            sourceRunId: runId,
            sourceCaseId: caseId,
            carriedFrom: item.source,
            ...(item.sourceLossId ? { sourceLossId: item.sourceLossId } : {}),
          },
        }),
      );
    }
    return { created: true, items: created, proposal };
  }
}

@Controller('tax-cases')
export class CapitalLossCarryForwardController {
  constructor(private readonly service: CapitalLossCarryForwardService) {}

  @Get(':caseId/calculations/:runId/capital-loss-carry-forward')
  @RequirePermission('case:read')
  async proposal(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
  ) {
    return this.service.proposal(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
    );
  }

  @Post(':caseId/calculations/:runId/capital-loss-carry-forward')
  @RequirePermission('case:write')
  async apply(
    @CurrentSession() session: ServerSession,
    @Param('caseId') caseId: string,
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.service.apply(
      actorOf(session),
      parse(Uuid, caseId) as UUID,
      parse(Uuid, runId) as UUID,
      parse(Apply, body).targetCaseId as UUID,
    );
    response.status(result.created ? 201 : 200);
    response.setHeader('Cache-Control', 'no-store');
    return result;
  }
}
