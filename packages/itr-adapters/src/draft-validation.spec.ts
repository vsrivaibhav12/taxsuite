import { describe, expect, it } from 'vitest';
import { classifyDraftIssues } from './draft-validation';
import type { MappingEntry } from './itr1-ay2026-27';

const mapping: MappingEntry[] = [
  { path: '/ITR/ITR1/PersonalInfo/PAN', status: 'NO_SOURCE', source: 'identity' },
];

describe('classifyDraftIssues', () => {
  it('points a missing required property at the property and calls it incomplete mapping', () => {
    const [issue] = classifyDraftIssues(
      [
        {
          code: 'SCHEMA_REQUIRED',
          path: '/ITR/ITR1/PersonalInfo',
          message: "must have required property 'PAN'",
          severity: 'ERROR',
          keyword: 'required',
          missingProperty: 'PAN',
        },
      ],
      mapping,
    );
    expect(issue).toMatchObject({
      path: '/ITR/ITR1/PersonalInfo',
      pointer: '/ITR/ITR1/PersonalInfo/PAN',
      category: 'INCOMPLETE_MAPPING',
      mappingStatus: 'NO_SOURCE',
    });
  });

  it('escapes pointer tokens and handles the document root', () => {
    const [issue] = classifyDraftIssues(
      [
        {
          code: 'SCHEMA_REQUIRED',
          path: '/',
          message: 'm',
          severity: 'ERROR',
          keyword: 'required',
          missingProperty: 'a/b~c',
        },
      ],
      [],
    );
    expect(issue?.pointer).toBe('/a~1b~0c');
  });

  it('treats a wrong value as a schema defect, not an incomplete mapping', () => {
    const [issue] = classifyDraftIssues(
      [
        {
          code: 'SCHEMA_TYPE',
          path: '/ITR/ITR1/PersonalInfo/PAN',
          message: 'must be string',
          severity: 'ERROR',
          keyword: 'type',
        },
      ],
      mapping,
    );
    expect(issue).toMatchObject({
      pointer: '/ITR/ITR1/PersonalInfo/PAN',
      category: 'SCHEMA_DEFECT',
    });
  });
});
