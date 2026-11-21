import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

const MIGRATION_LOCK_KEY = 727001001;

export interface MigrationFile {
  version: string;
  filePath: string;
  sql: string;
  checksum: string;
}

export interface MigrationReport {
  discovered: number;
  applied: number;
}

export async function discoverMigrations(migrationsDir: string): Promise<MigrationFile[]> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && /^\d+.*\.sql$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return Promise.all(
    files.map(async (name) => {
      const filePath = path.join(migrationsDir, name);
      const sql = await readFile(filePath, 'utf8');
      return {
        version: name.replace(/\.sql$/i, ''),
        filePath,
        sql,
        checksum: createHash('sha256').update(sql, 'utf8').digest('hex'),
      };
    }),
  );
}

/**
 * Applies pending SQL migrations in filename order, one transaction per file.
 * Applied files are checksum-locked: editing an applied migration is an error,
 * because released migrations must remain immutable.
 */
export async function runMigrations(
  pool: Pool,
  migrationsDir: string,
  log: (message: string) => void = console.log,
): Promise<MigrationReport> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    text PRIMARY KEY,
        checksum   text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      const migrations = await discoverMigrations(migrationsDir);
      if (migrations.length === 0) {
        throw new Error(`No SQL migrations found in ${migrationsDir}`);
      }

      const { rows } = await client.query<{ version: string; checksum: string }>(
        'SELECT version, checksum FROM schema_migrations',
      );
      const applied = new Map(rows.map((row) => [row.version, row.checksum]));
      const pending = migrations.filter((migration) => !applied.has(migration.version));

      for (const migration of migrations) {
        const recorded = applied.get(migration.version);
        if (recorded && recorded !== migration.checksum) {
          throw new Error(
            `Migration ${migration.version} was modified after it was applied. ` +
              'Released migrations are immutable; add a new migration instead.',
          );
        }
      }

      for (const migration of pending) {
        log(`Applying ${migration.version}`);
        await client.query('BEGIN');
        try {
          await client.query(migration.sql);
          await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
            migration.version,
            migration.checksum,
          ]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw new Error(
            `Migration ${migration.version} failed: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          );
        }
      }

      return { discovered: migrations.length, applied: pending.length };
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

function migrationsDirectory(): string {
  return process.env.MIGRATIONS_DIR ?? path.resolve(__dirname, '..', '..', '..', 'database');
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_MIGRATION_URL;
  if (!connectionString) {
    throw new Error(
      'DATABASE_MIGRATION_URL is not set. Migrations run only as the database ' +
        'administration role; the API and worker never fall back to it.',
    );
  }
  const pool = new Pool({ connectionString, max: 4, application_name: 'taxsuite-migrator' });
  try {
    const report = await runMigrations(pool, migrationsDirectory());
    console.log(
      `Migrations complete: ${report.applied} applied, ${report.discovered} discovered.`,
    );
  } finally {
    await pool.end();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === __filename;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
