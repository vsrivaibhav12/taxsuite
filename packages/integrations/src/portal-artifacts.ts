import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import AdmZip from 'adm-zip';
import type { PortalArtifactKind, PortalDownload } from '@taxsuite/application';

export type { PortalDownload } from '@taxsuite/application';

export interface PortalArtifactIdentity {
  pan: string | null;
  dateOfBirth: string | null;
  assessmentYear: string;
  financialYear: string;
}

export class PortalArtifactError extends Error {
  constructor(
    readonly code: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'PortalArtifactError';
  }
}

const MAX_ARTIFACT_BYTES = 25 * 1024 * 1024;
const PAN_SHAPE = /^[A-Z]{5}\d{4}[A-Z]$/i;

function documentDateOfBirth(value: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return iso ? `${iso[3]}${iso[2]}${iso[1]}` : value.replaceAll('-', '');
}

function isZip(bytes: Buffer): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function isPdf(bytes: Buffer): boolean {
  return bytes.length >= 5 && bytes.subarray(0, 5).toString('latin1') === '%PDF-';
}

function isText(bytes: Buffer): boolean {
  return bytes.length > 0 && !bytes.includes(0);
}

export function safePortalFilename(
  kind: PortalArtifactKind,
  suggested: string | undefined,
  year: string,
): string {
  const extensions: Record<PortalArtifactKind, string> = {
    PREFILL_JSON: 'json',
    AIS_JSON: 'json',
    AIS_PDF: 'pdf',
    TIS_PDF: 'pdf',
    FORM_26AS_TXT: 'txt',
    FORM_26AS_PDF: 'pdf',
  };
  const fallback = `${kind.toLowerCase().replaceAll('_', '-')}-${year}.${extensions[kind]}`;
  const cleaned = (suggested ?? fallback)
    .replace(/[A-Z]{5}\d{4}[A-Z]/gi, '[taxpayer]')
    .replace(/["\\/\r\n\0]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 240);
  return cleaned || fallback;
}

export function validatePortalDownload(download: PortalDownload): void {
  const { kind, bytes } = download;
  if (bytes.length === 0)
    throw new PortalArtifactError('EMPTY_DOWNLOAD', 'The portal returned an empty file');
  if (bytes.length > MAX_ARTIFACT_BYTES) {
    throw new PortalArtifactError(
      'ARTIFACT_TOO_LARGE',
      'The downloaded file exceeds the 25 MiB intake limit',
    );
  }
  if (kind === 'AIS_PDF' || kind === 'TIS_PDF' || kind === 'FORM_26AS_PDF') {
    if (!isPdf(bytes))
      throw new PortalArtifactError('ARTIFACT_FORMAT_MISMATCH', 'The download is not a PDF');
    return;
  }
  if (kind === 'PREFILL_JSON') {
    try {
      JSON.parse(bytes.toString('utf8'));
    } catch {
      throw new PortalArtifactError(
        'ARTIFACT_FORMAT_MISMATCH',
        'The prefill download is not valid JSON',
      );
    }
    return;
  }
  if (kind === 'AIS_JSON') {
    if (bytes.length <= 64 || !/^[0-9a-f]{64}/i.test(bytes.subarray(0, 64).toString('ascii'))) {
      throw new PortalArtifactError(
        'ARTIFACT_FORMAT_MISMATCH',
        'The AIS download is not a recognised encrypted JSON export',
      );
    }
    return;
  }
  if (kind === 'FORM_26AS_TXT') {
    if (isZip(bytes)) return;
    const text = bytes.toString('utf8');
    if (!isText(bytes) || !text.includes('^') || !/PART[-\s]*[IVX]+/i.test(text)) {
      throw new PortalArtifactError(
        'ARTIFACT_FORMAT_MISMATCH',
        'The 26AS download is not a recognised text statement',
      );
    }
  }
}

export function decryptAisJson(bytes: Buffer, identity: PortalArtifactIdentity): Buffer {
  if (!identity.pan || !identity.dateOfBirth) {
    throw new PortalArtifactError(
      'DECRYPTION_IDENTITY_REQUIRED',
      'PAN and date of birth are required to decrypt the AIS export',
    );
  }
  const iv = Buffer.from(bytes.subarray(0, 32).toString('ascii'), 'hex');
  const salt = Buffer.from(bytes.subarray(32, 64).toString('ascii'), 'hex');
  const ciphertext = Buffer.from(bytes.subarray(64).toString('utf8'), 'base64');
  const dob = documentDateOfBirth(identity.dateOfBirth);
  const key = pbkdf2Sync(`${identity.pan.toLowerCase()}GQ39%*g${dob}`, salt, 1000, 32, 'sha256');
  let plaintext: Buffer;
  try {
    const decipher = createDecipheriv('aes-256-cbc', key, iv);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new PortalArtifactError(
      'DECRYPTION_FAILED',
      'The AIS export could not be decrypted with the case identity',
    );
  } finally {
    key.fill(0);
  }
  try {
    JSON.parse(plaintext.toString('utf8'));
  } catch {
    throw new PortalArtifactError(
      'DECRYPTION_FAILED',
      'The decrypted AIS export is not valid JSON',
    );
  }
  return plaintext;
}

export function extractForm26asText(bytes: Buffer, identity: PortalArtifactIdentity): Buffer {
  if (!isZip(bytes)) return bytes;
  if (!identity.dateOfBirth) {
    throw new PortalArtifactError(
      'DECRYPTION_IDENTITY_REQUIRED',
      'Date of birth is required to open the 26AS ZIP export',
    );
  }
  try {
    const zip = new AdmZip(bytes);
    const entries = zip.getEntries();
    if (entries.length !== 1) {
      throw new PortalArtifactError(
        'ZIP_SHAPE_REJECTED',
        'The 26AS ZIP must contain exactly one statement',
      );
    }
    const entry = entries[0];
    if (!entry || entry.isDirectory || !entry.entryName.toLowerCase().endsWith('.txt')) {
      throw new PortalArtifactError(
        'ZIP_SHAPE_REJECTED',
        'The 26AS ZIP does not contain one text statement',
      );
    }
    if (
      entry.entryName.includes('..') ||
      entry.entryName.includes('/') ||
      entry.entryName.includes('\\')
    ) {
      throw new PortalArtifactError('ZIP_SHAPE_REJECTED', 'The ZIP entry name is not safe');
    }
    if (entry.header.size > MAX_ARTIFACT_BYTES) {
      throw new PortalArtifactError(
        'ARTIFACT_TOO_LARGE',
        'The extracted statement exceeds the intake limit',
      );
    }
    const output = zip.readFile(entry, documentDateOfBirth(identity.dateOfBirth));
    if (!output || output.length === 0 || output.length > MAX_ARTIFACT_BYTES) {
      throw new PortalArtifactError(
        'ARTIFACT_FORMAT_MISMATCH',
        'The extracted 26AS statement is empty or too large',
      );
    }
    return output;
  } catch (error) {
    if (error instanceof PortalArtifactError) throw error;
    throw new PortalArtifactError(
      'DECRYPTION_FAILED',
      'The 26AS ZIP could not be opened with the case identity',
    );
  }
}

function objectValue(root: unknown, keys: readonly string[]): string | null {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const seen = new Set<unknown>();
  const visit = (value: unknown): string | null => {
    if (!value || typeof value !== 'object' || seen.has(value)) return null;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = visit(item);
        if (found) return found;
      }
      return null;
    }
    for (const [key, item] of Object.entries(value)) {
      if (wanted.has(key.toLowerCase()) && (typeof item === 'string' || typeof item === 'number')) {
        return String(item);
      }
      const found = visit(item);
      if (found) return found;
    }
    return null;
  };
  return visit(root);
}

