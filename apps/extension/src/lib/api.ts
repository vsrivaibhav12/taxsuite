import type { components } from '@taxsuite/api-client';
import { sha256Hex } from './encoding.js';
import type { PortalKind } from './classify.js';

export type TaxCase = components['schemas']['TaxCase'];
export type ReturnReviewPackage = components['schemas']['ReturnReviewPackage'];
export type ReturnPackage = components['schemas']['ReturnPackage'];
export type PortalFetchRun = components['schemas']['PortalFetchRun'];
export type FilingRecord = components['schemas']['FilingRecord'];

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface TaxSuiteClientOptions {
  /** Origin of the TaxSuite web app, for example `https://tax.example.org`. */
  baseUrl: string;
  fetch: FetchLike;
  /** The CSRF cookie value for the signed-in session, read with `chrome.cookies`. */
  csrfToken: () => Promise<string | null>;
}

export type ApiFailureKind = 'SIGN_IN_REQUIRED' | 'FORBIDDEN' | 'REJECTED' | 'FAILED';

/** A failed TaxSuite call, with a kind the panel can explain to the preparer in plain words. */
export class TaxSuiteError extends Error {
  constructor(
    readonly kind: ApiFailureKind,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'TaxSuiteError';
  }
}

export interface DownloadedPackage {
  bytes: Uint8Array;
  filename: string;
  sha256: string;
}

async function problemMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      title?: string;
      detail?: string;
      message?: string;
      errors?: Array<{ message?: string }>;
    };
    return (
      body.errors?.[0]?.message ??
      body.detail ??
      body.message ??
      body.title ??
      `Request failed (${response.status})`
    );
  } catch {
    return `Request failed (${response.status})`;
  }
}

export class TaxSuiteClient {
  private readonly base: string;

  constructor(private readonly options: TaxSuiteClientOptions) {
    this.base = options.baseUrl.replace(/\/+$/, '');
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    const method = (init.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      const csrf = await this.options.csrfToken();
      if (csrf) headers.set('x-csrf-token', csrf);
    }
    const response = await this.options.fetch(`${this.base}/api/v1${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include',
    });
    if (response.ok) return response;
    const message = await problemMessage(response);
    if (response.status === 401) {
      throw new TaxSuiteError('SIGN_IN_REQUIRED', 401, 'Sign in to TaxSuite, then try again.');
    }
    if (response.status === 403) {
      throw new TaxSuiteError('FORBIDDEN', 403, message);
    }
    throw new TaxSuiteError(
      response.status < 500 ? 'REJECTED' : 'FAILED',
      response.status,
      message,
    );
  }

  async listCases(): Promise<TaxCase[]> {
    const response = await this.request('/tax-cases?assignedTo=me&assignedRole=either&limit=100');
    return ((await response.json()) as { items: TaxCase[] }).items;
  }

  /** Filing packages for a case, newest first, each read with its approval status. */
  async listFilingPackages(caseId: string): Promise<ReturnPackage[]> {
    const listed = await this.request(`/tax-cases/${caseId}/return-packages`);
    const reviews = ((await listed.json()) as { items: ReturnReviewPackage[] }).items;
    const packages: ReturnPackage[] = [];
    for (const review of reviews.filter((item) => item.kind === 'FILING_PACKAGE')) {
      const detail = await this.request(`/return-packages/${review.id}`);
      packages.push((await detail.json()) as ReturnPackage);
    }
    return packages.sort((a, b) => b.packageVersion - a.packageVersion);
  }

  /**
   * Sends a file the preparer downloaded from the portal. The same bytes always carry the same
   * idempotency key, so sending a file twice does not record it twice.
   */
  async sendCapture(
    caseId: string,
    kind: PortalKind,
    filename: string,
    bytes: Uint8Array,
  ): Promise<PortalFetchRun> {
    const digest = await sha256Hex(bytes);
    const response = await this.request(`/tax-cases/${caseId}/portal-captures`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-portal-kind': kind,
        'x-portal-filename': encodeURIComponent(filename),
        'idempotency-key': `ext-${caseId.slice(0, 8)}-${kind.toLowerCase()}-${digest.slice(0, 32)}`,
      },
      body: bytes as BodyInit,
    });
    return (await response.json()) as PortalFetchRun;
  }

  /**
   * Downloads an approved package and proves the bytes are the approved ones: their SHA-256 must
   * equal both the package's recorded payload hash and the hash the server sent with the file.
   * Anything else is refused, so a changed file is never attached to the portal (R13).
   */
  async downloadApprovedPackage(pkg: ReturnPackage): Promise<DownloadedPackage> {
    if (pkg.approvalStatus !== 'APPROVED' || !pkg.exportable) {
      throw new TaxSuiteError(
        'REJECTED',
        409,
        'Only an approved, exportable package can be attached.',
      );
    }
    const response = await this.request(`/return-packages/${pkg.id}/download`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    const announced = response.headers.get('x-payload-sha256');
    if (sha256 !== pkg.payloadSha256 || (announced !== null && announced !== sha256)) {
      throw new TaxSuiteError(
        'REJECTED',
        409,
        'The downloaded file does not match the approved payload hash, so it was not attached.',
      );
    }
    return {
      bytes,
      sha256,
      filename: `return-package-${pkg.formCode}-v${pkg.packageVersion}.json`,
    };
  }

  /** Records a manual filing. Called only after the preparer confirmed the acknowledgement. */
  async recordManualFiling(
    packageId: string,
    acknowledgement: { acknowledgementNumber: string; filedOn: string | null },
  ): Promise<FilingRecord> {
    const response = await this.request(`/return-packages/${packageId}/filing-records`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        filingMode: 'MANUAL_PORTAL',
        filingStatus: 'SUBMITTED',
        acknowledgementNumber: acknowledgement.acknowledgementNumber,
        ...(acknowledgement.filedOn
          ? { submittedAt: `${acknowledgement.filedOn}T00:00:00+05:30` }
          : {}),
        note: 'Recorded by the TaxSuite browser extension after the preparer confirmed the acknowledgement shown on the portal.',
      }),
    });
    return (await response.json()) as FilingRecord;
  }
}
