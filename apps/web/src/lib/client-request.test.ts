import { describe, expect, it } from 'vitest';
import { buildClientRequest } from './client-request';
import type { MissingItemReport } from './itr-rollforward';

const report = (alerts: MissingItemReport['alerts']): MissingItemReport => ({
  basis: 'UPLOADED_PRIOR_JSON_ONLY',
  priorAssessmentYear: '2025-26',
  yearNote: null,
  priorItemCount: alerts.length,
  alerts,
});

describe('client request', () => {
  it('lists only unresolved items in plain words and keeps the reason internal', () => {
    const request = buildClientRequest(
      report([
        {
          kind: 'DEDUCTION',
          code: 'SEC_80D',
          label: '80D health insurance',
          priorAmount: '25000',
          action: 'CONFIRM_CLOSED_OR_MISSING_DOCUMENT',
          message: '',
        },
      ]),
      'Asha',
    );
    expect(request.rows).toHaveLength(1);
    expect(request.message).toContain('Dear Asha,');
    expect(request.message).toContain('1. Please send the proof for 80D health insurance');
    // The internal reason and the prior amount stay with the preparer.
    expect(request.message).not.toContain('25000');
    expect(request.message).not.toContain("Last year's return");
    expect(request.rows[0]?.reason).toContain('25000');
  });

  it('is empty when nothing is outstanding', () => {
    expect(buildClientRequest(report([]), 'Asha')).toEqual({ rows: [], message: '' });
    expect(buildClientRequest(null, 'Asha')).toEqual({ rows: [], message: '' });
  });
});
