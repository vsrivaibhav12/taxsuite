import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ErrorCodes, ServiceError, problemDetails, type FieldError } from '@taxsuite/application';
import { FieldProtectionError } from '@taxsuite/security';
import type { Request, Response } from 'express';
import { correlationIdOf } from './correlation.js';

interface ExceptionBody {
  message?: unknown;
}

const SERVICE_STATUS: Readonly<Record<ServiceError['code'], number>> = {
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PRECONDITION_FAILED: 412,
  SERVICE_UNAVAILABLE: 503,
};

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();
    const correlationId = correlationIdOf(request);

    // Missing, wrong or unreadable protection keys are an operational outage the
    // owner must fix. Report 503 with no key detail; the cause goes to the log.
    if (exception instanceof FieldProtectionError) {
      this.logger.error(
        `Sensitive-field protection failed (${exception.code}): ${exception.message}`,
      );
    }
    const status =
      exception instanceof FieldProtectionError
        ? HttpStatus.SERVICE_UNAVAILABLE
        : exception instanceof ServiceError
          ? SERVICE_STATUS[exception.code]
          : exception instanceof HttpException
            ? exception.getStatus()
            : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = exception instanceof HttpException ? exception.getResponse() : undefined;

    let detail = status >= 500 ? 'Internal error.' : 'Request failed.';
    let fieldErrors: FieldError[] | undefined;

    if (exception instanceof ServiceError) {
      detail = exception.message;
      fieldErrors = exception.fieldErrors.map((fieldError) => ({ ...fieldError }));
    } else if (typeof body === 'string') {
      detail = body;
    } else if (body && typeof body === 'object') {
      const { message } = body as ExceptionBody;
      if (typeof message === 'string') {
        detail = message;
      } else if (Array.isArray(message)) {
        const messages = message.filter((item): item is string => typeof item === 'string');
        if (messages.length > 0) {
          detail = 'Request validation failed.';
          fieldErrors = messages.map((message) => ({
            path: '/',
            code: ErrorCodes.VALIDATION_FAILED,
            message,
          }));
        }
      }
    }

    if (status >= 500) {
      this.logger.error(
        `Unhandled request error [${correlationId}]: ${
          exception instanceof Error ? exception.stack : String(exception)
        }`,
      );
    }

    response
      .status(status)
      .type('application/problem+json')
      .json(
        problemDetails({
          status,
          detail,
          instance: request.originalUrl ?? request.url,
          traceId: correlationId,
          fieldErrors,
        }),
      );
  }
}
