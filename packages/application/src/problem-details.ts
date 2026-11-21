export const PROBLEM_TYPE_BASE = 'https://taxsuite.internal/problems';

export const ErrorCodes = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  PRECONDITION_FAILED: 'PRECONDITION_FAILED',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export interface FieldError {
  /** RFC 6901 JSON pointer, or a body/query locator such as `/pan`. */
  path: string;
  code: string;
  message: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code: ErrorCode;
  /** Mirrors the x-correlation-id response header. */
  traceId: string;
  fieldErrors?: FieldError[];
}

export type ProblemInput = Omit<ProblemDetails, 'type' | 'title' | 'code'> & { code?: ErrorCode };

const STATUS_TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  412: 'Precondition Failed',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return ErrorCodes.BAD_REQUEST;
    case 401:
      return ErrorCodes.UNAUTHENTICATED;
    case 403:
      return ErrorCodes.FORBIDDEN;
    case 404:
      return ErrorCodes.NOT_FOUND;
    case 409:
      return ErrorCodes.CONFLICT;
    case 412:
      return ErrorCodes.PRECONDITION_FAILED;
    case 415:
      return ErrorCodes.UNSUPPORTED_MEDIA_TYPE;
    case 422:
      return ErrorCodes.VALIDATION_FAILED;
    case 429:
      return ErrorCodes.RATE_LIMITED;
    case 503:
      return ErrorCodes.SERVICE_UNAVAILABLE;
    default:
      return status >= 500 ? ErrorCodes.INTERNAL_ERROR : ErrorCodes.BAD_REQUEST;
  }
}

const INTERNAL_DETAIL =
  'An unexpected error occurred. Quote the correlation ID when contacting support.';

export function problemDetails(input: ProblemInput): ProblemDetails {
  const code = input.code ?? codeForStatus(input.status);
  const isServerError = input.status >= 500;
  const problem: ProblemDetails = {
    type: `${PROBLEM_TYPE_BASE}/${code.toLowerCase()}`,
    title: STATUS_TITLES[input.status] ?? (isServerError ? 'Server Error' : 'Request Error'),
    status: input.status,
    detail: isServerError ? INTERNAL_DETAIL : input.detail,
    instance: input.instance,
    code,
    traceId: input.traceId,
  };
  if (!isServerError && input.fieldErrors && input.fieldErrors.length > 0) {
    problem.fieldErrors = input.fieldErrors;
  }
  return problem;
}
