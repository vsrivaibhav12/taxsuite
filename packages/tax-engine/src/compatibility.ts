import { EngineCompatibilityError } from './computation/blockers';

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;
const COMPARATOR = /^(>=|<=|>|<|=|\^|~)?(.+)$/;

interface Semver {
  major: number;
  minor: number;
  patch: number;
}

/**
 * Checks the engine version against the release's compatibility range.
 * Supported forms: exact, ^, ~ and space-separated comparators such as
 * ">=0.1.0 <0.2.0". An unparseable range blocks instead of being ignored.
 */
export function assertEngineCompatibility(engineVersion: string, range: string): void {
  const engine = parseVersion(engineVersion);
  const tokens = range.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    throw new EngineCompatibilityError(`Release has an empty engine compatibility range`);
  }

  for (const token of tokens) {
    const match = COMPARATOR.exec(token);
    if (!match) {
      throw new EngineCompatibilityError(`Unsupported engine range token "${token}"`);
    }
    const operator = (match[1] ?? '=') as '>=' | '<=' | '>' | '<' | '=' | '^' | '~';
    const version = parseVersion(match[2] ?? '');

    if (!satisfies(engine, version, operator)) {
      throw new EngineCompatibilityError(
        `Engine ${engineVersion} does not satisfy release range "${range}"`,
      );
    }
  }
}

export function isCompatible(engineVersion: string, range: string): boolean {
  try {
    assertEngineCompatibility(engineVersion, range);
    return true;
  } catch {
    return false;
  }
}

function satisfies(engine: Semver, version: Semver, operator: string): boolean {
  const order = compare(engine, version);
  switch (operator) {
    case '=':
      return order === 0;
    case '>=':
      return order >= 0;
    case '<=':
      return order <= 0;
    case '>':
      return order > 0;
    case '<':
      return order < 0;
    case '^': {
      if (version.major > 0) {
        return order >= 0 && engine.major === version.major;
      }
      if (version.minor > 0) {
        return order >= 0 && engine.major === 0 && engine.minor === version.minor;
      }
      return order === 0;
    }
    case '~':
      return order >= 0 && engine.major === version.major && engine.minor === version.minor;
    default:
      return false;
  }
}

function compare(left: Semver, right: Semver): number {
  return left.major - right.major || left.minor - right.minor || left.patch - right.patch;
}

function parseVersion(value: string): Semver {
  const match = VERSION.exec(value);
  if (!match) {
    throw new EngineCompatibilityError(`Invalid semantic version "${value}"`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}
