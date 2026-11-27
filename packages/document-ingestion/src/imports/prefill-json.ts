import type { DocumentExtractor, ExtractionInput, ExtractionResult } from '../index';
import {
  SPEC_STATUS,
  candidate,
  declaredIdentityOf,
  failed,
  object,
  optionalText,
  parseJsonObject,
  reject,
  sourceFact,
  sourceMetadata,
  text,
  unknownPointers,
} from './common';

export const PREFILL_JSON_CODE = 'prefill.json';
export const PREFILL_JSON_VERSION = '1.0.0';
export const PREFILL_CONTRACT = 'taxsuite.prefill.v1';

const TOP_LEVEL = ['contract', 'source', 'profile'];
const PROFILE_KEYS = [
  'name',
  'residentialStatus',
  'citizenship',
  'identityCategory',
  'assessmentYear',
];
const RESIDENTIAL = ['RESIDENT', 'NON_RESIDENT', 'RESIDENT_NOT_ORDINARILY_RESIDENT'] as const;
const IDENTITY = ['INDIVIDUAL', 'HUF', 'OTHER'] as const;

/**
 * Taxpayer prefill adapter for the TaxSuite prefill contract v1 (JSON). The
 * department states that prefill data is downloaded as JSON from the e-filing
 * portal (since AY 2021-22) but this project found no published layout for it,
 * so a raw portal prefill file is not read. Only the identity-level profile is
 * proposed here, to be compared with client and case records; PAN, date of
 * birth, addresses and bank details are not part of the contract and any
 * PAN-shaped value is rejected.
 */
export class PrefillJsonExtractor implements DocumentExtractor {
  readonly descriptor = Object.freeze({
    extractorCode: PREFILL_JSON_CODE,
    parserVersion: PREFILL_JSON_VERSION,
    documentFamily: 'TAXPAYER_PREFILL',
    formats: ['JSON'] as const,
    limitations: Object.freeze([
      `Parses the ${PREFILL_CONTRACT} contract only (${SPEC_STATUS}); a raw portal prefill file is rejected until a CA-reviewed mapping from a client-authorised sample exists`,
      'Only name, residential status, citizenship, identity category and assessment year are proposed',
      'No PAN, date of birth, address or bank detail is read or stored',
      'Every value is a proposal until a reviewer confirms it',
    ]),
  });

  async extract(input: ExtractionInput): Promise<ExtractionResult> {
    try {
      return this.parse(input);
    } catch (error) {
      return failed(error);
    }
  }

  private parse(input: ExtractionInput): ExtractionResult {
    if (input.format !== 'JSON') reject(PREFILL_CONTRACT, 'only JSON is supported');
    const root = parseJsonObject(PREFILL_CONTRACT, input.content);
    if (root['contract'] !== PREFILL_CONTRACT) {
      reject(
        PREFILL_CONTRACT,
        `unsupported contract "${String(root['contract'])}"; supported: ${PREFILL_CONTRACT}`,
      );
    }
    const meta = sourceMetadata(PREFILL_CONTRACT, root['source']);
    const profile = object(PREFILL_CONTRACT, root['profile'], 'profile');
    const unknown = [
      ...unknownPointers(root, TOP_LEVEL, ''),
      ...unknownPointers(profile, PROFILE_KEYS, '/profile'),
    ];

    const facts = [
      candidate(
        input,
        'PREFILL.NAME',
        text(PREFILL_CONTRACT, profile['name'], 'profile.name', 120),
        {
          jsonPointer: '/profile/name',
        },
      ),
    ];
    const enumerated = (
      key: 'residentialStatus' | 'identityCategory',
      allowed: readonly string[],
      code: string,
    ) => {
      const raw = profile[key];
      if (raw === undefined || raw === null) return;
      if (typeof raw !== 'string' || !allowed.includes(raw)) {
        reject(PREFILL_CONTRACT, `profile.${key} must be one of ${allowed.join(', ')}`);
      }
      facts.push(candidate(input, code, raw, { jsonPointer: `/profile/${key}` }));
    };
    enumerated('residentialStatus', RESIDENTIAL, 'PREFILL.RESIDENTIAL_STATUS');
    enumerated('identityCategory', IDENTITY, 'PREFILL.IDENTITY_CATEGORY');
    const citizenship = optionalText(
      PREFILL_CONTRACT,
      profile['citizenship'],
      'profile.citizenship',
      60,
    );
    if (citizenship) {
      facts.push(
        candidate(input, 'PREFILL.CITIZENSHIP', citizenship, {
          jsonPointer: '/profile/citizenship',
        }),
      );
    }
    const year = optionalText(
      PREFILL_CONTRACT,
      profile['assessmentYear'],
      'profile.assessmentYear',
      20,
    );
    if (year) {
      facts.push(
        candidate(input, 'PREFILL.ASSESSMENT_YEAR', year, {
          jsonPointer: '/profile/assessmentYear',
        }),
      );
    }

    return {
      status: 'COMPLETED',
      candidates: [sourceFact(input, PREFILL_CONTRACT, meta, facts.length, unknown), ...facts],
      warnings:
        unknown.length > 0
          ? [
              `${unknown.length} field(s) outside the contract were not read; the original file is retained`,
            ]
          : [],
      declaredIdentity: declaredIdentityOf(meta, [year]),
    };
  }
}
