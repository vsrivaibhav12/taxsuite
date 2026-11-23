#!/usr/bin/env node
// Validates genuine, client-authorised source files against the import framework.
//   node scripts/validate-import-samples.mjs --dir import-samples [--out import-validation-reports]
// <dir>/samples.manifest.json lists each file (see docs/IMPORT_VALIDATION_FRAMEWORK.md).
// The report holds hashes, sizes, formats, structure and counts only, never values.
// Real client files live in a git-ignored folder and must never be committed.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const distEntry = resolve(root, 'packages/document-ingestion/dist/index.js');
if (!existsSync(distEntry)) {
  console.error('Build first: pnpm --filter @taxsuite/document-ingestion build');
  process.exit(2);
}
const { validateSample, SAMPLE_MANIFEST_SCHEMA, OFFICIAL_SOURCE_FORMATS } = require(distEntry);

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
}

const dir = resolve(arg('dir', 'import-samples'));
const out = resolve(arg('out', 'import-validation-reports'));
const manifestPath = resolve(dir, 'samples.manifest.json');
if (!existsSync(manifestPath)) {
  console.error(`No manifest at ${manifestPath}`);
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (manifest.schema !== SAMPLE_MANIFEST_SCHEMA || !Array.isArray(manifest.samples)) {
  console.error(`Manifest must declare schema "${SAMPLE_MANIFEST_SCHEMA}" and a samples array`);
  process.exit(2);
}

const reports = [];
for (const entry of manifest.samples) {
  const file = resolve(dir, entry.file);
  const inside = relative(dir, file);
  if (inside.startsWith('..') || isAbsolute(inside)) {
    reports.push({
      id: entry.id,
      outcome: 'BLOCKED',
      blockers: ['File path escapes the sample folder'],
    });
    continue;
  }
  if (!existsSync(file)) {
    reports.push({ id: entry.id, outcome: 'BLOCKED', blockers: ['File not found'] });
    continue;
  }
  reports.push(await validateSample(entry, readFileSync(file)));
}

const summary = {
  schema: 'taxsuite.import-validation-report.v1',
  generatedOn: new Date().toISOString().slice(0, 10),
  node: process.version,
  officialFormatRegister: OFFICIAL_SOURCE_FORMATS.map((f) => ({
    sourceType: f.sourceType,
    format: f.format,
    status: f.status,
  })),
  reports,
};
mkdirSync(out, { recursive: true });
writeFileSync(
  resolve(out, 'import-validation-report.json'),
  `${JSON.stringify(summary, null, 2)}\n`,
);

const lines = [
  '# Import validation report',
  '',
  `Generated ${summary.generatedOn} on Node ${process.version}. Values are never reported; official compatibility is NOT claimed for any file.`,
  '',
  '| Sample | Source | Format | Origin | AY/TY | Retrieved | Utility/revision | Outcome | Records | Unread fields | PAN-shaped | SHA-256 |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...reports.map((r) =>
    [
      r.id,
      r.sourceType ?? '',
      r.detectedFormat ?? '',
      r.origin ?? '',
      r.assessmentYear ?? '',
      r.retrievedOn ?? '',
      [r.utilityVersion, r.portalFormatRevision].filter(Boolean).join(' / '),
      r.outcome + (r.blockers?.length ? ` (${r.blockers.join('; ')})` : ''),
      Object.entries(r.recordCounts ?? {})
        .map(([k, v]) => `${k}:${v}`)
        .join(' '),
      r.unreadFieldCount ?? '',
      r.plaintextPanShapedCount ?? 'n/a',
      r.sha256 ? r.sha256.slice(0, 16) : '',
    ]
      .join(' | ')
      .replace(/^/, '| ')
      .replace(/$/, ' |'),
  ),
  '',
];
writeFileSync(resolve(out, 'import-validation-report.md'), lines.join('\n'));
console.log(lines.join('\n'));
const failed = reports.some(
  (r) => r.outcome === 'BLOCKED' || r.outcome === 'REJECTED_BY_CONTRACT_ADAPTER',
);
process.exit(failed ? 1 : 0);
