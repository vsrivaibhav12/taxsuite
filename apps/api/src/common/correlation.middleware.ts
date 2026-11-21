import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { CORRELATION_HEADER, type CorrelatedRequest } from './correlation.js';

const ACCEPTED_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function correlationMiddleware(request: Request, response: Response, next: NextFunction): void {
  const inbound = request.header(CORRELATION_HEADER);
  const correlationId = inbound && ACCEPTED_ID.test(inbound) ? inbound : randomUUID();
  (request as CorrelatedRequest).correlationId = correlationId;
  response.setHeader(CORRELATION_HEADER, correlationId);
  next();
}
