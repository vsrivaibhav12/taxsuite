import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { validateRuleMetadata, type RuleMetadata } from '../src/rule-metadata.js';
import { validateRuleRelease, type RuleRelease } from '../src/release-validation.js';
import {
  buildCodeReleaseLock,
  checkCodeReleaseLock,
  type CodeReleaseLock,
} from '../src/code-release-lock.js';

interface LockEntry {
  rule_sha256: string;
  rule_release_id: string;
  status: 'RELEASED' | 'SUPERSEDED';
}

interface LockFile {
  version: 1;
  rules: Record<string, LockEntry>;
}

interface ReleaseLockEntry {
  release_sha256: string;
  release_code: string;
  status: RuleRelease['status'];
  locked_at: string;
}

interface ReleaseLockFile {
  version: 1;
  releases: Record<string, ReleaseLockEntry>;
}

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = path.resolve(packageRoot, '../..');
const rulesDir = path.join(packageRoot, 'rules');
const releasesDir = path.join(packageRoot, 'releases');
const lockPath = path.join(rulesDir, 'release-lock.json');
const releaseLockPath = path.join(releasesDir, 'release-lock.json');
const sourceManifestPath = path.join(
  workspaceRoot,
  'knowledge-base/10_Source_Register/source_manifest.json',
);
const fixtureCasesDir = path.join(workspaceRoot, 'packages/qa-fixtures/cases');
const updateLock = process.argv.includes('--update-lock');
const updateReleaseLock = process.argv.includes('--update-release-lock');
const updateCodeLock = process.argv.includes('--update-code-lock');
const codeLockPath = path.join(releasesDir, 'code-release-lock.json');

const problems: string[] = [];
const parsedRules = new Map<string, { rule: RuleMetadata; sha256: string; file: string }>();
const parsedReleases = new Map<string, { release: RuleRelease; sha256: string; file: string }>();

