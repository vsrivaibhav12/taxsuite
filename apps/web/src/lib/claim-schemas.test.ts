import { describe, expect, it } from 'vitest';
import {
  CREDIT_TYPE_LABELS,
  CREDIT_TYPE_VALUES,
  EVIDENCE_STATUS_LABELS,
  EVIDENCE_STATUS_VALUES,
} from './claim-schemas';

describe('claim labels', () => {
  it('labels every evidence status and nothing else', () => {
    expect(Object.keys(EVIDENCE_STATUS_LABELS).sort()).toEqual([...EVIDENCE_STATUS_VALUES].sort());
  });

  it('labels every credit type and nothing else', () => {
    expect(Object.keys(CREDIT_TYPE_LABELS).sort()).toEqual([...CREDIT_TYPE_VALUES].sort());
  });
});
