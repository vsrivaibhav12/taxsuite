/**
 * Database-backed suites may only skip when the operator says so explicitly.
 * CI never skips: a missing DATABASE_APP_URL is a configuration failure.
 */
export function requireAppDatabaseUrl(suiteName: string): string | null {
  const connectionString = process.env.DATABASE_APP_URL;
  if (connectionString) return connectionString;

  if (process.env.CI === 'true') {
    throw new Error(
      `[${suiteName}] DATABASE_APP_URL is required when CI=true; ` +
        'database integration tests may not be skipped in CI.',
    );
  }

  if (process.env.SKIP_DB_INTEGRATION_TESTS !== 'true') {
    throw new Error(
      `[${suiteName}] DATABASE_APP_URL is not set. Provide a restricted application ` +
        'connection, or set SKIP_DB_INTEGRATION_TESTS=true for an intentional local skip.',
    );
  }

  console.warn(
    `[${suiteName}] SKIPPING database integration tests: DATABASE_APP_URL is not set ` +
      'and SKIP_DB_INTEGRATION_TESTS=true.',
  );
  return null;
}
