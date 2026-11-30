import type { components } from '@taxsuite/api-client';
import { describe, expect, it } from 'vitest';
import { buildDeltaBar } from './delta-bar';

type Run = components['schemas']['CalculationRun'];

function run(output: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Run {
  return {
    runSequence: 3,
    resultStatus: 'STATUTORY',
    output: {
      computationMode: 'FINAL',
      selectedRegimeCode: 'NEW',
      grossTotalIncome: '1500000.00',
      totalIncome: '1425000.00',
      interest: { status: 'COMPUTED', total: '0.00', components: [] },
      netPayableOrRefund: '-1200.50',
      regimeComparison: [
        {
          regimeCode: 'OLD',
          applied: false,
          totalIncome: '1400000.00',
          taxBeforeInterest: '130000.00',
        },
        {
          regimeCode: 'NEW',
          applied: true,
          totalIncome: '1425000.00',
          taxBeforeInterest: '120000.00',
        },
      ],
      ...output,
    },
    ...extra,
  } as unknown as Run;
}

const CLEAN = { stale: false, blockers: 0, warnings: 0 };

describe('delta bar', () => {
  it('shows income, the regime difference and the payable for a final run', () => {
    const bar = buildDeltaBar(run(), CLEAN);
    expect(bar).toMatchObject({
      status: 'FINAL',
      grossTotalIncome: '1500000.00',
      appliedRegime: 'NEW',
      netPayableOrRefund: '-1200.50',
    });
    // A difference, never "savings": the bar cannot tell whether the other regime is open.
    expect(bar.differences).toEqual([{ regimeCode: 'OLD', difference: '10000.00' }]);
  });

  it('signs a negative difference exactly', () => {
    const bar = buildDeltaBar(
      run({
        regimeComparison: [
          { regimeCode: 'OLD', applied: true, totalIncome: '1', taxBeforeInterest: '100.05' },
          { regimeCode: 'NEW', applied: false, totalIncome: '1', taxBeforeInterest: '99.99' },
        ],
      }),
      CLEAN,
    );
    expect(bar.differences).toEqual([{ regimeCode: 'NEW', difference: '-0.06' }]);
  });

  it('never shows a payable while interest is unresolved', () => {
    const bar = buildDeltaBar(
      run({ netPayableOrRefund: undefined, interest: { status: 'MISSING_FACTS', components: [] } }),
      CLEAN,
    );
    expect(bar.netPayableOrRefund).toBeNull();
    expect(bar.payableNote).toContain('MISSING_FACTS');
  });

  it('marks stale, preview and non-statutory runs and hides their payable', () => {
    expect(buildDeltaBar(run(), { ...CLEAN, stale: true })).toMatchObject({
      status: 'STALE',
      netPayableOrRefund: null,
    });
    expect(buildDeltaBar(run({ computationMode: 'PREVIEW' }), CLEAN).status).toBe('PREVIEW');
    expect(buildDeltaBar(run({}, { resultStatus: 'NOT_A_TAX_RESULT' }), CLEAN)).toMatchObject({
      status: 'NOT_A_TAX_RESULT',
      netPayableOrRefund: null,
    });
  });

  it('is empty without a run and still reports blockers and warnings', () => {
    expect(buildDeltaBar(null, { stale: false, blockers: 2, warnings: 1 })).toMatchObject({
      empty: true,
      blockers: 2,
      warnings: 1,
    });
  });
});
