import type { components } from '@taxsuite/api-client';
import { describe, expect, it } from 'vitest';
import { laneFor, nextInQueue, reviewQueue, triage } from './triage';

type TaxCase = components['schemas']['TaxCase'];

const item = (id: string, status: string, dueDate: string | null = null, preparer = 'p1') =>
  ({ id, status, dueDate, assignedPreparerId: preparer }) as unknown as TaxCase;

describe('triage', () => {
  const today = '2026-07-20';

  it('puts overdue work first and ignores finished cases', () => {
    expect(laneFor(item('a', 'COLLECTING', '2026-07-19'), today)).toBe('OVERDUE');
    expect(laneFor(item('a', 'COLLECTING', '2026-07-20'), today)).toBe('NEEDS_INPUT');
    expect(laneFor(item('a', 'FILED', '2026-01-01'), today)).toBeNull();
    expect(laneFor(item('a', 'ON_HOLD', '2026-01-01'), today)).toBe('ON_HOLD');
  });

  it('orders each lane by due date, undated last', () => {
    const groups = triage(
      [
        item('c', 'READY_FOR_REVIEW'),
        item('b', 'UNDER_REVIEW', '2026-08-01'),
        item('a', 'READY_FOR_REVIEW', '2026-07-25'),
      ],
      today,
    );
    expect(groups.IN_REVIEW.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps a reviewer out of cases they prepared', () => {
    const cases = [item('mine', 'READY_FOR_REVIEW', null, 'me'), item('other', 'UNDER_REVIEW')];
    expect(reviewQueue(cases, 'me').map((entry) => entry.id)).toEqual(['other']);
  });

  it('walks the queue without returning to the dashboard', () => {
    const queue = [item('a', 'UNDER_REVIEW'), item('b', 'UNDER_REVIEW')];
    expect(nextInQueue(queue, 'a')?.id).toBe('b');
    expect(nextInQueue(queue, 'b')).toBeNull();
    expect(nextInQueue(queue, 'zzz')?.id).toBe('a');
  });
});
