import type { CandidateFact, ExtractionInput, ExtractionResult } from '../index';
import { candidate, optionalText, reject, unknownPointers } from './common';
import type { RawLayoutAdapter, RawLayoutVersion } from './raw-official-source';

export const PREFILL_JSON_LAYOUT_VERSION: RawLayoutVersion = Object.freeze({
  sourceType: 'TAXPAYER_PREFILL',
  format: 'JSON',
  version: 'taxsuite.prefill.raw.v1-candidate',
  status: 'CANDIDATE',
});

const CONTRACT = 'taxsuite.raw.prefill.json.v1-candidate';

const TOP_LEVEL = ['assessmentYear', 'profile'];
const PROFILE_KEYS = [
  'name',
  'residentialStatus',
  'citizenship',
  'identityCategory',
  'assessmentYear',
] as const;

const RESIDENTIAL = ['RESIDENT', 'NON_RESIDENT', 'RESIDENT_NOT_ORDINARILY_RESIDENT'] as const;
const IDENTITY = ['INDIVIDUAL', 'HUF', 'OTHER'] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function buildSourceFact(
  input: ExtractionInput,
  assessmentYear: string | undefined,
  recordCount: number,
  unknown: readonly string[],
): CandidateFact {
  return candidate(
    input,
    `IMPORT.SOURCE.${input.sha256.slice(0, 10)}`,
    {
      contract: CONTRACT,
      formatVersion: 'v1-candidate',
      specStatus: 'CANDIDATE_NOT_OFFICIAL_LAYOUT',
      origin: 'client-authorised e-filing prefill JSON',
      ...(assessmentYear ? { assessmentYear } : {}),
      sha256: input.sha256,
      recordCount,
      unknownFields: unknown.slice(0, 50),
      unknownFieldCount: unknown.length,
    },
    { section: 'source' },
  );
}

/**
 * Candidate raw parser for a taxpayer prefill JSON export.
 *
 * This is intentionally NOT a verified official mapping. It is deliberately
 * narrow: it reads only the identity-level fields that the existing
 * reconciliation already compares against the client/case record. PAN, date of
 * birth, address, bank details and any other personal identifiers are not read
 * or stored. Unknown top-level fields are recorded as pointers only.
 */
export class PrefillJsonRawAdapter implements RawLayoutAdapter {
  readonly version = PREFILL_JSON_LAYOUT_VERSION;

  canParse(input: ExtractionInput): boolean {
    try {
      const parsed = JSON.parse(input.content.toString('utf8'));
      return (
        isObject(parsed) &&
        (typeof parsed['assessmentYear'] === 'string' || isObject(parsed['profile']))
      );
    } catch {
      return false;
    }
  }

  parse(input: ExtractionInput): ExtractionResult {
    const root = JSON.parse(input.content.toString('utf8'));
    if (!isObject(root)) {
      reject(CONTRACT, 'the file is not a JSON object');
    }

    const yearFromTop = optionalText(CONTRACT, root['assessmentYear'], 'assessmentYear', 20);
    const profile = isObject(root['profile']) ? root['profile'] : root;
    const unknown = unknownPointers(root, TOP_LEVEL, '');
    if (profile !== root) {
      unknown.push(...unknownPointers(profile, PROFILE_KEYS, '/profile'));
    }

    const facts: CandidateFact[] = [];
    const add = (factCode: string, value: unknown, locator: Record<string, string | number>) => {
      facts.push(candidate(input, factCode, value, locator));
    };

    const name = optionalText(CONTRACT, profile['name'], 'profile.name', 120);
    if (name) add('PREFILL.NAME', name, { jsonPointer: '/profile/name' });

    const enumerated = (
      key: 'residentialStatus' | 'identityCategory',
      allowed: readonly string[],
      code: string,
    ) => {
      const raw = profile[key];
      if (raw === undefined || raw === null) return;
      if (typeof raw !== 'string' || !allowed.includes(raw)) {
        reject(CONTRACT, `profile.${key} must be one of ${allowed.join(', ')}`);
      }
      add(code, raw, { jsonPointer: `/profile/${key}` });
    };
    enumerated('residentialStatus', RESIDENTIAL, 'PREFILL.RESIDENTIAL_STATUS');
    enumerated('identityCategory', IDENTITY, 'PREFILL.IDENTITY_CATEGORY');

    const citizenship = optionalText(CONTRACT, profile['citizenship'], 'profile.citizenship', 60);
    if (citizenship)
      add('PREFILL.CITIZENSHIP', citizenship, { jsonPointer: '/profile/citizenship' });

    const yearFromProfile = optionalText(
      CONTRACT,
      profile['assessmentYear'],
      'profile.assessmentYear',
      20,
    );
    const assessmentYear = yearFromTop ?? yearFromProfile;
    if (assessmentYear) {
      add('PREFILL.ASSESSMENT_YEAR', assessmentYear, { jsonPointer: '/profile/assessmentYear' });
    }

    return {
      status: 'COMPLETED',
      candidates: [buildSourceFact(input, assessmentYear, facts.length, unknown), ...facts],
      warnings:
        unknown.length > 0
          ? [
              `${unknown.length} field(s) outside the candidate layout were not read; the original file is retained`,
            ]
          : [],
    };
  }
}
