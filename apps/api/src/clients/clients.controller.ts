import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Res } from '@nestjs/common';
// Nest injects ClientService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ClientService, ServiceError, type ClientView } from '@taxsuite/application';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentSession, RequirePermission, actorOf } from '../auth/decorators.js';
import type { ServerSession } from '../auth/session.js';
import { parse } from '../common/validation.js';

const CLIENT_KINDS = [
  'INDIVIDUAL',
  'HUF',
  'FIRM',
  'LLP',
  'COMPANY',
  'AOP_BOI',
  'TRUST',
  'LOCAL_AUTHORITY',
  'OTHER',
] as const;

const Uuid = z.string().uuid();

const ClientCreateSchema = z
  .object({
    clientKind: z.enum(CLIENT_KINDS),
    displayName: z.string().trim().min(1).max(200),
    legalName: z.string().trim().max(250).optional(),
    pan: z.string().trim().max(20).optional(),
    email: z.string().trim().max(254).optional(),
    mobile: z.string().trim().max(30).optional(),
    address: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const ClientPatchSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200).optional(),
    legalName: z.string().trim().max(250).optional(),
    email: z.string().trim().max(254).optional(),
    mobile: z.string().trim().max(30).optional(),
    address: z.record(z.string(), z.unknown()).optional(),
    notes: z.string().max(5000).optional(),
  })
  .strict();

const ClientListSchema = z.object({
  search: z.string().max(120).optional(),
  cursor: z.string().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function toResponse(view: ClientView): Record<string, unknown> {
  return {
    id: view.id,
    clientKind: view.clientKind,
    displayName: view.displayName,
    legalName: view.legalName,
    panMasked: view.panMasked,
    emailMasked: view.emailMasked,
    mobileMasked: view.mobileMasked,
    isActive: view.isActive,
    createdAt: view.createdAt,
  };
}

function ifMatchOf(value: string | undefined): string {
  if (!value) {
    throw new ServiceError('VALIDATION_FAILED', 'If-Match is required', [
      { path: '/If-Match', code: 'REQUIRED', message: 'Send the ETag returned with the resource' },
    ]);
  }
  return value;
}

@Controller('clients')
export class ClientsController {
  constructor(private readonly clients: ClientService) {}

  @Get()
  @RequirePermission('client:read')
  async list(@CurrentSession() session: ServerSession, @Query() query: unknown) {
    const input = parse(ClientListSchema, query);
    return this.clients.list(actorOf(session), {
      ...(input.search !== undefined ? { search: input.search } : {}),
      ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
      limit: input.limit,
    });
  }

  @Post()
  @RequirePermission('client:write')
  async create(
    @CurrentSession() session: ServerSession,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.clients.create(actorOf(session), parse(ClientCreateSchema, body));
    response.setHeader('ETag', `"${view.etag}"`);
    response.setHeader('Location', `/api/v1/clients/${view.id}`);
    response.status(201);
    return toResponse(view);
  }

  @Get(':clientId')
  @RequirePermission('client:read')
  async get(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.clients.get(actorOf(session), parse(Uuid, clientId));
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }

  @Patch(':clientId')
  @RequirePermission('client:write')
  async update(
    @CurrentSession() session: ServerSession,
    @Param('clientId') clientId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const view = await this.clients.update(
      actorOf(session),
      parse(Uuid, clientId),
      parse(ClientPatchSchema, body),
      ifMatchOf(ifMatch),
    );
    response.setHeader('ETag', `"${view.etag}"`);
    return toResponse(view);
  }
}