async function main(): Promise<void> {
  const ruleFiles = (await listYamlFiles(rulesDir)).sort();

  for (const file of ruleFiles) {
    const raw = await readFile(file, 'utf8');
    let document: unknown;
    try {
      document = parse(raw);
    } catch (error) {
      problems.push(`${relative(file)}: invalid YAML: ${(error as Error).message}`);
      continue;
    }

    const issues = validateRuleMetadata(document);
    if (issues.length > 0) {
      for (const issue of issues) {
        problems.push(`${relative(file)}${issue.path}: ${issue.message}`);
      }
      continue;
    }

    const rule = document as RuleMetadata;
    const expectedName = `${rule.rule_id}.yml`;
    if (path.basename(file) !== expectedName) {
      problems.push(`${relative(file)}: file name must be ${expectedName}`);
    }
    if (parsedRules.has(rule.rule_id)) {
      problems.push(`${relative(file)}: duplicate rule_id ${rule.rule_id}`);
      continue;
    }
    parsedRules.set(rule.rule_id, {
      rule,
      sha256: createHash('sha256').update(normalise(raw)).digest('hex'),
      file,
    });
  }

  const releaseFiles = (await listYamlFiles(releasesDir)).sort();
  const manifest = await readSourceManifest();
  const archivedHashes = await hashArchivedSources(manifest);
  const approvedGoldenFixtureIds = await listApprovedFixtures();

  for (const file of releaseFiles) {
    const raw = await readFile(file, 'utf8');
    let document: unknown;
    try {
      document = parse(raw);
    } catch (error) {
      problems.push(`${relative(file)}: invalid YAML: ${(error as Error).message}`);
      continue;
    }

    const issues = validateRuleRelease(document, {
      ruleReleaseIds: Object.fromEntries(
        [...parsedRules.values()].map(({ rule }) => [rule.rule_id, rule.rule_release_id]),
      ),
      ruleStatuses: Object.fromEntries(
        [...parsedRules.values()].map(({ rule }) => [rule.rule_id, rule.status]),
      ),
      approvedGoldenFixtureIds,
      archivedSourceHashes: archivedHashes,
    });
    if (issues.length > 0) {
      for (const issue of issues) {
        problems.push(`${relative(file)}${issue.path}: ${issue.message}`);
      }
      continue;
    }

    const release = document as RuleRelease;
    const expectedName = `${release.release_code}.yml`;
    if (path.basename(file) !== expectedName) {
      problems.push(`${relative(file)}: file name must be ${expectedName}`);
    }
    if (parsedReleases.has(release.release_id)) {
      problems.push(`${relative(file)}: duplicate release_id ${release.release_id}`);
      continue;
    }
    parsedReleases.set(release.release_id, {
      release,
      sha256: createHash('sha256').update(normalise(raw)).digest('hex'),
      file,
    });
  }

  if (updateLock) {
    const lock: LockFile = {
      version: 1,
      rules: Object.fromEntries(
        [...parsedRules.values()]
          .filter(({ rule }) => rule.status === 'RELEASED' || rule.status === 'SUPERSEDED')
          .map(({ rule, sha256 }) => [
            rule.rule_id,
            {
              rule_sha256: sha256,
              rule_release_id: rule.rule_release_id,
              status: rule.status,
            } satisfies LockEntry,
          ]),
      ),
    };
    await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
    console.log(
      `Updated ${relative(lockPath)} with ${Object.keys(lock.rules).length} released rule(s).`,
    );
  } else {
    await checkLock();
  }

  if (updateReleaseLock) {
    const previous = await readReleaseLock();
    const now = new Date().toISOString();
    const releases: Record<string, ReleaseLockEntry> = {};
    for (const [releaseId, { release, sha256 }] of parsedReleases) {
      if (!['APPROVED', 'RELEASED', 'SUPERSEDED', 'WITHDRAWN'].includes(release.status)) continue;
      const existing = previous.releases[releaseId];
      if (existing && existing.release_sha256 !== sha256) {
        problems.push(
          `${relative(releaseLockPath)}: locked release ${releaseId} changed; releases are immutable (R7)`,
        );
        continue;
      }
      releases[releaseId] = {
        release_sha256: sha256,
        release_code: release.release_code,
        status: release.status,
        locked_at: existing?.locked_at ?? now,
      };
    }
    const lock: ReleaseLockFile = { version: 1, releases };
    await writeFile(releaseLockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
    console.log(
      `Updated ${relative(releaseLockPath)} with ${Object.keys(lock.releases).length} release(s).`,
    );
  } else {
    await checkReleaseLock();
  }

  const previousCodeLock = await readCodeLock();
  if (updateCodeLock) {
    const built = buildCodeReleaseLock(previousCodeLock, new Date().toISOString());
    problems.push(...built.problems);
    if (built.problems.length === 0) {
      await writeFile(
        codeLockPath,
        `${JSON.stringify(built.lock, null, 2)}
`,
        'utf8',
      );
      console.log(
        `Updated ${relative(codeLockPath)} with ${Object.keys(built.lock.releases).length} in-code release(s).`,
      );
    }
  } else {
    problems.push(
      ...checkCodeReleaseLock(previousCodeLock).map((p) => `${relative(codeLockPath)}: ${p}`),
    );
  }

  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(problem);
    }
    console.error(`\n${problems.length} rule and release problem(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(
    ruleFiles.length === 0
      ? `No rule metadata files present in ${relative(rulesDir)}; schema enforced by tests.`
      : `Validated ${ruleFiles.length} rule metadata file(s).`,
  );
  console.log(`Validated the in-code release lock (${relative(codeLockPath)}).`);
  console.log(
    releaseFiles.length === 0
      ? `No releases present in ${relative(releasesDir)}; the engine cannot resolve a live release.`
      : `Validated ${releaseFiles.length} rule release file(s).`,
  );
}

async function readCodeLock(): Promise<CodeReleaseLock> {
  try {
    return JSON.parse(await readFile(codeLockPath, 'utf8')) as CodeReleaseLock;
  } catch {
    return { version: 1, releases: {} };
  }
}

async function readSourceManifest(): Promise<{
  sources: Array<{ id: string; download_path?: string }>;
}> {
  const raw = await readFile(sourceManifestPath, 'utf8');
  return JSON.parse(raw) as { sources: Array<{ id: string; download_path?: string }> };
}

async function hashArchivedSources(manifest: {
  sources: Array<{ id: string; download_path?: string }>;
}): Promise<Record<string, string | null>> {
  const hashes: Record<string, string | null> = {};
  for (const source of manifest.sources) {
    if (!source.download_path) {
      hashes[source.id] = null;
      continue;
    }
    const file = path.join(workspaceRoot, 'knowledge-base', source.download_path);
    try {
      const bytes = await readFile(file);
      hashes[source.id] = createHash('sha256').update(bytes).digest('hex');
    } catch {
      hashes[source.id] = null;
    }
  }
  return hashes;
}

async function listApprovedFixtures(): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(fixtureCasesDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const approved: string[] = [];
  for (const entry of entries.filter((candidate) => candidate.isDirectory())) {
    const manifestFile = path.join(fixtureCasesDir, entry.name, 'manifest.yml');
    try {
      const document = parse(await readFile(manifestFile, 'utf8')) as {
        fixture_id?: string;
        status?: string;
      };
      // The fixture contract's final acceptance state is APPROVED; only such a
      // fixture may satisfy the R9 requirement of a released bundle.
      if (document.status === 'APPROVED') {
        approved.push(document.fixture_id ?? entry.name);
      }
    } catch {
      continue;
    }
  }
  return approved;
}

async function listYamlFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => path.join(directory, entry.name));
}

async function checkLock(): Promise<void> {
  let lock: LockFile;
  try {
    lock = JSON.parse(await readFile(lockPath, 'utf8')) as LockFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      lock = { version: 1, rules: {} };
    } else {
      problems.push(`${relative(lockPath)}: ${(error as Error).message}`);
      return;
    }
  }

  for (const [ruleId, entry] of Object.entries(lock.rules)) {
    const parsed = parsedRules.get(ruleId);
    if (!parsed) {
      problems.push(`${relative(lockPath)}: locked rule ${ruleId} has no rule file`);
      continue;
    }
    if (parsed.rule.status !== 'RELEASED' && parsed.rule.status !== 'SUPERSEDED') {
      problems.push(
        `${relative(parsed.file)}: rule is ${parsed.rule.status} but locked as ${entry.status}; issue a new release`,
      );
      continue;
    }
    if (parsed.sha256 !== entry.rule_sha256) {
      problems.push(
        `${relative(parsed.file)}: released rule content changed; issue a new rule release and rerun lock:rules`,
      );
    }
    if (parsed.rule.rule_release_id !== entry.rule_release_id) {
      problems.push(
        `${relative(parsed.file)}: rule_release_id differs from the locked release ${entry.rule_release_id}`,
      );
    }
  }

  for (const { rule, file } of parsedRules.values()) {
    if (
      (rule.status === 'RELEASED' || rule.status === 'SUPERSEDED') &&
      !(rule.rule_id in lock.rules)
    ) {
      problems.push(`${relative(file)}: released rule is not in release-lock.json; run lock:rules`);
    }
  }
}

async function checkReleaseLock(): Promise<void> {
  const lock = await readReleaseLock({ tolerateMissing: true });
  for (const [releaseId, entry] of Object.entries(lock.releases)) {
    const parsed = parsedReleases.get(releaseId);
    if (!parsed) {
      problems.push(
        `${relative(releaseLockPath)}: locked release ${releaseId} has no release file; withdraw or restore it`,
      );
      continue;
    }
    if (parsed.sha256 !== entry.release_sha256) {
      problems.push(
        `${relative(parsed.file)}: release content changed after it was locked; releases are immutable (R7)`,
      );
    }
    if (entry.status === 'RELEASED' && parsed.release.status === 'DRAFT') {
      problems.push(
        `${relative(parsed.file)}: a released bundle cannot return to DRAFT; create a new release`,
      );
    }
  }

  for (const [releaseId, { release, file }] of parsedReleases) {
    if (
      ['APPROVED', 'RELEASED', 'SUPERSEDED', 'WITHDRAWN'].includes(release.status) &&
      !(releaseId in lock.releases)
    ) {
      problems.push(
        `${relative(file)}: ${release.status} release is not in release-lock.json; run lock:releases`,
      );
    }
  }
}

async function readReleaseLock(
  options: { tolerateMissing?: boolean } = {},
): Promise<ReleaseLockFile> {
  try {
    return JSON.parse(await readFile(releaseLockPath, 'utf8')) as ReleaseLockFile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && options.tolerateMissing) {
      return { version: 1, releases: {} };
    }
    throw error;
  }
}

/** Line endings and trailing whitespace must not change a content hash. */
function normalise(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
}

function relative(file: string): string {
  return path.relative(packageRoot, file).replaceAll(path.sep, '/');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
