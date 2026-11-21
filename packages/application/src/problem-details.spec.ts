import { describe, expect, it } from 'vitest';
import { ErrorCodes, problemDetails } from './problem-details';

describe('problemDetails', () => {
  it('preserves client-safe detail and maps known statuses', () => {
    const problem = problemDetails({
      status: 422,
      detail: 'PAN must be a 10-character identifier.',
      instance: '/api/v1/clients',
      traceId: 'trace-422',
      fieldErrors: [
        { path: '/pan', code: ErrorCodes.VALIDATION_FAILED, message: 'Invalid PAN format' },
      ],
    });

    expect(problem).toMatchObject({
      status: 422,
      code: ErrorCodes.VALIDATION_FAILED,
      title: 'Unprocessable Content',
      detail: 'PAN must be a 10-character identifier.',
      traceId: 'trace-422',
      fieldErrors: [
        { path: '/pan', code: ErrorCodes.VALIDATION_FAILED, message: 'Invalid PAN format' },
      ],
    });
    expect(problem.type).toBe('https://taxsuite.internal/problems/validation_failed');
  });

  it('redacts server error detail and field errors', () => {
    const problem = problemDetails({
      status: 500,
      detail: 'connect ECONNREFUSED 127.0.0.1:5432',
      instance: '/api/v1/clients',
      traceId: 'trace-500',
      fieldErrors: [
        { path: '/', code: ErrorCodes.INTERNAL_ERROR, message: 'internal stack trace' },
      ],
    });

    expect(problem.code).toBe(ErrorCodes.INTERNAL_ERROR);
    expect(problem.detail).not.toContain('ECONNREFUSED');
    expect(problem.fieldErrors).toBeUndefined();
  });

  it('carries the correlation id for support', () => {
    const problem = problemDetails({
      status: 404,
      detail: 'Client not found.',
      instance: '/api/v1/clients/6f1d',
      traceId: '3d0f0f0e-7a1c-4a57-9d67-1f0f6f1f2b3c',
    });

    expect(problem.traceId).toBe('3d0f0f0e-7a1c-4a57-9d67-1f0f6f1f2b3c');
    expect(problem.code).toBe(ErrorCodes.NOT_FOUND);
  });
});
