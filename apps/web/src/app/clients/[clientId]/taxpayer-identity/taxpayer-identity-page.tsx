'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../../lib/api';
import { problemText } from '../../../../lib/workbench';
import {
  ACCOUNT_TYPES,
  EMPLOYER_CATEGORY_LABELS,
  ITR_STATE_CODES,
  emptyBankRow,
  emptyIdentityForm,
  formFromIdentity,
  identityPayload,
  problemMessages,
  type IdentityForm,
} from '../../../../lib/taxpayer-identity';

type Client = components['schemas']['Client'];
type TaxpayerIdentity = components['schemas']['TaxpayerIdentity'];

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Return-preparation identity for one client. These values are stored encrypted
 * and are needed only to build an ITR draft. PAN, email and mobile are kept on
 * the client record and are not edited here.
 */
export function TaxpayerIdentityPage({ clientId }: { clientId: string }) {
  const [client, setClient] = useState<Client | null>(null);
  const [form, setForm] = useState<IdentityForm>(emptyIdentityForm());
  const [etag, setEtag] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [clientResponse, identityResponse] = await Promise.all([
        apiFetch(`/api/v1/clients/${clientId}`),
        apiFetch(`/api/v1/clients/${clientId}/taxpayer-identity`),
      ]);
      if (!clientResponse.ok) throw new Error(await problemText(clientResponse));
      if (!identityResponse.ok) throw new Error(await problemText(identityResponse));
      const body = (await identityResponse.json()) as TaxpayerIdentity;
      setClient((await clientResponse.json()) as Client);
      setForm(formFromIdentity(body.identity ?? null));
      setRecorded(body.recorded);
      setEtag(identityResponse.headers.get('etag'));
    } catch (error) {
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof IdentityForm>(key: K, value: IdentityForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const setBank = (index: number, patch: Partial<IdentityForm['bankAccounts'][number]>) =>
    setForm((current) => ({
      ...current,
      bankAccounts: current.bankAccounts.map((row, position) =>
        position === index ? { ...row, ...patch } : row,
      ),
    }));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrors([]);
    setSavedAt(null);
    try {
      const response = await apiFetch(`/api/v1/clients/${clientId}/taxpayer-identity`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'if-match': etag ?? '"unrecorded"' },
        body: JSON.stringify(identityPayload(form)),
      });
      if (!response.ok) {
        if (response.status === 412) {
          setErrors(['This identity changed in another session. Reload it before saving again.']);
        } else {
          const messages = problemMessages(await response.json().catch(() => null));
          setErrors(messages.length > 0 ? messages : [`Save failed with ${response.status}`]);
        }
        return;
      }
      const body = (await response.json()) as TaxpayerIdentity;
      setForm(formFromIdentity(body.identity ?? null));
      setRecorded(true);
      setEtag(response.headers.get('etag'));
      setSavedAt(new Date().toISOString());
    } catch (error) {
      setErrors([messageOf(error)]);
    } finally {
      setSaving(false);
    }
  }

  const text = (label: string, key: keyof Omit<IdentityForm, 'bankAccounts'>, hint?: string) => (
    <label className="field">
      <span>{label}</span>
      <input
        value={form[key]}
        onChange={(event) => set(key, event.target.value)}
        autoComplete="off"
      />
      {hint ? <small className="muted">{hint}</small> : null}
    </label>
  );

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">SVMD &amp; Associates</p>
          <h1>Return identity</h1>
          <p className="lede">
            {client ? `${client.displayName} · ${client.clientKind}` : 'Client return details'}
          </p>
        </div>
        <a href="/" className="link">
          Back to dashboard
        </a>
      </header>

      <p className="notice" role="note">
        Stored encrypted and used only to build an ITR draft. PAN, email and mobile are kept on the
        client record. Nothing here is a tax fact.
      </p>

      {loading ? (
        <p className="muted" role="status">
          Loading the identity…
        </p>
      ) : loadError ? (
        <div className="wizard-subsection">
          <p className="problem" role="alert">
            {loadError}
          </p>
          <button type="button" className="link" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : (
        <form className="panel" onSubmit={save} aria-label="Return identity">
          {savedAt ? (
            <p className="state state-accepted" role="status">
              Identity saved.
            </p>
          ) : null}
          {errors.length > 0 ? (
            <div className="problem" role="alert">
              {errors.map((message) => (
                <p key={message}>{message}</p>
              ))}
            </div>
          ) : null}
          {!recorded ? <p className="muted">No identity has been recorded yet.</p> : null}

          <fieldset>
            <legend>Name</legend>
            {text('First name', 'firstName')}
            {text('Middle name', 'middleName')}
            {text(
              'Surname or organisation name',
              'surnameOrOrgName',
              'Leave blank to use the client legal name.',
            )}
            {text("Father's name", 'fatherName')}
            {text('Date of birth', 'dateOfBirth', 'YYYY-MM-DD')}
            <label className="field">
              <span>Employer category</span>
              <select
                value={form.employerCategory}
                onChange={(event) => set('employerCategory', event.target.value)}
              >
                {EMPLOYER_CATEGORY_LABELS.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>

          <fieldset>
            <legend>Address</legend>
            {text('Flat / door / building no.', 'residenceNo')}
            {text('Premises name', 'residenceName')}
            {text('Road or street', 'roadOrStreet')}
            {text('Locality or area', 'localityOrArea')}
            {text('City, town or district', 'cityOrTownOrDistrict')}
            <label className="field">
              <span>State</span>
              <select
                value={form.stateCode}
                onChange={(event) => set('stateCode', event.target.value)}
              >
                <option value="">Select a state</option>
                {ITR_STATE_CODES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {text('PIN code', 'pinCode')}
            {text('Country code', 'countryCode', 'India is 91.')}
            {text('Mobile country code', 'mobileCountryCode', 'Without +; India is 91.')}
          </fieldset>

          <fieldset>
            <legend>Bank accounts for refund</legend>
            {form.bankAccounts.map((row, index) => (
              <div key={index} className="wizard-subsection">
                <label className="field">
                  <span>IFSC</span>
                  <input
                    value={row.ifscCode}
                    onChange={(event) => setBank(index, { ifscCode: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <label className="field">
                  <span>Bank name</span>
                  <input
                    value={row.bankName}
                    onChange={(event) => setBank(index, { bankName: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <label className="field">
                  <span>Account number</span>
                  <input
                    value={row.accountNo}
                    onChange={(event) => setBank(index, { accountNo: event.target.value })}
                    autoComplete="off"
                  />
                </label>
                <label className="field">
                  <span>Account type</span>
                  <select
                    value={row.accountType}
                    onChange={(event) => setBank(index, { accountType: event.target.value })}
                  >
                    {ACCOUNT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="inline-check">
                  <input
                    type="checkbox"
                    checked={row.useForRefund}
                    onChange={(event) => setBank(index, { useForRefund: event.target.checked })}
                  />{' '}
                  Use for refund
                </label>
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    set(
                      'bankAccounts',
                      form.bankAccounts.filter((_, position) => position !== index),
                    )
                  }
                >
                  Remove account
                </button>
              </div>
            ))}
            {form.bankAccounts.length < 5 ? (
              <button
                type="button"
                className="link"
                onClick={() => set('bankAccounts', [...form.bankAccounts, emptyBankRow()])}
              >
                Add a bank account
              </button>
            ) : null}
          </fieldset>

          <div className="form-actions">
            <button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save identity'}
            </button>
            <button type="button" className="link" onClick={() => void load()} disabled={saving}>
              Reload
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
