import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { validateRuleMetadata, type RuleMetadata } from '../src/rule-metadata.js';

interface LockEntry {
  rule_sha256: string;
  rule_release_id: string;
  status: 'RELEASED' | 'SUPERSEDED';
}

interface LockFile {
  version: 1;
  rules: Record<string, LockEntry>;
}

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rulesDir = path.join(packageRoot, 'rules');
const lockPath = path.join(rulesDir, 'release-lock.json');
const updateLock = process.argv.includes('--update-lock');

const problems: string[] = [];
const parsedRules = new Map<string, { rule: RuleMetadata; sha256: string; file: string }>();

async function main(): Promise<void> {
  const ruleFiles = (await listRuleFiles(rulesDir)).sort();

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
      sha256: createHash('sha256').update(raw, 'utf8').digest('hex'),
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

  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(problem);
    }
    console.error(`\n${problems.length} rule metadata problem(s).`);
    process.exitCode = 1;
    return;
  }

  console.log(
    ruleFiles.length === 0
      ? `No rule metadata files present in ${relative(rulesDir)}; schema enforced by tests.`
      : `Validated ${ruleFiles.length} rule metadata file(s).`,
  );
}

async function listRuleFiles(directory: string): Promise<string[]> {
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

function relative(file: string): string {
  return path.relative(packageRoot, file).replaceAll(path.sep, '/');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
