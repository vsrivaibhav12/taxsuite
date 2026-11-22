import { describe, expect, it } from 'vitest';
import { describeInterest } from './interest-summary';

describe('describeInterest', () => {
  it('shows a computed zero as a value, not as missing interest', () => {
    const view = describeInterest({
      status: 'COMPUTED',
      total: '0.00',
      components: [
        {
          code: 'S234A',
          label: 'Late filing',
          status: 'COMPUTED_ZERO',
          amount: '0.00',
          explanation: 'Files on the due date.',
        },
      ],
    });

    expect(view.status).toBe('COMPUTED');
    expect(view.total).toBe('0.00');
    expect(view.totalLabel).toBe('0.00');
    expect(view.components[0]).toMatchObject({ amount: '0.00', detail: 'computed zero' });
  });

  it('shows a positive computed total and component amounts', () => {
    const view = describeInterest({
      status: 'COMPUTED',
      total: '2367.00',
      components: [
        {
          code: 'S234B',
          label: 'Shortfall',
          status: 'COMPUTED',
          amount: '2367.00',
          explanation: 'Shortfall interest.',
        },
      ],
    });

    expect(view.totalLabel).toBe('2367.00');
    expect(view.components[0]).toMatchObject({ amount: '2367.00', detail: 'computed' });
  });

  it('keeps a partial result uncomputed without turning it into zero', () => {
    const view = describeInterest({
      status: 'MISSING_FACTS',
      components: [
        {
          code: 'S234A',
          label: 'Late filing',
          status: 'COMPUTED',
          amount: '3000.00',
          explanation: 'Dates available.',
        },
        {
          code: 'S234B',
          label: 'Shortfall',
          status: 'MISSING_FACTS',
          explanation: 'A payment date is missing.',
        },
      ],
    });

    expect(view.status).toBe('MISSING_FACTS');
    expect(view.total).toBeNull();
    expect(view.totalLabel).toContain('Not computed');
    expect(view.components[0]).toMatchObject({ amount: '3000.00' });
    expect(view.components[1]).toMatchObject({
      amount: null,
      detail: 'not computed (MISSING_FACTS)',
    });
  });

  it('shows a not-computed summary without a total', () => {
    const view = describeInterest({ status: 'NOT_COMPUTED', components: [] });
    expect(view.totalLabel).toBe('Not computed');
    expect(view.total).toBeNull();
  });

  it('shows a missing rule without inventing a zero total', () => {
    const view = describeInterest({ status: 'MISSING_RULE', components: [] });
    expect(view.totalLabel).toBe('Not computed — no effective released interest instruction');
    expect(view.total).toBeNull();
  });

  it('renders a historical decimal-map snapshot without coercing it', () => {
    const view = describeInterest({ S234A: '0.00', S234B: '125.50' });
    expect(view.status).toBe('LEGACY');
    expect(view.totalLabel).toBe('Historical format: S234A: 0.00 · S234B: 125.50');
  });

  it('falls back to an unavailable label for unrecognised values', () => {
    expect(describeInterest(null).totalLabel).toBe('Interest summary unavailable');
    expect(describeInterest('0.00').totalLabel).toBe('Interest summary unavailable');
  });
});
