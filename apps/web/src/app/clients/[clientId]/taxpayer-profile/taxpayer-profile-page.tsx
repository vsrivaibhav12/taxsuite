'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { components } from '@taxsuite/api-client';
import { TaxpayerProfileForm } from '../../../../components/taxpayer-profile-form';
import { apiFetch } from '../../../../lib/api';
import { problemText } from '../../../../lib/workbench';
import type { TaxpayerProfile } from '../../../../lib/case-intake';

type Client = components['schemas']['Client'];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Client-level taxpayer reference page. It is the destination of the case
 * workspace "missing taxpayer details" link; it records no period-specific
 * facts and confirms nothing.
 */
export function TaxpayerProfilePage({ clientId }: { clientId: string }) {
  const [client, setClient] = useState<Client | null>(null);
  const [profile, setProfile] = useState<TaxpayerProfile | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clientResponse, profileResponse] = await Promise.all([
        apiFetch(`/api/v1/clients/${clientId}`),
        apiFetch(`/api/v1/clients/${clientId}/taxpayer-profile`),
      ]);
      if (!clientResponse.ok) throw new Error(await problemText(clientResponse));
      if (!profileResponse.ok) throw new Error(await problemText(profileResponse));
      setClient((await clientResponse.json()) as Client);
      setProfile((await profileResponse.json()) as TaxpayerProfile);
      setEtag(profileResponse.headers.get('etag'));
    } catch (loadError) {
      setError(messageOf(loadError));
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  let body: ReactNode;
  if (loading) {
    body = (
      <p className="muted" role="status">
        Loading the taxpayer profile…
      </p>
    );
  } else if (error) {
    body = (
      <div className="wizard-subsection">
        <p className="problem" role="alert">
          {error}
        </p>
        <button type="button" className="link" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  } else {
    body = (
      <>
        {savedAt ? (
          <p className="state state-accepted" role="status">
            Taxpayer profile saved.
          </p>
        ) : null}
        <TaxpayerProfileForm
          key={`${clientId}:${etag ?? 'unrecorded'}:${formKey}`}
          clientId={clientId}
          profile={profile}
          etag={etag}
          showMeta
          onSaved={(saved, newEtag) => {
            setProfile(saved);
            setEtag(newEtag);
            setSavedAt(new Date().toISOString());
          }}
          onReload={() => {
            setFormKey((key) => key + 1);
            void load();
          }}
          actions={
            <a className="link" href="/">
              Back to dashboard
            </a>
          }
        />
      </>
    );
  }

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">SVMD &amp; Associates</p>
          <h1>Taxpayer profile</h1>
          <p className="lede">
            {client
              ? `${client.displayName} · ${client.clientKind}`
              : 'Client reference information'}
          </p>
        </div>
        <a href="/" className="link">
          Back to dashboard
        </a>
      </header>
      <section className="panel" aria-labelledby="profile-page-heading">
        <h2 id="profile-page-heading">Client-level reference information</h2>
        <p className="notice">
          This is shared across the client&apos;s cases and is not a period-specific tax fact.
          Verification fields are server-managed; this page creates no income item, fact or
          computation.
        </p>
        {body}
      </section>
    </main>
  );
}
