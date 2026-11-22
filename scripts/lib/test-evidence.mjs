/**
 * Shared test-evidence floors for `pnpm verify` and hosted CI. Turbo may replay
 * cached results, so evidence is parsed only from output produced by a forced
 * run; a deleted or thinned suite must fail both paths.
 */

/** Every workspace package with a test suite must report a summary line. */
export const REQUIRED_TEST_PACKAGES = [
  'api',
  'application',
  'database',
  'document-ingestion',
  'qa-fixtures',
  'security',
  'storage',
  'tax-engine',
  'tax-rules',
  'validation',
  'web',
  'worker',
];
export const MIN_TOTAL_TESTS = 300;
export const MIN_DATABASE_TESTS = 15;

function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

export function analyzeTestEvidence(rawOutput) {
  const output = stripAnsi(rawOutput);
  const summaries = new Map();
  const cacheHits = [];
  let executedTestTasks = 0;
  let tasksSummary = null;

  for (const line of output.split('\n')) {
    if (/:test:/.test(line) && /cache hit/i.test(line)) cacheHits.push(line.trim());
    if (/:test:/.test(line) && /(cache bypass|force executing|executing)/.test(line)) {
      executedTestTasks += 1;
    }
    const tests = line.match(
      /@taxsuite\/([a-z-]+):test:\s+Tests\s+(\d+) passed(?:\s+\|\s+(\d+) skipped)?/,
    );
    if (tests) {
      summaries.set(tests[1], {
        passed: Number(tests[2]),
        skipped: tests[3] === undefined ? 0 : Number(tests[3]),
      });
    }
    const tasks = line.match(/Tasks:\s+(\d+) successful,\s+(\d+) total/);
    if (tasks) tasksSummary = { successful: Number(tasks[1]), total: Number(tasks[2]) };
  }

  const problems = [];
  for (const pkg of REQUIRED_TEST_PACKAGES) {
    if (!summaries.has(pkg)) {
      problems.push(`@taxsuite/${pkg}: no executed test summary was found`);
    }
  }
  const database = summaries.get('database');
  if (database && (database.skipped > 0 || database.passed < MIN_DATABASE_TESTS)) {
    problems.push(
      `@taxsuite/database: expected at least ${MIN_DATABASE_TESTS} executed tests and no skips, got ${database.passed} passed / ${database.skipped} skipped`,
    );
  }
  const totalPassed = [...summaries.values()].reduce((sum, item) => sum + item.passed, 0);
  const totalSkipped = [...summaries.values()].reduce((sum, item) => sum + item.skipped, 0);
  if (totalPassed < MIN_TOTAL_TESTS) {
    problems.push(`only ${totalPassed} tests executed; expected at least ${MIN_TOTAL_TESTS}`);
  }
  if (cacheHits.length > 0) {
    problems.push(`test results came from Turbo cache: ${cacheHits[0]}`);
  }
  if (executedTestTasks === 0) {
    problems.push('no test task reported fresh execution');
  }
  if (!tasksSummary) {
    problems.push('no Turbo task summary was found');
  }

  return { summaries, problems, totalPassed, totalSkipped, tasksSummary, executedTestTasks };
}

/** Prints the evidence or the failures. Returns true when every floor passed. */
export function reportTestEvidence(analysis) {
  if (analysis.problems.length > 0) {
    for (const problem of analysis.problems) console.error(`Verification evidence: ${problem}`);
    return false;
  }

  console.log('\nVerification test evidence:');
  for (const pkg of REQUIRED_TEST_PACKAGES) {
    const summary = analysis.summaries.get(pkg);
    console.log(`  @taxsuite/${pkg}: ${summary.passed} passed, ${summary.skipped} skipped`);
  }
  console.log(`  total: ${analysis.totalPassed} passed, ${analysis.totalSkipped} skipped`);
  console.log(
    `  turbo: ${analysis.tasksSummary.successful}/${analysis.tasksSummary.total} tasks successful, ${analysis.executedTestTasks} test task(s) freshly executed`,
  );
  return true;
}
