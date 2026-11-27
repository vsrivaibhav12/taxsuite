import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TaxComputationOutput } from '@taxsuite/domain';

const COMMIT_PATTERN = /^[a-f0-9]{40}$/;
const SAFE_CHECKOUT_PATTERN = /^(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[A-Za-z0-9._/-]+$/;
const DECIMAL_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export interface ItrWalaPin {
  schemaVersion: 1;
  id: 'itr-wala';
  repository: string;
  commit: string;
  license: 'MIT';
  licenseFile: string;
  attribution: string;
  checkoutDir: string;
}

export interface ItrWalaRunner {
  run(input: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export interface ComparisonSpec {
  field: string;
  ours(output: TaxComputationOutput): unknown;
  reference(output: Record<string, unknown>): unknown;
}

export interface ExpectedComparisonMismatch extends ComparisonMismatch {
  reason: string;
  legalBasis?: string;
}

export interface DifferentialScenario {
  id: string;
  description: string;
  referenceInput: Record<string, unknown>;
  comparisons: ComparisonSpec[];
  expectedMismatches?: ExpectedComparisonMismatch[];
}

export interface ComparisonMismatch {
  field: string;
  ours: string;
  reference: string;
}

export interface ScenarioResult {
  id: string;
  description: string;
  status: 'MATCH' | 'EXPECTED_DIFF' | 'DIFF';
  mismatches: ComparisonMismatch[];
  expectedMismatches: ExpectedComparisonMismatch[];
}

export class ItrWalaReferenceError extends Error {
  constructor(
    readonly code:
      | 'INVALID_PIN'
      | 'CHECKOUT_MISSING'
      | 'CHECKOUT_MISMATCH'
      | 'GIT_FAILED'
      | 'PYTHON_FAILED'
      | 'INVALID_REFERENCE_OUTPUT'
      | 'INVALID_COMPARISON_AMOUNT',
    message: string,
  ) {
    super(message);
    this.name = 'ItrWalaReferenceError';
  }
}

function invalidPin(message: string): never {
  throw new ItrWalaReferenceError('INVALID_PIN', message);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalidPin(`${field} must be a non-empty string`);
  }
  return value;
}

export function parseItrWalaPin(value: unknown): ItrWalaPin {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalidPin('pin must be a JSON object');
  }
  const record = value as Record<string, unknown>;
  const schemaVersion = record['schemaVersion'];
  if (schemaVersion !== 1) invalidPin('schemaVersion must be 1');
  if (record['id'] !== 'itr-wala') invalidPin('id must be itr-wala');
  if (record['license'] !== 'MIT') invalidPin('license must be MIT');

  const commit = requireString(record['commit'], 'commit');
  if (!COMMIT_PATTERN.test(commit)) {
    invalidPin('commit must be a full 40-character lowercase Git SHA');
  }
  const checkoutDir = requireString(record['checkoutDir'], 'checkoutDir');
  if (!SAFE_CHECKOUT_PATTERN.test(checkoutDir) || path.isAbsolute(checkoutDir)) {
    invalidPin('checkoutDir must be a safe workspace-relative path');
  }

  return {
    schemaVersion: 1,
    id: 'itr-wala',
    repository: requireString(record['repository'], 'repository'),
    commit,
    license: 'MIT',
    licenseFile: requireString(record['licenseFile'], 'licenseFile'),
    attribution: requireString(record['attribution'], 'attribution'),
    checkoutDir,
  };
}

export async function loadItrWalaPin(pinPath: string): Promise<ItrWalaPin> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(pinPath, 'utf8'));
  } catch (error) {
    throw new ItrWalaReferenceError(
      'INVALID_PIN',
      `cannot read pin file ${pinPath}: ${(error as Error).message}`,
    );
  }
  return parseItrWalaPin(parsed);
}

