import type { Request } from 'express';

export const CORRELATION_HEADER = 'x-correlation-id';

export interface CorrelatedRequest extends Request {
  correlationId: string;
}

export function correlationIdOf(request: Request): string {
  return (request as Partial<CorrelatedRequest>).correlationId ?? 'unavailable';
}
