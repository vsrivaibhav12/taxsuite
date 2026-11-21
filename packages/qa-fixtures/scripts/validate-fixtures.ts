import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import {
  findPanLikeValues,
  isSafeRelativePath,
  validateFixtureManifest,
  type GoldenFixtureManifest,
} from '../src/fixture-manifest.js';

interface ReferencedFile {
  label: string;
  relativePath: string;
  sha256: string;
}

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const casesRoot = path.join(packageRoot, 'cases');
const INITIAL_TARGET = 25;
const TEXT_EXTENSIONS = new Set([
  '.json',
  '.jsonl',
  '.csv',
  '.tsv',
  '.txt',
  '.yml',
  '.yaml',
  '.xml',
]);

const problems: string[] = [];
const fixtureIds = new Set<string>();
const byForm = new Map<string, number>();
const byStatus = new Map<string, number>();
let manifestCount = 0;

async function main(): Promise<void> {
  const caseDirectories = await listCaseDirectories(casesRoot);

  for (const directory of caseDirectories) {
    const caseDir = path.join(casesRoot, directory);
    const manifestPath = path.join(caseDir, 'manifest.yml');
    let raw: string;
    try {
      raw = await readFile(manifestPath, 'utf8');
    } catch {
      problems.push(`${relative(manifestPath)}: missing manifest.yml`);
      continue;
    }

    scanForPan(relative(manifestPath), raw);

    let document: unknown;
    try {
      document = parse(raw);
    } catch (error) {
      problems.push(`${relative(manifestPath)}: invalid YAML: ${(error as Error).message}`);
      continue;
    }

    const issues = validateFixtureManifest(document);
    if (issues.length > 0) {
      for (const issue of issues) {
        problems.push(`${relative(manifestPath)}${issue.path}: ${issue.message}`);
      }
      continue;
    }

    const manifest = document as GoldenFixtureManifest;
    manifestCount += 1;
    if (manifest.fixture_id !== directory) {
      problems.push(`${relative(manifestPath)}: directory must be named ${manifest.fixture_id}`);
    }
    if (fixtureIds.has(manifest.fixture_id)) {
      problems.push(`${relative(manifestPath)}: duplicate fixture_id ${manifest.fixture_id}`);
    }
    fixtureIds.add(manifest.fixture_id);
    byForm.set(manifest.itr_form, (byForm.get(manifest.itr_form) ?? 0) + 1);
    byStatus.set(manifest.status, (byStatus.get(manifest.status) ?? 0) + 1);

    for (const reference of referencedFiles(manifest)) {
      await verifyReference(manifestPath, caseDir, reference);
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(problem);
    }
    console.error(`\n${problems.length} golden fixture problem(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(
    manifestCount === 0
      ? `No golden fixtures present in ${relative(casesRoot)}; registry schema enforced by tests.`
      : `Validated ${manifestCount} golden fixture manifest(s).`,
  );
  console.log(`Coverage: ${manifestCount}/${INITIAL_TARGET} initial target`);
  console.log(`By form: ${formatCounts(byForm)}`);
  console.log(`By status: ${formatCounts(byStatus)}`);
}

async function listCaseDirectories(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function referencedFiles(manifest: GoldenFixtureManifest): ReferencedFile[] {
  const files: ReferencedFile[] = manifest.sources.map((source, index) => ({
    label: `sources[${index}]`,
    relativePath: source.ref,
    sha256: source.sha256,
  }));

  if (manifest.input.path !== null && manifest.input.sha256 !== null) {
    files.push({
      label: 'input',
      relativePath: manifest.input.path,
      sha256: manifest.input.sha256,
    });
  }
  if (
    manifest.expected.computation_path !== null &&
    manifest.expected.computation_sha256 !== null
  ) {
    files.push({
      label: 'expected.computation',
      relativePath: manifest.expected.computation_path,
      sha256: manifest.expected.computation_sha256,
    });
  }
  if (manifest.expected.itr_json_path !== null && manifest.expected.itr_json_sha256 !== null) {
    files.push({
      label: 'expected.itr_json',
      relativePath: manifest.expected.itr_json_path,
      sha256: manifest.expected.itr_json_sha256,
    });
  }

  return files;
}

async function verifyReference(
  manifestPath: string,
  caseDir: string,
  reference: ReferencedFile,
): Promise<void> {
  if (!isSafeRelativePath(reference.relativePath)) {
    problems.push(
      `${relative(manifestPath)}: ${reference.label} path must be relative and stay inside the case directory`,
    );
    return;
  }

  const resolved = path.resolve(caseDir, reference.relativePath);
  if (!resolved.startsWith(`${caseDir}${path.sep}`)) {
    problems.push(`${relative(manifestPath)}: ${reference.label} path escapes the case directory`);
    return;
  }

  let content: Buffer;
  try {
    content = await readFile(resolved);
  } catch {
    problems.push(
      `${relative(manifestPath)}: ${reference.label} file not found at ${reference.relativePath}`,
    );
    return;
  }

  const digest = createHash('sha256').update(content).digest('hex');
  if (digest !== reference.sha256) {
    problems.push(
      `${relative(manifestPath)}: ${reference.label} sha256 does not match ${reference.relativePath}`,
    );
  }

  if (TEXT_EXTENSIONS.has(path.extname(resolved).toLowerCase())) {
    scanForPan(`${reference.label} (${reference.relativePath})`, content.toString('utf8'));
  }
}

function scanForPan(label: string, text: string): void {
  if (findPanLikeValues(text).length > 0) {
    problems.push(`${label}: PAN-like value detected; remove or tokenise it before committing`);
  }
}

function formatCounts(counts: Map<string, number>): string {
  if (counts.size === 0) {
    return 'none';
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, count]) => `${key}=${count}`)
    .join(', ');
}

function relative(file: string): string {
  return path.relative(packageRoot, file).replaceAll(path.sep, '/');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
