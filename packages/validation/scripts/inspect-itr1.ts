import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CANDIDATE_ITR1_SCHEMA_V1_1, Draft04StructuralValidator, sha256Hex } from '../src/index';

async function main(): Promise<void> {
  const schemaPath = path.resolve(
    process.cwd(),
    '../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1',
    CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName,
  );

  const bytes = await readFile(schemaPath);
  const actual = sha256Hex(bytes);
  if (actual !== CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256) {
    console.error(
      `Hash mismatch for ${CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName}: ${actual} != ${CANDIDATE_ITR1_SCHEMA_V1_1.schemaSha256}`,
    );
    process.exitCode = 1;
    return;
  }

  const parsed = JSON.parse(bytes.toString('utf8')) as {
    $schema?: string;
    definitions?: Record<string, unknown>;
  };
  console.log(
    JSON.stringify(
      {
        file: CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName,
        bytes: bytes.length,
        sha256: actual,
        declaredSchema: parsed.$schema,
        definitions: Object.keys(parsed.definitions ?? {}).length,
        approvalStatus: CANDIDATE_ITR1_SCHEMA_V1_1.approvalStatus,
        releaseDate: CANDIDATE_ITR1_SCHEMA_V1_1.releaseDate,
      },
      null,
      2,
    ),
  );

  const validator = new Draft04StructuralValidator(
    { pin: CANDIDATE_ITR1_SCHEMA_V1_1, schemaBytes: bytes },
    { allowCandidate: true },
  );

  const result = validator.validate({ ITR: {} });
  console.log(
    JSON.stringify(
      {
        probe: '({ ITR: {} })',
        passed: result.passed,
        issueCount: result.issues.length,
        firstIssues: result.issues.slice(0, 5),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
