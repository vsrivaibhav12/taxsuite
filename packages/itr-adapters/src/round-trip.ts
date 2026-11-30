/**
 * ITD JSON round-trip invariant (item 4):
 *
 *   canonicalize(parse(export(model))) === canonicalize(project(model))
 *
 * The official JSON is a projection of the internal model, not a backup of it. These helpers
 * check that exporting a projection and reading it back changes nothing the schema represents,
 * and report every difference by JSON pointer instead of passing silently. Evidence, provenance,
 * review state and working notes are not part of the projection and are never compared here.
 * Whole-rupee transformations belong to the projection: the caller applies them before calling,
 * so they appear in the comparison explicitly (see rupee.ts).
 */
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface JsonDifference {
  /** JSON pointer, for example /ITR/ITR1/PartB_TI/Salaries. */
  path: string;
  kind: 'CHANGED' | 'ADDED' | 'REMOVED' | 'UNREPRESENTABLE';
  before?: string;
  after?: string;
}

/** Stable text for a JSON value: object keys sorted, no insignificant whitespace. */
export function canonicalize(value: JsonValue): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const sorted: { [key: string]: JsonValue } = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortKeys(value[key] as JsonValue);
    return sorted;
  }
  return value;
}

const escapePointer = (segment: string): string =>
  segment.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * Values that JSON.stringify would silently alter or drop: NaN, Infinity, undefined, functions,
 * symbols, dates, bigint, negative zero, and numbers that lose precision. Found before export
 * so they surface as blockers instead of as a different number in the file.
 */
export function findUnrepresentable(value: unknown, path = ''): JsonDifference[] {
  const here = path === '' ? '/' : path;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return [];
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return [{ path: here, kind: 'UNREPRESENTABLE', before: String(value) }];
    }
    if (Object.is(value, -0)) return [{ path: here, kind: 'UNREPRESENTABLE', before: '-0' }];
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      return [{ path: here, kind: 'UNREPRESENTABLE', before: String(value) }];
    }
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findUnrepresentable(item, `${path}/${index}`));
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return [
        {
          path: here,
          kind: 'UNREPRESENTABLE',
          before: `${(value as object).constructor?.name ?? 'object'} instance`,
        },
      ];
    }
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) =>
      findUnrepresentable(item, `${path}/${escapePointer(key)}`),
    );
  }
  // undefined, function, symbol, bigint
  return [{ path: here, kind: 'UNREPRESENTABLE', before: typeof value }];
}

/** Every path where two JSON values differ. Arrays compare by index. */
export function diffJson(before: JsonValue, after: JsonValue, path = ''): JsonDifference[] {
  if (canonicalize(before) === canonicalize(after)) return [];
  const here = path === '' ? '/' : path;
  const bothArrays = Array.isArray(before) && Array.isArray(after);
  const bothObjects =
    !Array.isArray(before) &&
    !Array.isArray(after) &&
    before !== null &&
    after !== null &&
    typeof before === 'object' &&
    typeof after === 'object';
  if (bothArrays) {
    const length = Math.max(before.length, after.length);
    const out: JsonDifference[] = [];
    for (let index = 0; index < length; index += 1) {
      const left = before[index];
      const right = after[index];
      const child = `${path}/${index}`;
      if (left === undefined)
        out.push({ path: child, kind: 'ADDED', after: canonicalize(right as JsonValue) });
      else if (right === undefined)
        out.push({ path: child, kind: 'REMOVED', before: canonicalize(left) });
      else out.push(...diffJson(left, right, child));
    }
    return out;
  }
  if (bothObjects) {
    const left = before as { [key: string]: JsonValue };
    const right = after as { [key: string]: JsonValue };
    const out: JsonDifference[] = [];
    for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
      const child = `${path}/${escapePointer(key)}`;
      if (!(key in left))
        out.push({ path: child, kind: 'ADDED', after: canonicalize(right[key] as JsonValue) });
      else if (!(key in right))
        out.push({ path: child, kind: 'REMOVED', before: canonicalize(left[key] as JsonValue) });
      else out.push(...diffJson(left[key] as JsonValue, right[key] as JsonValue, child));
    }
    return out;
  }
  return [
    { path: here, kind: 'CHANGED', before: canonicalize(before), after: canonicalize(after) },
  ];
}

export interface RoundTripReport {
  /** True when export then import reproduces the projection exactly. */
  identical: boolean;
  /** Values the export would have altered or dropped. Non-empty means the export is unsafe. */
  unrepresentable: JsonDifference[];
  /** Differences between the projection and what is read back from the exported text. */
  differences: JsonDifference[];
}

/**
 * Checks canonicalize(parse(exportText)) === canonicalize(projection). `exportText` defaults to
 * JSON.stringify of the projection, which tests the export step itself; pass the text of a
 * stored or re-imported file to check a rescue import against the current projection.
 */
export function checkRoundTrip(projection: JsonValue, exportText?: string): RoundTripReport {
  const unrepresentable = findUnrepresentable(projection);
  // Nothing safe can be exported while a value would be altered or cannot be serialized at all.
  if (exportText === undefined && unrepresentable.length > 0) {
    return { identical: false, unrepresentable, differences: [] };
  }
  const text = exportText ?? JSON.stringify(projection);
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text) as JsonValue;
  } catch {
    return {
      identical: false,
      unrepresentable,
      differences: [
        {
          path: '/',
          kind: 'CHANGED',
          before: 'a JSON document',
          after: 'text that is not valid JSON',
        },
      ],
    };
  }
  const differences = diffJson(projection, parsed);
  return {
    identical: unrepresentable.length === 0 && differences.length === 0,
    unrepresentable,
    differences,
  };
}
