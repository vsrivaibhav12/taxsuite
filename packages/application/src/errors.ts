import type { UUID } from '@taxsuite/domain';

/** The authenticated server-side identity that owns the operation. */
export interface ActorContext {
  firmId: UUID;
  userId: UUID;
  correlationId?: string;
}

export type ServiceErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PRECONDITION_FAILED'
  | 'SERVICE_UNAVAILABLE';

export interface ServiceFieldError {
  path: string;
  code: string;
  message: string;
}

/**
 * Application-level failure with a stable code. The HTTP layer maps the code
 * to a status; services never import framework types.
 */
export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    readonly fieldErrors: readonly ServiceFieldError[] = [],
  ) {
    super(message);
    this.name = 'ServiceError';
  }
}
