import { Controller, Get, Param, Res } from '@nestjs/common';
// Nest injects these services through constructor metadata, which requires value imports.
/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  CapitalLossesService,
  CaseReadinessService,
  ClientService,
  ComputationService,
  DocumentService,
  TaxCaseService,
  TaxInputService,
  TaxpayerProfileService,
} from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import { can } from '@taxsuite/security';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { toResponse as toClient } from '../clients/clients.controller.js';
import { toResponse as toProfile } from '../clients/taxpayer-profile.controller.js';
import { parse } from '../common/validation.js';
import { toDocument } from '../documents/documents.controller.js';
import { ReturnPackagesService } from '../returns/return-packages.service.js';
import { toResponse as toTaxCase } from '../tax-cases/tax-cases.controller.js';
/* eslint-enable @typescript-eslint/consistent-type-imports */

const Uuid = z.string().uuid();
const RUN_LIMIT = 25;
/** Sections read at once. Each read checks out its own database connection, so this keeps one page load well below the pool size. */
const MAX_PARALLEL_READS = 3;
/** Pages followed for a paged list, so a busy trader's ledger is not cut off after the first page. */
const MAX_LIST_PAGES = 40;

/** Runs tasks with at most `limit` in flight at a time. */
function createGate(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  const release = (): void => {
    active -= 1;
    waiting.shift()?.();
  };
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    active += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

/** Reads every page of a cursor-paged list. */
async function readAllPages<T>(
  page: (cursor: string | undefined) => Promise<{ items: T[]; nextCursor: string | null }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let index = 0; index < MAX_LIST_PAGES; index += 1) {
    const result = await page(cursor);
    all.push(...result.items);
    if (!result.nextCursor) return all;
    cursor = result.nextCursor;
  }
  throw new Error('list has more pages than the canvas reads');
}

/**
 * One request for everything a case canvas shows. Each section is read through the same service,
 * and mapped by the same function, as its own endpoint, so the two cannot disagree. A section
 * that cannot be read is named in `failed` and left empty rather than failing the whole page.
 */
@Controller('tax-cases')
export class CanvasController {
  constructor(
    private readonly cases: TaxCaseService,
    private readonly clients: ClientService,
    private readonly profiles: TaxpayerProfileService,
    private readonly documents: DocumentService,
    private readonly inputs: TaxInputService,
    private readonly capitalLosses: CapitalLossesService,
    private readonly computations: ComputationService,
    private readonly packages: ReturnPackagesService,
    private readonly readiness: CaseReadinessService,
  ) {}

  @Get(':caseId/canvas')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('caseId') rawCaseId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorOf(session);
    const caseId = parse(Uuid, rawCaseId) as UUID;
    const principal = { userId: session.userId, firmId: session.firmId, roles: session.roles };
    response.setHeader('Cache-Control', 'no-store');

    // The case is required: a missing or forbidden case fails the request, as GET /tax-cases/{id} does.
    const taxCaseView = await this.cases.get(actor, caseId);

    const failed: string[] = [];
    const gate = createGate(MAX_PARALLEL_READS);
    const section = async <T>(
      label: string,
      allowed: boolean,
      read: () => Promise<T>,
      fallback: T,
    ): Promise<T> => {
      if (!allowed) {
        failed.push(label);
        return fallback;
      }
      try {
        return await gate(read);
      } catch {
        failed.push(label);
        return fallback;
      }
    };
    const list = <T>(label: string, allowed: boolean, read: () => Promise<T[]>) =>
      section<T[]>(label, allowed, read, []);
    const caseRead = can(principal, 'case:read');
    const clientRead = can(principal, 'client:read');
    const documentRead = can(principal, 'document:read');

    const [
      clientView,
      profileView,
      documents,
      facts,
      income,
      credits,
      deductions,
      elections,
      capitalTransactions,
      losses,
      runs,
      packages,
      readiness,
    ] = await Promise.all([
      section('Client', clientRead, () => this.clients.get(actor, taxCaseView.clientId), null),
      section(
        'Taxpayer profile',
        clientRead,
        () => this.profiles.get(actor, taxCaseView.clientId),
        null,
      ),
      list('Documents', documentRead, async () =>
        (await this.documents.list(actor, caseId)).items.map(toDocument),
      ),
      list('Facts', caseRead, () => this.inputs.listTaxFacts(actor, caseId, {})),
      list('Income items', caseRead, () => this.inputs.listIncomeItems(actor, caseId)),
      list('Tax credits', caseRead, () => this.inputs.listTaxCredits(actor, caseId)),
      list('Deductions', caseRead, () => this.inputs.listDeductionClaims(actor, caseId)),
      list('Elections', caseRead, () => this.inputs.listTaxElections(actor, caseId)),
      list(
        'Capital transactions',
        caseRead,
        () =>
          readAllPages((cursor) =>
            this.capitalLosses.listCapitalTransactions(actor, caseId, {
              ...(cursor !== undefined ? { cursor } : {}),
            }),
          ),
      ),
      list(
        'Loss balances',
        caseRead,
        () =>
          readAllPages((cursor) =>
            this.capitalLosses.listLossBalances(actor, caseId, {
              ...(cursor !== undefined ? { cursor } : {}),
            }),
          ),
      ),
      list('Calculation runs', caseRead, () =>
        this.computations.listRuns(actor, caseId, RUN_LIMIT),
      ),
      list('Return packages', caseRead, () => this.packages.list(actor, caseId)),
      section('Readiness', caseRead, () => this.readiness.assess(actor, caseId), null),
    ]);

    return {
      taxCase: toTaxCase(taxCaseView),
      taxCaseEtag: `"${taxCaseView.etag}"`,
      client: clientView ? toClient(clientView) : null,
      profile: profileView ? toProfile(profileView) : null,
      profileEtag: profileView ? `"${profileView.etag}"` : null,
      documents,
      facts,
      income,
      credits,
      deductions,
      elections,
      capitalTransactions,
      losses,
      runs,
      packages,
      readiness,
      failed,
      loadedAt: new Date().toISOString(),
    };
  }
}