function assertPan(actual: string | null, expected: string | null): void {
  if (!expected)
    throw new PortalArtifactError(
      'IDENTITY_UNVERIFIABLE',
      'The case has no PAN for identity verification',
    );
  if (!actual || !PAN_SHAPE.test(actual) || actual.toUpperCase() !== expected.toUpperCase()) {
    throw new PortalArtifactError(
      'WRONG_CLIENT',
      'The downloaded statement belongs to a different taxpayer',
    );
  }
}

export function verifyPrefillIdentity(bytes: Buffer, identity: PortalArtifactIdentity): void {
  const root = JSON.parse(bytes.toString('utf8')) as unknown;
  assertPan(objectValue(root, ['pan', 'loggedInPan', 'taxpayerPan']), identity.pan);
  const year = objectValue(root, ['assessmentYear', 'assessmentYr', 'ay']);
  if (year && !year.includes(identity.assessmentYear)) {
    throw new PortalArtifactError(
      'WRONG_PERIOD',
      'The prefill JSON belongs to a different assessment year',
    );
  }
}

export function verifyAisIdentity(bytes: Buffer, identity: PortalArtifactIdentity): void {
  const root = JSON.parse(bytes.toString('utf8')) as {
    metadata?: { loggedInPan?: unknown };
    header?: { columnLabel?: unknown[]; columnData?: unknown[] };
  };
  const pan = typeof root.metadata?.loggedInPan === 'string' ? root.metadata.loggedInPan : null;
  assertPan(pan, identity.pan);
  const labels = root.header?.columnLabel ?? [];
  const values = root.header?.columnData ?? [];
  const index = labels.findIndex((label) => String(label).toLowerCase().includes('financial'));
  const year = index >= 0 ? String(values[index] ?? '') : '';
  if (!year.includes(identity.financialYear)) {
    throw new PortalArtifactError(
      'WRONG_PERIOD',
      'The AIS JSON belongs to a different financial year',
    );
  }
}

export function verifyForm26asIdentity(bytes: Buffer, identity: PortalArtifactIdentity): void {
  const text = bytes.toString('utf8');
  const pan = text.match(/[A-Z]{5}\d{4}[A-Z]/i)?.[0] ?? null;
  assertPan(pan, identity.pan);
  if (!text.includes(identity.assessmentYear)) {
    throw new PortalArtifactError(
      'WRONG_PERIOD',
      'The 26AS statement belongs to a different assessment year',
    );
  }
}

export function jobProducedProposals(job: { status: string; result?: unknown } | null): boolean {
  if (!job || job.status !== 'SUCCEEDED') return false;
  if (!job.result || typeof job.result !== 'object') return false;
  return (job.result as { status?: unknown }).status !== 'FAILED';
}
