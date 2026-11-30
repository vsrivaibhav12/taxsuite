import { describe, expect, it } from 'vitest';
import { parseAcknowledgement } from './acknowledgement.js';

describe('parseAcknowledgement', () => {
  it('reads the number and filing date from confirmation text', () => {
    const page =
      'Your ITR has been filed.\nAcknowledgement Number : 123456789012345\nDate of Filing: 28-Jul-2026';
    expect(parseAcknowledgement(page)).toEqual({
      acknowledgementNumber: '123456789012345',
      filedOn: '2026-07-28',
    });
  });

  it('accepts a numeric date and returns no date when the page has none', () => {
    expect(
      parseAcknowledgement('Acknowledgement No. 123456789012345 Filing date: 05/08/2026'),
    ).toMatchObject({ filedOn: '2026-08-05' });
    expect(parseAcknowledgement('Acknowledgement Number: 123456789012345')).toEqual({
      acknowledgementNumber: '123456789012345',
      filedOn: null,
    });
  });

  it('refuses text without a 15-digit acknowledgement number', () => {
    expect(parseAcknowledgement('Acknowledgement Number: 12345')).toBeNull();
    expect(parseAcknowledgement('Welcome to the portal')).toBeNull();
  });
});
