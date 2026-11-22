import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Runtime support check shared by every entry script.
 *
 * The supported range is read from `engines.node` in the root package.json so
 * there is one source of truth. Only the `>=MAJOR.MINOR.PATCH` form is
 * accepted; anything else fails loudly rather than being guessed.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text).trim());
  if (!match) throw new Error(`Unrecognised version "${text}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

export function requiredNodeRange(packageJsonPath = path.join(ROOT, 'package.json')) {
  const declared = JSON.parse(readFileSync(packageJsonPath, 'utf8')).engines?.node;
  const match = /^>=\s*(\d+\.\d+\.\d+)$/.exec(String(declared ?? '').trim());
  if (!match) {
    throw new Error(`package.json engines.node must be ">=MAJOR.MINOR.PATCH", found "${declared}"`);
  }
  return { declared: String(declared).trim(), minimum: match[1] };
}

/** Returns { supported, current, minimum } without exiting, for tests. */
export function checkNode(current = process.versions.node, packageJsonPath) {
  const { minimum } = requiredNodeRange(packageJsonPath);
  return {
    current,
    minimum,
    supported: compareVersions(parseVersion(current), parseVersion(minimum)) >= 0,
  };
}

/** Stops the calling script with a clear message when Node is below the supported floor. */
export function assertSupportedNode() {
  const result = checkNode();
  if (!result.supported) {
    console.error(
      `Unsupported Node.js ${result.current}: this repository requires Node.js ${result.minimum} or later. ` +
        'Switch runtime (for example `nvm use 24`) and run the command again. ' +
        'Results from an unsupported runtime are not valid verification.',
    );
    process.exit(1);
  }
  return result;
}
