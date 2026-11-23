import { describe, expect, it } from 'vitest';
import { nextProgressStep, waitingMessage } from './case-progress';

describe('case progress', () => {
  it('offers exactly one forward step while the preparer is working', () => {
    expect(nextProgressStep('DRAFT')?.target).toBe('COLLECTING');
    expect(nextProgressStep('COLLECTING')?.target).toBe('PROCESSING');
    expect(nextProgressStep('PROCESSING')?.target).toBe('READY_FOR_REVIEW');
    expect(nextProgressStep('CLARIFICATION')?.target).toBe('COLLECTING');
  });

  it('offers no step once the case is with a reviewer or locked', () => {
    for (const status of ['READY_FOR_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'FILED', 'CANCELLED']) {
      expect(nextProgressStep(status)).toBeNull();
      expect(waitingMessage(status)).not.toBeNull();
    }
  });

  it('never offers approval, return preparation or filing', () => {
    for (const status of ['DRAFT', 'COLLECTING', 'PROCESSING', 'CLARIFICATION']) {
      expect(['APPROVED', 'RETURN_PREPARED', 'FILED']).not.toContain(
        nextProgressStep(status)?.target,
      );
    }
  });
});
