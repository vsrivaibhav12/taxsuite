import { safeReturnTo } from '../../lib/return-to';

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const returnTo = safeReturnTo(first(params.returnTo));
  const error = first(params.error);
  const expired = first(params.expired);
  const loggedOut = first(params.loggedOut);
  const loginHref = `/api/v1/auth/login?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <main id="main-content" className="shell">
      <p className="eyebrow">SVMD TaxSuite</p>
      <h1>Sign in</h1>

      {error && (
        <p className="problem" role="alert">
          {error === 'access_denied'
            ? 'Sign-in was cancelled at the identity provider. No session was created.'
            : 'Sign-in could not be completed. Please try again.'}
        </p>
      )}

      {expired && (
        <p className="notice" role="status">
          Your session has expired or was revoked. Sign in again to continue.
        </p>
      )}

      {loggedOut && (
        <p className="notice" role="status">
          You have signed out.
        </p>
      )}

      <p className="lede">
        Access is limited to firm members and is verified by the configured OpenID Connect provider.
        This page never stores credentials or session tokens in browser storage.
      </p>

      <p>
        <a className="primary button-link" href={loginHref}>
          Sign in with the firm identity provider
        </a>
      </p>

      <p className="lede">
        After sign-in you will return to <code>{returnTo}</code>. Reviewer, partner and
        administrator roles require multi-factor authentication.
      </p>
    </main>
  );
}
