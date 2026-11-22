import { describe, expect, it } from 'vitest';
import {
  assignmentRoleLabel,
  caseLabel,
  caseStatusClass,
  caseStatusLabel,
  dueDateLabel,
  factValueText,
  frameworkLabel,
  periodLabel,
  problemText,
  purposeLabel,
  reconciliationSummaryText,
  shortId,
  utcTimestamp,
} from './workbench';

const CASE_ID = '3f2a1b9c-0000-4000-8000-000000000001';
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('workbench labels', () => {
  it('prefers a case reference and falls back to a short case id', () => {
    expect(caseLabel('DEV-0001', CASE_ID)).toBe('DEV-0001');
    expect(caseLabel('  ', CASE_ID)).toBe('Case 3f2a1b9c…');
    expect(caseLabel(null, CASE_ID)).toBe('Case 3f2a1b9c…');
    expect(shortId('short')).toBe('short');
  });

  it('names the controlling Act and never guesses an unknown framework', () => {
    expect(frameworkLabel('ACT_1961')).toBe('Income-tax Act, 1961');
    expect(frameworkLabel('ACT_2025')).toBe('Income-tax Act, 2025');
    expect(frameworkLabel('ACT_1999')).toBe('ACT_1999');
    expect(frameworkLabel(null)).toBe('Unknown framework');
  });

  it('labels and groups case statuses', () => {
    expect(caseStatusLabel('DRAFT')).toBe('Draft');
    expect(caseStatusLabel('READY_FOR_REVIEW')).toBe('Ready for review');
    expect(caseStatusLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(caseStatusClass('PROCESSING')).toBe('state-info');
    expect(caseStatusClass('UNDER_REVIEW')).toBe('state-warning');
    expect(caseStatusClass('FILED')).toBe('state-accepted');
    expect(caseStatusClass('CANCELLED')).toBe('state-blocker');
    expect(caseStatusClass('SOMETHING_NEW')).toBe('');
    expect(purposeLabel('REVISED')).toBe('Revised');
    expect(purposeLabel('OTHER')).toBe('Other');
  });

  it('describes both assignment slots for the signed-in user', () => {
    expect(assignmentRoleLabel(USER, { assignedPreparerId: USER, assignedReviewerId: USER })).toBe(
      'Preparer and reviewer',
    );
    expect(assignmentRoleLabel(USER, { assignedPreparerId: USER, assignedReviewerId: OTHER })).toBe(
      'Preparer',
    );
    expect(assignmentRoleLabel(USER, { assignedPreparerId: OTHER, assignedReviewerId: USER })).toBe(
      'Reviewer',
    );
    expect(assignmentRoleLabel(USER, { assignedPreparerId: null, assignedReviewerId: null })).toBe(
      'Not assigned',
    );
    expect(assignmentRoleLabel(null, { assignedPreparerId: USER, assignedReviewerId: null })).toBe(
      'Unknown',
    );
  });

  it('pairs the period code with its AY or TY label', () => {
    expect(
      periodLabel({
        periodCode: 'FY2025-26',
        assessmentYearLabel: 'AY 2026-27',
        taxYearLabel: null,
        framework: 'ACT_1961',
      }),
    ).toBe('FY2025-26 · AY 2026-27');
    expect(
      periodLabel({
        periodCode: 'TY2026-27',
        assessmentYearLabel: null,
        taxYearLabel: 'TY 2026-27',
        framework: 'ACT_2025',
      }),
    ).toBe('TY2026-27 · TY 2026-27');
    expect(
      periodLabel({
        periodCode: 'FY2024-25',
        assessmentYearLabel: null,
        taxYearLabel: null,
        framework: 'ACT_1961',
      }),
    ).toBe('FY2024-25 · Income-tax Act, 1961');
  });

  it('summarises reconciliation outcomes without inventing counts', () => {
    expect(reconciliationSummaryText({ itemCount: 1, matched: 1, mismatches: 0 })).toBe(
      '1 item · 1 matched · 0 mismatched',
    );
    expect(reconciliationSummaryText({ itemCount: 4, matched: 2, mismatches: 2 })).toBe(
      '4 items · 2 matched · 2 mismatched',
    );
    expect(reconciliationSummaryText({})).toBe('Summary recorded');
    expect(reconciliationSummaryText(null)).toBe('No summary recorded');
  });

  it('formats due dates, timestamps and fact values deterministically', () => {
    expect(dueDateLabel('2026-07-31')).toBe('2026-07-31');
    expect(dueDateLabel(null)).toBe('No due date');
    expect(utcTimestamp('2026-11-21T10:00:00.000Z')).toBe('2026-11-21 10:00 UTC');
    expect(utcTimestamp(null)).toBe('—');
    expect(factValueText(null)).toBe('—');
    expect(factValueText('1500000.00')).toBe('1500000.00');
    expect(factValueText(3)).toBe('3');
    expect(factValueText({ code: 'X' })).toBe('{"code":"X"}');
  });

  it('reads problem details from a response and falls back to the status', async () => {
    const detailed = new Response(JSON.stringify({ detail: 'Case was not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
    await expect(problemText(detailed)).resolves.toBe('Case was not found');
    const coded = new Response(JSON.stringify({ code: 'CONFLICT' }), {
      status: 409,
      headers: { 'content-type': 'application/json' },
    });
    await expect(problemText(coded)).resolves.toBe('CONFLICT');
    const plain = new Response('not json', { status: 500 });
    await expect(problemText(plain)).resolves.toBe('Request failed with 500');
  });
});
