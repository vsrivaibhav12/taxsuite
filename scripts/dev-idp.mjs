#!/usr/bin/env node
/**
 * Development-only OpenID provider. See docs/DEV_AUTH.md.
 *
 *   DEV_IDP_ENABLED=true node scripts/dev-idp.mjs
 *
 * Refuses to start with NODE_ENV=production or without the explicit flag.
 * Binds 127.0.0.1 only. Signs ID tokens with an ephemeral key generated at
 * startup, so restarting the provider invalidates tokens but not server-side
 * sessions already issued by the API.
 */
import { createDevIdp, DEFAULT_DEV_REDIRECT_URIS } from './lib/dev-idp.mjs';

function redirectUrisFromEnv() {
  const raw = process.env.DEV_IDP_REDIRECT_URIS;
  if (!raw) return [...DEFAULT_DEV_REDIRECT_URIS];
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('dev-idp: refusing to start with NODE_ENV=production');
    process.exit(1);
  }
  if (process.env.DEV_IDP_ENABLED !== 'true') {
    console.error('dev-idp: set DEV_IDP_ENABLED=true to start the development provider');
    process.exit(1);
  }

  const port = Number(process.env.DEV_IDP_PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`dev-idp: DEV_IDP_PORT must be a TCP port, got ${process.env.DEV_IDP_PORT}`);
    process.exit(1);
  }

  const idp = createDevIdp({
    host: '127.0.0.1',
    port,
    clientId: process.env.DEV_IDP_CLIENT_ID ?? 'taxsuite-web',
    redirectUris: redirectUrisFromEnv(),
  });
  const { issuer } = await idp.listen();

  console.warn(
    'dev-idp: DEVELOPMENT PROVIDER ONLY. Synthetic accounts, ephemeral keys, loopback binding.',
  );
  console.log(`dev-idp listening at ${issuer}`);
  console.log(`dev-idp client_id: ${idp.clientId}`);
  console.log(`dev-idp redirect allowlist: ${idp.redirectUris.join(', ')}`);
  console.log('dev-idp accounts:');
  for (const account of idp.accounts) {
    console.log(
      `  ${account.key.padEnd(22)} ${account.role.padEnd(14)} amr=${account.amr.join('+')}`,
    );
  }

  const shutdown = () => {
    idp.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
