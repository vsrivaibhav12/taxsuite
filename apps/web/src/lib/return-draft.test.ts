import { describe, expect, it } from 'vitest';
import {
  groupIssuesBySection,
  isFilled,
  openGateLabels,
  sectionOf,
  summariseSections,
  type ReturnDraft,
} from './return-draft';

const draft = {
  mapping: [
    { path: '/ITR/ITR1/Form_ITR1/FormName', status: 'MAPPED_DIRECT', source: 'c' },
    {
      path: '/ITR/ITR1/ITR1_TaxComputation/EducationCess',
      status: 'ROUNDING_POLICY_REQUIRED',
      source: 'cess',
    },
    { path: '/ITR/ITR1/ITR1_TaxComputation/Rebate87A', status: 'MAPPED_DIRECT', source: 'rebate' },
    { path: '/ITR/ITR1/PersonalInfo', status: 'NO_SOURCE', source: 'profile' },
  ],
  validation: {
    passed: false,
    issueCount: 2,
    issues: [
      { code: 'SCHEMA_REQUIRED', path: '/ITR/ITR1', message: 'missing PersonalInfo' },
      { code: 'SCHEMA_REQUIRED', path: '/ITR/ITR1/PersonalInfo', message: 'missing PAN' },
    ],
  },
  gates: [
    { id: 'GATE_A', label: 'Gate A', status: 'OPEN', detail: '' },
    { id: 'RUN', label: 'Run', status: 'PASSED', detail: '' },
  ],
} as unknown as ReturnDraft;

describe('return draft helpers', () => {
  it('names the ITR-1 section of a pointer', () => {
    expect(sectionOf('/ITR/ITR1/ITR1_IncomeDeductions/TotalIncome')).toBe('ITR1_IncomeDeductions');
    expect(sectionOf('/ITR/ITR3/ScheduleOS/TotOthSrcNoRaceHorse')).toBe('ScheduleOS');
    expect(sectionOf('/ITR/ITR1')).toBe('Document');
    expect(sectionOf('/')).toBe('Document');
  });

  it('counts only mapped statuses as filled', () => {
    expect(isFilled(draft.mapping[0]!)).toBe(true);
    expect(isFilled(draft.mapping[1]!)).toBe(false);
    expect(isFilled(draft.mapping[3]!)).toBe(false);
  });

  it('summarises filled, empty and schema issues per section', () => {
    const rows = Object.fromEntries(summariseSections(draft).map((row) => [row.section, row]));
    expect(rows.ITR1_TaxComputation).toMatchObject({ filled: 1, empty: 1, schemaIssues: 0 });
    expect(rows.PersonalInfo).toMatchObject({ filled: 0, empty: 1, schemaIssues: 1 });
    expect(rows.Document).toMatchObject({ schemaIssues: 1 });
  });

  it('groups schema issues by section in a stable order', () => {
    const groups = groupIssuesBySection(draft.validation.issues);
    expect(groups.map(([section]) => section)).toEqual(['Document', 'PersonalInfo']);
  });

  it('lists only the open gates', () => {
    expect(openGateLabels(draft)).toEqual(['Gate A']);
  });
});
