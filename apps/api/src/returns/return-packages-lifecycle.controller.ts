import { Body, Controller, Get, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ServiceError, canonicalJson } from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';
// Nest injects the service through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { FilingRecordsService } from './filing-records.service.js';

const Uuid = z.string().uuid();

const IsoDateTime = z
  .string()
  .trim()
  .min(10)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Must be a valid ISO-8601 date or date-time',
  });

const ApprovePackageBody = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    note: z.string().trim().min(5).max(2000).optional(),
    payloadSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .strict();

const FilingRecordBody = z
  .object({
    filingMode: z.enum(['MANUAL_PORTAL', 'MANUAL_JSON']),
    filingStatus: z
      .enum([
        'SUBMITTED',
        'VERIFICATION_PENDING',
        'VERIFIED',
        'PROCESSED',
        'DEFECTIVE',
        'REJECTED',
        'UNKNOWN',
      ])
      .optional(),
    acknowledgementNumber: z.string().trim().min(1).max(64).optional(),
    ackNumber: z.string().trim().min(1).max(64).optional(),
    submittedAt: IsoDateTime.optional(),
    filedAt: IsoDateTime.optional(),
    verifiedAt: IsoDateTime.optional(),
    verificationDate: IsoDateTime.optional(),
    verificationMethod: z.string().trim().min(1).max(64).optional(),
    acknowledgementObjectKey: z.string().trim().min(1).max(500).optional(),
    evidenceDocumentId: Uuid.optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

function lifecycleActorOf(session: ServerSession) {
  return { ...actorOf(session), mfaSatisfied: session.mfaSatisfied };
}

@Controller('return-packages')
export class ReturnPackagesLifecycleController {
  constructor(private readonly lifecycle: FilingRecordsService) {}

  @Get(':packageId')
  @RequirePermission('case:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.lifecycle.getPackage(lifecycleActorOf(session), parse(Uuid, packageId) as UUID);
  }

  @Post(':packageId/validate')
  @HttpCode(200)
  @RequirePermission('package:download')
  async validate(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.lifecycle.validatePackage(
      lifecycleActorOf(session),
      parse(Uuid, packageId) as UUID,
    );
  }

  @Post(':packageId/approve')
  @HttpCode(200)
  @RequirePermission('package:approve')
  async approve(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return this.lifecycle.approvePackage(
      lifecycleActorOf(session),
      parse(Uuid, packageId) as UUID,
      parse(ApprovePackageBody, body),
    );
  }

  @Get(':packageId/download')
  @RequirePermission('package:download')
  async download(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.lifecycle.downloadPackage(
      lifecycleActorOf(session),
      parse(Uuid, packageId) as UUID,
    );
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Payload-Sha256', result.payloadSha256);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="return-package-${result.formCode}-v${result.packageVersion}.json"`,
    );
    // The exact bytes whose SHA-256 is the approved payload hash, so a filed copy can be checked
    // against the approval byte for byte (R13). Re-serialising the parsed object would reorder keys.
    response.type('application/json');
    return canonicalJson(result.payload);
  }

  @Post(':packageId/filing-records')
  @RequirePermission('filing:record')
  async createFilingRecord(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const parsed = parse(FilingRecordBody, body);
    const filingStatus =
      parsed.filingStatus ?? (parsed.filingMode === 'MANUAL_JSON' ? 'SUBMITTED' : undefined);
    if (!filingStatus) {
      throw new ServiceError('VALIDATION_FAILED', 'Request validation failed', [
        { path: '/filingStatus', code: 'REQUIRED', message: 'filingStatus is required' },
      ]);
    }
    if (
      parsed.acknowledgementNumber &&
      parsed.ackNumber &&
      parsed.acknowledgementNumber !== parsed.ackNumber
    ) {
      throw new ServiceError('VALIDATION_FAILED', 'Request validation failed', [
        {
          path: '/ackNumber',
          code: 'CONFLICTING_FIELDS',
          message: 'ackNumber and acknowledgementNumber must match if both are supplied',
        },
      ]);
    }

    const record = await this.lifecycle.createFilingRecord(
      lifecycleActorOf(session),
      parse(Uuid, packageId) as UUID,
      {
        filingMode: parsed.filingMode,
        filingStatus,
        acknowledgementNumber: parsed.acknowledgementNumber ?? parsed.ackNumber,
        submittedAt: parsed.submittedAt ?? parsed.filedAt,
        verifiedAt: parsed.verifiedAt ?? parsed.verificationDate,
        verificationMethod: parsed.verificationMethod,
        acknowledgementObjectKey: parsed.acknowledgementObjectKey,
        evidenceDocumentId: parsed.evidenceDocumentId as UUID | undefined,
        note: parsed.note,
      },
    );
    response.status(201);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader(
      'Location',
      `/api/v1/return-packages/${packageId}/filing-records/${record.id}`,
    );
    return record;
  }

  @Get(':packageId/filing-records')
  @RequirePermission('case:read')
  async listFilingRecords(
    @CurrentSession() session: ServerSession,
    @Param('packageId') packageId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    return {
      items: await this.lifecycle.listFilingRecords(
        lifecycleActorOf(session),
        parse(Uuid, packageId) as UUID,
      ),
    };
  }
}