export function resolveItrWalaCheckout(workspaceRoot: string, pin: ItrWalaPin): string {
  const resolvedRoot = path.resolve(workspaceRoot);
  const checkout = path.resolve(resolvedRoot, pin.checkoutDir);
  if (checkout !== resolvedRoot && !checkout.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new ItrWalaReferenceError(
      'INVALID_PIN',
      `checkoutDir escapes the workspace: ${pin.checkoutDir}`,
    );
  }
  return checkout;
}

function runGit(args: string[], cwd: string): string {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) {
    throw new ItrWalaReferenceError('GIT_FAILED', `git ${args[0]} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new ItrWalaReferenceError(
      'GIT_FAILED',
      `git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`,
    );
  }
  return result.stdout.trim();
}

export function verifyItrWalaCheckout(pin: ItrWalaPin, checkoutDir: string): void {
  if (!existsSync(path.join(checkoutDir, '.git'))) {
    throw new ItrWalaReferenceError(
      'CHECKOUT_MISSING',
      `reference checkout is missing at ${checkoutDir}; run pnpm reference:itr-wala:pin`,
    );
  }
  const head = runGit(['rev-parse', 'HEAD'], checkoutDir);
  if (head !== pin.commit) {
    throw new ItrWalaReferenceError(
      'CHECKOUT_MISMATCH',
      `reference checkout is ${head}, expected ${pin.commit}`,
    );
  }
  const licensePath = path.join(checkoutDir, pin.licenseFile);
  if (!existsSync(licensePath)) {
    throw new ItrWalaReferenceError(
      'CHECKOUT_MISMATCH',
      `reference checkout does not contain ${pin.licenseFile}`,
    );
  }
}

export async function prepareItrWalaCheckout(
  workspaceRoot: string,
  pin: ItrWalaPin,
): Promise<string> {
  const checkout = resolveItrWalaCheckout(workspaceRoot, pin);
  if (!existsSync(path.join(checkout, '.git'))) {
    await mkdir(path.dirname(checkout), { recursive: true });
    runGit(['clone', '--no-checkout', pin.repository, checkout], workspaceRoot);
  }

  const origin = runGit(['remote', 'get-url', 'origin'], checkout);
  if (origin !== pin.repository) {
    throw new ItrWalaReferenceError(
      'CHECKOUT_MISMATCH',
      `reference origin is ${origin}, expected ${pin.repository}`,
    );
  }
  runGit(['fetch', '--depth', '1', 'origin', pin.commit], checkout);
  runGit(['checkout', '--detach', pin.commit], checkout);
  verifyItrWalaCheckout(pin, checkout);
  return checkout;
}

function parseReferenceJson(stdout: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new ItrWalaReferenceError(
      'INVALID_REFERENCE_OUTPUT',
      `reference engine did not emit JSON: ${(error as Error).message}`,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ItrWalaReferenceError(
      'INVALID_REFERENCE_OUTPUT',
      'reference engine output must be a JSON object',
    );
  }
  assertSafeNumbers(parsed, '/');
  return parsed as Record<string, unknown>;
}

function assertSafeNumbers(value: unknown, pathName: string): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw new ItrWalaReferenceError(
        'INVALID_REFERENCE_OUTPUT',
        `reference number at ${pathName} is outside the safe JSON range: ${String(value)}`,
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertSafeNumbers(entry, `${pathName}${index}/`));
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, entry] of Object.entries(value)) {
      assertSafeNumbers(entry, `${pathName}${key}/`);
    }
  }
}

export function createItrWalaRunner(
  pin: ItrWalaPin,
  workspaceRoot: string,
  options: { pythonCommand?: string; timeoutMs?: number } = {},
): ItrWalaRunner {
  const checkout = resolveItrWalaCheckout(workspaceRoot, pin);
  verifyItrWalaCheckout(pin, checkout);
  const script = path.join(checkout, 'skills', 'itr-wala', 'scripts', 'tax_engine.py');
  if (!existsSync(script)) {
    throw new ItrWalaReferenceError(
      'CHECKOUT_MISMATCH',
      `reference engine script is missing at ${script}`,
    );
  }
  const python = options.pythonCommand ?? process.env.PYTHON ?? 'python';
  const timeout = options.timeoutMs ?? 30_000;

  return {
    async run(input) {
      const directory = await mkdtemp(path.join(tmpdir(), 'taxsuite-itr-wala-'));
      try {
        const inputPath = path.join(directory, 'income.json');
        await writeFile(inputPath, `${JSON.stringify(input, null, 2)}\n`, 'utf8');
        const result = spawnSync(python, [script, inputPath, '--json'], {
          cwd: path.dirname(script),
          encoding: 'utf8',
          timeout,
          maxBuffer: 16 * 1024 * 1024,
        });
        if (result.error) {
          throw new ItrWalaReferenceError(
            'PYTHON_FAILED',
            `failed to run ${python}: ${result.error.message}`,
          );
        }
        if (result.status !== 0) {
          throw new ItrWalaReferenceError(
            'PYTHON_FAILED',
            `reference engine exited ${result.status}: ${(result.stderr || result.stdout).trim()}`,
          );
        }
        return parseReferenceJson(result.stdout);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

export function normalizeComparableAmount(value: unknown, field: string): string {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new ItrWalaReferenceError(
        'INVALID_COMPARISON_AMOUNT',
        `${field} must be a safe integer, received ${String(value)}`,
      );
    }
    return String(value);
  }
  if (typeof value !== 'string' || !DECIMAL_PATTERN.test(value)) {
    throw new ItrWalaReferenceError(
      'INVALID_COMPARISON_AMOUNT',
      `${field} must be a decimal amount, received ${JSON.stringify(value)}`,
    );
  }
  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const [whole = '0', fraction = ''] = unsigned.split('.');
  const trimmedFraction = fraction.replace(/0+$/, '');
  const normalized = trimmedFraction ? `${whole}.${trimmedFraction}` : whole;
  return normalized === '0' ? '0' : `${negative ? '-' : ''}${normalized}`;
}

export function compareScenario(
  scenario: DifferentialScenario,
  ours: TaxComputationOutput,
  reference: Record<string, unknown>,
): ScenarioResult {
  const observed: ComparisonMismatch[] = [];
  for (const comparison of scenario.comparisons) {
    const oursAmount = normalizeComparableAmount(
      comparison.ours(ours),
      `${scenario.id}/${comparison.field}/ours`,
    );
    const referenceAmount = normalizeComparableAmount(
      comparison.reference(reference),
      `${scenario.id}/${comparison.field}/reference`,
    );
    if (oursAmount !== referenceAmount) {
      observed.push({ field: comparison.field, ours: oursAmount, reference: referenceAmount });
    }
  }

  const expected = scenario.expectedMismatches ?? [];
  const isExpected = (mismatch: ComparisonMismatch): boolean =>
    expected.some(
      (candidate) =>
        candidate.field === mismatch.field &&
        candidate.ours === mismatch.ours &&
        candidate.reference === mismatch.reference,
    );
  const wasObserved = (candidate: ExpectedComparisonMismatch): boolean =>
    observed.some(
      (mismatch) =>
        mismatch.field === candidate.field &&
        mismatch.ours === candidate.ours &&
        mismatch.reference === candidate.reference,
    );
  const matchedExpected = expected.filter(wasObserved);
  const mismatches = observed.filter((mismatch) => !isExpected(mismatch));
  for (const missing of expected.filter((candidate) => !wasObserved(candidate))) {
    mismatches.push({
      field: `expected:${missing.field}`,
      ours: 'no difference observed',
      reference: `expected ${missing.ours} vs ${missing.reference}`,
    });
  }

  return {
    id: scenario.id,
    description: scenario.description,
    status: mismatches.length > 0 ? 'DIFF' : matchedExpected.length > 0 ? 'EXPECTED_DIFF' : 'MATCH',
    mismatches,
    expectedMismatches: matchedExpected,
  };
}
