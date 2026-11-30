import type { components } from '@taxsuite/api-client';

export type IntimationIngestRequest = components['schemas']['IntimationIngestRequest'];
export type IntimationIngestResult = components['schemas']['IntimationIngestResult'];
export type IntimationDiffLine = components['schemas']['IntimationDiffLine'];

export const MAX_INTIMATION_FILE_BYTES = 5 * 1024 * 1024;

/** Chooses how the file is sent, from its name; null for a type the reader does not handle. */
export function intimationFormatFor(filename: string): IntimationIngestRequest['format'] | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.eml')) return 'EML_BASE64';
  if (lower.endsWith('.pdf')) return 'PDF_BASE64';
  if (lower.endsWith('.txt')) return 'TEXT';
  return null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function diffStatusLabel(status: IntimationDiffLine['status']): string {
  if (status === 'MATCH') return 'Matches';
  if (status === 'MISMATCH') return 'Differs';
  return 'Not comparable';
}

export function confidenceLabel(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}
