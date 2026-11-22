import { describe, expect, it } from 'vitest';
import { assertEngineCompatibility, isCompatible } from './compatibility';
import { EngineCompatibilityError } from './computation/blockers';

describe('engine compatibility', () => {
  it('accepts an exact version', () => {
    expect(() => assertEngineCompatibility('0.1.0', '0.1.0')).not.toThrow();
  });

  it('accepts a caret range within the same major', () => {
    expect(isCompatible('0.1.5', '^0.1.0')).toBe(true);
    expect(isCompatible('0.2.0', '^0.1.0')).toBe(false);
  });

  it('accepts a tilde range within the same minor', () => {
    expect(isCompatible('0.1.9', '~0.1.2')).toBe(true);
    expect(isCompatible('0.2.0', '~0.1.2')).toBe(false);
  });

  it('accepts space-separated comparators', () => {
    expect(isCompatible('0.1.7', '>=0.1.0 <0.2.0')).toBe(true);
    expect(isCompatible('0.2.1', '>=0.1.0 <0.2.0')).toBe(false);
  });

  it('rejects a malformed range instead of ignoring it', () => {
    expect(() => assertEngineCompatibility('0.1.0', 'latest')).toThrow(EngineCompatibilityError);
    expect(() => assertEngineCompatibility('0.1.0', '')).toThrow(EngineCompatibilityError);
  });
});
