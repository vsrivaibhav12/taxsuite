import { describe, expect, it } from 'vitest';
import {
  canonicalize,
  checkRoundTrip,
  diffJson,
  findUnrepresentable,
  type JsonValue,
} from './round-trip';

describe('canonicalize', () => {
  it('ignores key order and whitespace', () => {
    expect(canonicalize({ b: 1, a: { d: 2, c: 3 } })).toBe(
      canonicalize({ a: { c: 3, d: 2 }, b: 1 }),
    );
  });
});

describe('round-trip invariant', () => {
  const projection: JsonValue = {
    ITR: { ITR1: { PartB_TI: { Salaries: 1275000, Surcharge: 0 }, Names: ['A', 'B'] } },
  };

  it('is identical for a plain projection', () => {
    expect(checkRoundTrip(projection)).toEqual({
      identical: true,
      unrepresentable: [],
      differences: [],
    });
  });

  it('reports a value changed in the exported file by JSON pointer', () => {
    const edited = JSON.stringify(projection).replace('1275000', '1275001');
    const report = checkRoundTrip(projection, edited);
    expect(report.identical).toBe(false);
    expect(report.differences).toEqual([
      { path: '/ITR/ITR1/PartB_TI/Salaries', kind: 'CHANGED', before: '1275000', after: '1275001' },
    ]);
  });

  it('reports fields added or removed on re-import', () => {
    const edited = JSON.stringify({ ITR: { ITR1: { PartB_TI: { Salaries: 1275000 }, Extra: 1 } } });
    const kinds = checkRoundTrip(projection, edited).differences.map((d) => [d.path, d.kind]);
    expect(kinds).toContainEqual(['/ITR/ITR1/Extra', 'ADDED']);
    expect(kinds).toContainEqual(['/ITR/ITR1/PartB_TI/Surcharge', 'REMOVED']);
    expect(kinds).toContainEqual(['/ITR/ITR1/Names', 'REMOVED']);
  });

  it('flags values JSON would silently change before they are exported', () => {
    const unsafe = {
      a: Number.NaN,
      b: Infinity,
      c: -0,
      d: 2 ** 60,
      e: undefined,
      f: new Date(0),
      g: 10n,
    };
    const paths = findUnrepresentable(unsafe).map((d) => d.path);
    expect(paths).toEqual(['/a', '/b', '/c', '/d', '/e', '/f', '/g']);
    expect(checkRoundTrip(unsafe as unknown as JsonValue).identical).toBe(false);
  });

  it('rejects text that is not JSON', () => {
    expect(checkRoundTrip(projection, '{not json').identical).toBe(false);
  });

  it('compares a whole-rupee projection explicitly, never the paise model', () => {
    const paise = { Salaries: 1275000.5 } satisfies JsonValue;
    const rupees = { Salaries: Math.round(paise.Salaries) } satisfies JsonValue;
    // The transformation is visible in the comparison instead of hidden inside the export.
    expect(diffJson(paise, rupees)).toEqual([
      { path: '/Salaries', kind: 'CHANGED', before: '1275000.5', after: '1275001' },
    ]);
    expect(checkRoundTrip(rupees).identical).toBe(true);
  });
});
