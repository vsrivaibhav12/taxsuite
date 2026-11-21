import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CaseIntakeError, importGoldenCase } from '../src/case-intake.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function usage(): never {
  console.error(
    [
      'Usage: pnpm import:case -- --id GOLD-AY2026-ITR-1-001 --from <quarantine-dir>',
      '  --period-code AY2026-27 --class INDIVIDUAL_RESIDENT',
      '  --permission-ref <restricted-ref> --mapping-ref <restricted-ref>',
      '  --confirmed-by <reviewer> [--confirmed-at <ISO-8601 UTC>]',
      '  [--framework ACT_1961] [--form ITR-1] [--input input.json] [--cases-root <dir>]',
    ].join('\n'),
  );
  process.exit(1);
}

function readFlags(argv: string[]): Map<string, string> {
  const flags = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument?.startsWith('--')) {
      usage();
    }
    const [name, inline] = argument.slice(2).split('=', 2);
    const value = inline ?? argv[index + 1];
    if (!name || !value || (inline === undefined && value.startsWith('--'))) {
      usage();
    }
    flags.set(name, value);
    if (inline === undefined) index += 1;
  }
  return flags;
}

function required(flags: Map<string, string>, name: string): string {
  const value = flags.get(name);
  if (!value) usage();
  return value;
}

async function main(): Promise<void> {
  const flags = readFlags(process.argv.slice(2));
  const framework = flags.get('framework') ?? 'ACT_1961';
  if (framework !== 'ACT_1961' && framework !== 'ACT_2025') usage();

  const form = flags.get('form') ?? 'ITR-1';
  if (!['ITR-1', 'ITR-2', 'ITR-3', 'ITR-4'].includes(form)) usage();

  const result = await importGoldenCase({
    fixtureId: required(flags, 'id'),
    framework,
    periodCode: required(flags, 'period-code'),
    itrForm: form as 'ITR-1' | 'ITR-2' | 'ITR-3' | 'ITR-4',
    assesseeClassification: required(flags, 'class'),
    sourceDir: required(flags, 'from'),
    casesRoot: flags.get('cases-root') ?? path.join(packageRoot, 'cases'),
    inputFile: flags.get('input'),
    attestation: {
      sourceListRef: required(flags, 'permission-ref'),
      mappingRef: required(flags, 'mapping-ref'),
      confirmedBy: required(flags, 'confirmed-by'),
      confirmedAt: flags.get('confirmed-at') ?? new Date().toISOString(),
    },
  });

  console.log(`Imported ${result.caseDir}`);
  console.log(`Manifest: ${result.manifestPath}`);
  for (const file of result.files) {
    console.log(`  ${file.ref}  ${file.sha256}`);
  }
  for (const warning of result.warnings) {
    console.warn(`Warning: ${warning}`);
  }
  console.log(
    'Next: add input/releases, then run pnpm validate:fixtures. Expected results require CA review.',
  );
}

main().catch((error: unknown) => {
  if (error instanceof CaseIntakeError) {
    console.error(`${error.code}: ${error.message}`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
