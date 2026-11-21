import { describe, expect, it } from 'vitest';
import { CalculationTraceBuilder, TraceError } from './trace';

describe('calculation trace', () => {
  it('numbers lines in order and keeps amounts as decimal strings', () => {
    const trace = new CalculationTraceBuilder()
      .add({
        lineCode: 'GROSS_SALARY',
        label: 'Gross salary',
        amount: '1200000.00',
        sourceFactIds: ['fact-1'],
        explanation: 'Sum of confirmed salary facts.',
      })
      .add({
        lineCode: 'STANDARD_DEDUCTION',
        label: 'Standard deduction',
        amount: '75000.00',
        legalProvision: 'PLACEHOLDER',
        explanation: 'Applied from the approved rule bundle.',
      })
      .build();

    expect(trace.map((line) => line.sequence)).toEqual([1, 2]);
    expect(trace[0]?.amount).toBe('1200000.00');
    expect(Object.isFrozen(trace)).toBe(true);
    expect(Object.isFrozen(trace[0]?.sourceFactIds)).toBe(true);
  });

  it('requires an explanation for every material line', () => {
    const builder = new CalculationTraceBuilder();
    expect(() => builder.add({ lineCode: 'X', label: 'X', explanation: ' ' })).toThrowError(
      TraceError,
    );
  });

  it('cannot be extended after it is built', () => {
    const builder = new CalculationTraceBuilder().add({
      lineCode: 'A',
      label: 'A',
      explanation: 'Because.',
    });
    builder.build();
    expect(() => builder.add({ lineCode: 'B', label: 'B', explanation: 'Later.' })).toThrowError(
      /sealed/,
    );
  });
});
