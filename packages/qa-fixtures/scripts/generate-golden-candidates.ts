import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateGoldenCandidates } from '../src/reference/golden-candidates.js';
import { loadItrWalaPin } from '../src/reference/itr-wala.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface Options {
  casesRoot: string;
  count: number;
  startNumber: number;
}

function usage(): never {
  console.error(
    [
      'Usage: pnpm generate:golden-candidates -- [--count <n>] [--start <n>] [--cases-root <dir>]',
      '',
      'Creates DRAFT engineering golden-case candidates from synthetic differential scenarios.',
      'It never creates expected results or owner sign-off.',
    ].join('\n'),
  );
  process.exit(1);
}

function readOptions(argv: string[]): Options {
  const options: Options = {
    casesRoot: path.join(packageRoot, 'cases'),
    count: 10,
    startNumber: 2,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--') continue;
    if (argument === '--count' || argument === '--start' || argument === '--cases-root') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) usage();
      if (argument === '--count') options.count = Number(value);
      if (argument === '--start') options.startNumber = Number(value);
      if (argument === '--cases-root') options.casesRoot = path.resolve(value);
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
  const created = await generateGoldenCandidates({
    casesRoot: options.casesRoot,
    count: options.count,
    startNumber: options.startNumber,
    reference: {
      repository: pin.repository,
      commit: pin.commit,
      license: pin.license,
    },
  });

  for (const candidate of created) {
    console.log(`${candidate.fixtureId}  ${candidate.scenarioId}`);
    console.log(`  ${candidate.manifestPath}`);
  }
  console.log(
    'Created DRAFT candidates only; owner review and expected results are still required.',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
