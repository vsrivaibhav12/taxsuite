import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDifferentialInvariants } from '../src/reference/differential-invariants.js';
import {
  compareScenario,
  createItrWalaRunner,
  loadItrWalaPin,
  prepareItrWalaCheckout,
  verifyItrWalaCheckout,
  resolveItrWalaCheckout,
  type ScenarioResult,
} from '../src/reference/itr-wala.js';
import {
  createItrWalaFuzzScenarios,
  ITR_WALA_DIFFERENTIAL_SCENARIOS,
  runTaxSuiteScenario,
  scenarioWithReferenceInput,
} from '../src/reference/itr-wala-scenarios.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = path.resolve(packageRoot, '..', '..');

interface Options {
  fetch: boolean;
  pythonCommand?: string;
  reportPath: string;
  scenarioId?: string;
  fuzzCount: number;
  fuzzSeed: number;
}

function usage(): never {
  console.error(
    [
      'Usage: pnpm diff:itr-wala -- [--fetch] [--python <command>] [--scenario <id>] [--report <path>] [--fuzz <count>] [--seed <integer>]',
      '',
      'Runs synthetic AY 2026-27 overlapping cases against the pinned itr-wala reference.',
      'The report is engineering evidence only; it is not a golden tax result.',
    ].join('\n'),
  );
  process.exit(1);
}

function readOptions(argv: string[]): Options {
  const options: Options = {
    fetch: false,
    reportPath: path.join(workspaceRoot, '.dev', 'reference', 'itr-wala-report.json'),
    fuzzCount: 0,
    fuzzSeed: 20261127,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--') {
      continue;
    }
    if (argument === '--fetch') {
      options.fetch = true;
      continue;
    }
    if (
      argument === '--python' ||
      argument === '--report' ||
      argument === '--scenario' ||
      argument === '--fuzz' ||
      argument === '--seed'
    ) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) usage();
      if (argument === '--python') options.pythonCommand = value;
      if (argument === '--report') options.reportPath = path.resolve(workspaceRoot, value);
      if (argument === '--scenario') options.scenarioId = value;
      if (argument === '--fuzz') options.fuzzCount = Number(value);
      if (argument === '--seed') options.fuzzSeed = Number(value);
      index += 1;
      continue;
    }
    usage();
  }
  return options;
}

async function main(): Promise<void> {
  const options = readOptions(process.argv.slice(2));
  const pin = await loadItrWalaPin(path.join(packageRoot, 'reference', 'itr-wala.pin.json'));
  if (options.fetch) {
    await prepareItrWalaCheckout(workspaceRoot, pin);
  } else {
    verifyItrWalaCheckout(pin, resolveItrWalaCheckout(workspaceRoot, pin));
  }

  const generated =
    options.fuzzCount > 0 ? createItrWalaFuzzScenarios(options.fuzzCount, options.fuzzSeed) : [];
  const available = [...ITR_WALA_DIFFERENTIAL_SCENARIOS, ...generated];
  const scenarios = options.scenarioId
    ? available.filter((scenario) => scenario.id === options.scenarioId)
    : available;
  if (scenarios.length === 0) {
    throw new Error(`No itr-wala differential scenario named ${options.scenarioId}`);
  }
  if (generated.length > 0) {
    console.log(
      `Generated ${generated.length} seeded overlap fuzz scenario(s), seed ${options.fuzzSeed}.`,
    );
  }

  const runner = createItrWalaRunner(pin, workspaceRoot, {
    pythonCommand: options.pythonCommand,
  });
  interface ResultWithInvariants extends ScenarioResult {
    invariantViolations: ReturnType<typeof checkDifferentialInvariants>['violations'];
  }
  const results: ResultWithInvariants[] = [];
  let invariantFailures = 0;
  for (const scenario of scenarios) {
    const ours = runTaxSuiteScenario(scenario);
    const reference = await runner.run(scenario.referenceInput);
    const result = compareScenario(scenarioWithReferenceInput(scenario), ours, reference);
    const invariantResult = checkDifferentialInvariants(ours);
    const resultWithInvariants: ResultWithInvariants = {
      ...result,
      invariantViolations: invariantResult.violations,
    };
    results.push(resultWithInvariants);
    const status = invariantResult.violations.length > 0 ? 'INVARIANT_FAIL' : result.status;
    console.log(`${status.padEnd(12)} ${result.id} — ${result.description}`);
    for (const mismatch of result.mismatches) {
      console.log(
        `      ${mismatch.field}: TaxSuite ${mismatch.ours}; itr-wala ${mismatch.reference}`,
      );
    }
    for (const expected of result.expectedMismatches) {
      console.log(
        `      expected ${expected.field}: TaxSuite ${expected.ours}; itr-wala ${expected.reference} — ${expected.reason}`,
      );
    }
    for (const violation of invariantResult.violations) {
      invariantFailures += 1;
      console.log(`      INVARIANT ${violation.invariantCode}: ${violation.message}`);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    evidenceKind: 'ENGINEERING_DIFFERENTIAL_NOT_GOLDEN_TRUTH',
    reference: {
      id: pin.id,
      repository: pin.repository,
      commit: pin.commit,
      license: pin.license,
      attribution: pin.attribution,
    },
    fuzz: generated.length > 0 ? { count: generated.length, seed: options.fuzzSeed } : null,
    scenarios: results,
  };
  await mkdir(path.dirname(options.reportPath), { recursive: true });
  await writeFile(options.reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Report: ${options.reportPath}`);

  const differences = results.filter((result) => result.status === 'DIFF').length;
  if (differences > 0) {
    console.error(`${differences} scenario(s) differ. Adjudicate against primary law before use.`);
    process.exitCode = 1;
  }
  if (invariantFailures > 0) {
    console.error(
      `${invariantFailures} invariant violation(s) found. The engine output is structurally inconsistent.`,
    );
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
