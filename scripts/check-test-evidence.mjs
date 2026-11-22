#!/usr/bin/env node
/**
 * Applies the shared test-evidence floors to a captured `pnpm test --force`
 * log. Hosted CI runs this after the test step so a deleted or thinned suite
 * cannot pass by keeping the build green.
 *
 *   node scripts/check-test-evidence.mjs <test-output.log>
 */
import { readFileSync } from 'node:fs';
import { analyzeTestEvidence, reportTestEvidence } from './lib/test-evidence.mjs';

const logPath = process.argv[2];
if (!logPath) {
  console.error('usage: node scripts/check-test-evidence.mjs <test-output.log>');
  process.exit(2);
}

if (!reportTestEvidence(analyzeTestEvidence(readFileSync(logPath, 'utf8')))) {
  process.exit(1);
}
