'use client';

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import { TaxpayerProfileForm } from '../../../components/taxpayer-profile-form';
import { apiFetch } from '../../../lib/api';
import { parsePriorYearItr, type PriorYearProposal } from '../../../lib/itr-rollforward';
import {
  CASE_PURPOSES,
  INCOME_CATEGORIES,
  assignmentProblem,
  buildCasePayload,
  canCreateCase,
  canPrepare,
  canReview,
  incomeCategoryLabel,
  type FirmMember,
  type IncomeHead,
} from '../../../lib/case-intake';
import {
  CLIENT_KIND_VALUES,
  clientFormSchema,
  type ClientFormValues,
  type ClientKind,
} from '../../../lib/case-intake-schemas';
import { frameworkLabel, periodLabel, problemText } from '../../../lib/workbench';

type Client = components['schemas']['Client'];
type ClientCreate = components['schemas']['ClientCreate'];
type TaxPeriod = components['schemas']['TaxPeriod'];
type TaxCase = components['schemas']['TaxCase'];

const API = '/api/v1';

const CLIENT_KIND_LABELS: Readonly<Record<ClientKind, string>> = Object.freeze({
  INDIVIDUAL: 'Individual',
  HUF: 'HUF',
  FIRM: 'Firm',
  LLP: 'LLP',
  COMPANY: 'Company',
  AOP_BOI: 'AOP / BOI',
  TRUST: 'Trust',
  LOCAL_AUTHORITY: 'Local authority',
  OTHER: 'Other',
});

const BLANK_CLIENT: ClientFormValues = {
  clientKind: 'INDIVIDUAL',
  displayName: '',
  legalName: '',
  pan: '',
  email: '',
  mobile: '',
};

const MAX_ROLLFORWARD_BYTES = 5 * 1024 * 1024;

async function loadJson<T>(url: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One-screen rapid case creation for daily intake. It composes the same
 * client, tax-period and tax-case APIs and creates a Draft case; it is the only
 * case-creation flow. A prior-year official ITR JSON can be attached: its identity, bank and
 * income-head content is proposed (never confirmed, R12) and applies only to
 * this form — nothing is written as a fact.
 */
export function RapidCaseCreation() {
  const router = useRouter();
  const creatingRef = useRef(false);

  const [session, setSession] = useState<{ userId: string; roles: string[] } | null>(null);
  const [members, setMembers] = useState<FirmMember[]>([]);
  const [periods, setPeriods] = useState<TaxPeriod[]>([]);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const [clientMode, setClientMode] = useState<'existing' | 'new'>('existing');
  const [clientSearch, setClientSearch] = useState('');
  const [clients, setClients] = useState<Client[]>([]);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [profile, setProfile] = useState<components['schemas']['TaxpayerProfile'] | null>(null);
  const [profileEtag, setProfileEtag] = useState<string | null>(null);
  const [profileReloadKey, setProfileReloadKey] = useState(0);

  const [periodCode, setPeriodCode] = useState('');
  const [purpose, setPurpose] = useState<(typeof CASE_PURPOSES)[number]>('ORIGINAL');
  const [preparerId, setPreparerId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [categories, setCategories] = useState<IncomeHead[]>(['SALARY']);

  const [proposal, setProposal] = useState<PriorYearProposal | null>(null);
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [proposalNote, setProposalNote] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<TaxCase | null>(null);

  // form → review → (new clients only) profile → case created.
  const [phase, setPhase] = useState<'form' | 'review' | 'profile'>('form');
  const [profileChoice, setProfileChoice] = useState<'now' | 'skip'>('now');
  const [newClient, setNewClient] = useState<Client | null>(null);
  const [newClientProfile, setNewClientProfile] = useState<
    components['schemas']['TaxpayerProfile'] | null
  >(null);
  const [newClientProfileEtag, setNewClientProfileEtag] = useState<string | null>(null);
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);

  const clientForm = useForm<ClientFormValues>({
    resolver: zodResolver(clientFormSchema),
    defaultValues: BLANK_CLIENT,
  });

  const started =
    !created &&
    (selectedClient !== null ||
      newClient !== null ||
      phase !== 'form' ||
      proposal !== null ||
      clientForm.formState.isDirty);

  useEffect(() => {
    if (!started) return;
    const handler = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [started]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [meResult, membersResult, periodsResult] = await Promise.allSettled([
        loadJson<{ userId: string; roles: string[] }>(`${API}/auth/me`),
        loadJson<{ items: FirmMember[] }>(`${API}/firm-members`),
        loadJson<{ items: TaxPeriod[] }>(`${API}/tax-periods?openForNewCases=true`),
      ]);
      if (cancelled) return;
      if (meResult.status === 'fulfilled') {
        setSession(meResult.value);
        if (membersResult.status === 'fulfilled') {
          const self = membersResult.value.items.find(
            (member) => member.userId === meResult.value.userId && canPrepare(member.role),
          );
          if (self) setPreparerId(self.userId);
        }
      } else {
        setBootstrapError(messageOf(meResult.reason));
      }
      if (membersResult.status === 'fulfilled') setMembers(membersResult.value.items);
      if (periodsResult.status === 'fulfilled') {
        setPeriods(periodsResult.value.items);
        const first = periodsResult.value.items[0];
        if (first) setPeriodCode(first.periodCode);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const query = clientSearch ? `&search=${encodeURIComponent(clientSearch)}` : '';
      loadJson<{ items: Client[] }>(`${API}/clients?limit=25${query}`)
        .then((page) => {
          if (cancelled) return;
          setClients(page.items);
          setClientsError(null);
        })
        .catch((failure: unknown) => {
          if (!cancelled) setClientsError(messageOf(failure));
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clientSearch]);

  useEffect(() => {
    if (!created) return;
    const timer = setTimeout(() => router.push(`/cases/${created.id}/canvas`), 1200);
    return () => clearTimeout(timer);
  }, [created, router]);

  useEffect(() => {
    if (!selectedClient) {
      setProfile(null);
      setProfileEtag(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch(`${API}/clients/${selectedClient.id}/taxpayer-profile`);
        if (!response.ok) throw new Error(await problemText(response));
        if (cancelled) return;
        setProfile((await response.json()) as components['schemas']['TaxpayerProfile']);
        setProfileEtag(response.headers.get('etag'));
      } catch {
        if (!cancelled) {
          setProfile(null);
          setProfileEtag(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedClient, profileReloadKey]);

  const preparerOptions = members.filter((member) => canPrepare(member.role));
  const reviewerOptions = members.filter((member) => canReview(member.role));
  const assignmentWarning = assignmentProblem(preparerId || null, reviewerId || null);
  const selectedPeriod = periods.find((period) => period.periodCode === periodCode) ?? null;

  const periodOptions = useMemo(() => {
    const groups = new Map<string, TaxPeriod[]>();
    for (const period of periods) {
      const list = groups.get(period.framework) ?? [];
      list.push(period);
      groups.set(period.framework, list);
    }
    return [...groups.entries()];
  }, [periods]);

  function toggleCategory(code: IncomeHead) {
    setCategories((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code],
    );
  }

  async function onRollforwardFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    setProposal(null);
    setProposalError(null);
    setProposalNote(null);
    if (!file) return;
    if (file.size > MAX_ROLLFORWARD_BYTES) {
      setProposalError('The file is over 5 MB; export a smaller ITR JSON.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setProposalError('This is not valid JSON, so it is not an ITR export.');
      return;
    }
    const next = parsePriorYearItr(parsed);
    if (
      !next.pan &&
      !next.displayName &&
      next.bankAccounts.length === 0 &&
      next.suggestedHeads.length === 0
    ) {
      setProposalError('No identity, bank or schedule content was recognised in this file.');
      return;
    }
    setProposal(next);
    setProposalNote(
      `${file.name}: proposal only (R12). Nothing here is confirmed or saved until you apply it and create the case.`,
    );
  }

  function applyProposalIdentity() {
    if (!proposal) return;
    setClientMode('new');
    clientForm.reset({
      ...BLANK_CLIENT,
      displayName: proposal.displayName ?? '',
      pan: proposal.pan ?? '',
      email: proposal.email ?? '',
      mobile: proposal.mobile ?? '',
    });
    if (proposal.suggestedHeads.length > 0) {
      setCategories((current) => [...new Set([...current, ...proposal.suggestedHeads])]);
    }
  }

  function memberName(userId: string): string {
    return members.find((member) => member.userId === userId)?.displayName ?? 'Unassigned';
  }

  /** Validates the form and opens the review step; nothing is written yet. */
  async function startReview() {
    setError(null);
    if (clientMode === 'existing' && !selectedClient) {
      setError('Select an existing client, or switch to “New client”.');
      return;
    }
    if (!periodCode) {
      setError('Select an open tax period.');
      return;
    }
    if (assignmentWarning) {
      setError(assignmentWarning);
      return;
    }
    if (categories.length === 0) {
      setError('Select at least one income source category.');
      return;
    }
    if (clientMode === 'new' && !newClient) {
      const valid = await clientForm.trigger();
      if (!valid) {
        setError('The new-client details are incomplete or invalid.');
        return;
      }
    }
    setPhase('review');
  }

  async function postCase(clientId: string | null): Promise<boolean> {
    const response = await apiFetch(`${API}/tax-cases`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(
        buildCasePayload({
          clientId,
          periodCode,
          purpose,
          preparerId: preparerId || null,
          reviewerId: reviewerId || null,
          incomeSourceCategories: categories,
        }),
      ),
    });
    if (response.status === 201) {
      setCreated((await response.json()) as TaxCase);
      return true;
    }
    setError(await problemText(response));
    return false;
  }

  /** Review confirmed: create the client if new, then either collect its profile or create the case. */
  async function confirmCreate() {
    if (creatingRef.current || created) return;
    creatingRef.current = true;
    setError(null);
    setBusy(true);
    try {
      let clientId = selectedClient?.id ?? null;
      if (clientMode === 'new') {
        if (newClient) {
          clientId = newClient.id;
        } else {
          const values = clientForm.getValues();
          const payload: ClientCreate = {
            clientKind: values.clientKind,
            displayName: values.displayName.trim(),
          };
          if (values.legalName) payload.legalName = values.legalName;
          if (values.pan) payload.pan = values.pan.toUpperCase();
          if (values.email) payload.email = values.email;
          if (values.mobile) payload.mobile = values.mobile;
          const response = await apiFetch(`${API}/clients`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          });
          if (response.status === 409) {
            setPhase('form');
            setError('A client with this identity already exists. Switch to “Existing client”.');
            return;
          }
          if (!response.ok) {
            setError(await problemText(response));
            return;
          }
          const client = (await response.json()) as Client;
          setNewClient(client);
          clientId = client.id;
        }
        if (profileChoice === 'now') {
          setPhase('profile');
          return;
        }
      }
      await postCase(clientId);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
      creatingRef.current = false;
    }
  }

  /** Profile step done (saved) or skipped: create the case for the already-created client. */
  async function finishWithProfile(skip: boolean) {
    if (creatingRef.current || created || !newClient) return;
    if (!skip && (profileDirty || profileSaving)) {
      setError('The taxpayer profile has unsaved changes. Save it, or skip the profile.');
      return;
    }
    creatingRef.current = true;
    setError(null);
    setBusy(true);
    try {
      await postCase(newClient.id);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
      creatingRef.current = false;
    }
  }

  function leavePage(event: MouseEvent<HTMLAnchorElement>): void {
    if (!started) return;
    event.preventDefault();
    setConfirmingLeave(true);
  }

  if (session && !canCreateCase(session.roles)) {
    return (
      <main id="main-content" className="review-shell">
        <p className="eyebrow">SVMD &amp; Associates</p>
        <h1>New tax case</h1>
        <section className="panel" aria-labelledby="rapid-denied-heading">
          <h2 id="rapid-denied-heading">Your role cannot create cases</h2>
          <p>
            Signed-in role: {session.roles.join(', ') || 'none'}. Case creation requires the
            preparer, administrator or partner role. Reviewers inspect and approve cases but do not
            create them.
          </p>
          <p>
            <a className="primary button-link" href="/">
              Back to dashboard
            </a>
          </p>
        </section>
      </main>
    );
  }

  return (
    <main id="main-content" className="review-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">Case intake</p>
          <h1>New tax case</h1>
          <p className="lede">
            One screen for the daily flow: client, period, assignments and income heads. A Draft
            case is created; nothing here computes tax or confirms a fact.
          </p>
        </div>
        <a className="link" href="/" onClick={leavePage}>
          ← Work dashboard
        </a>
      </header>

      {bootstrapError ? (
        <p className="problem" role="alert">
          Could not load the intake data: {bootstrapError}
        </p>
      ) : null}

      {created ? (
        <p className="state state-accepted" role="status">
          Case created — opening the canvas for {created.caseReference ?? created.id}…
        </p>
      ) : null}

      {confirmingLeave ? (
        <div className="problem" role="alert">
          <p>
            Discard this new case and leave?
            {newClient
              ? ` The client “${newClient.displayName}” was already created and stays in the client list.`
              : ''}
          </p>
          <a href="/" className="link">
            Discard and leave
          </a>{' '}
          <button type="button" className="secondary" onClick={() => setConfirmingLeave(false)}>
            Keep editing
          </button>
        </div>
      ) : null}

      <div hidden={phase !== 'form'}>
        <div className="rapid-grid">
          <section className="panel" aria-labelledby="rapid-client-heading">
            <h2 id="rapid-client-heading">Client</h2>
            <div className="wizard-inline-actions">
              <label>
                <input
                  type="radio"
                  name="client-mode"
                  checked={clientMode === 'existing'}
                  onChange={() => setClientMode('existing')}
                />{' '}
                Existing client
              </label>
              <label>
                <input
                  type="radio"
                  name="client-mode"
                  checked={clientMode === 'new'}
                  onChange={() => setClientMode('new')}
                />{' '}
                New client
              </label>
            </div>

            {clientMode === 'existing' ? (
              <>
                <label className="field">
                  <span>Search clients</span>
                  <input
                    value={clientSearch}
                    onChange={(event) => setClientSearch(event.target.value)}
                    placeholder="Name or PAN fragment"
                  />
                </label>
                {clientsError ? (
                  <p className="problem" role="alert">
                    Clients are unavailable: {clientsError}
                  </p>
                ) : null}
                <div className="table-scroll">
                  <table className="trace-table">
                    <tbody>
                      {clients.map((client) => (
                        <tr key={client.id}>
                          <td>
                            <label>
                              <input
                                type="radio"
                                name="existing-client"
                                checked={selectedClient?.id === client.id}
                                onChange={() => setSelectedClient(client)}
                              />{' '}
                              {client.displayName}
                            </label>
                          </td>
                          <td className="small muted">{client.clientKind}</td>
                          <td className="small muted">{client.panMasked ?? 'PAN not recorded'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {selectedClient ? (
                  <p className="small muted">
                    The stored taxpayer profile travels with the client; it is editable on the
                    canvas.
                  </p>
                ) : null}
              </>
            ) : (
              <fieldset className="wizard-fieldset" disabled={newClient !== null}>
                <legend>New client master</legend>
                <label className="field">
                  <span>Client kind</span>
                  <select {...clientForm.register('clientKind')}>
                    {CLIENT_KIND_VALUES.map((kind) => (
                      <option key={kind} value={kind}>
                        {CLIENT_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Display name</span>
                  <input {...clientForm.register('displayName')} />
                </label>
                {clientForm.formState.errors.displayName ? (
                  <p className="problem">{clientForm.formState.errors.displayName.message}</p>
                ) : null}
                <label className="field">
                  <span>Legal name (optional)</span>
                  <input {...clientForm.register('legalName')} />
                </label>
                <label className="field">
                  <span>PAN (optional)</span>
                  <input
                    {...clientForm.register('pan')}
                    placeholder="AAAAA9999A"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
                {clientForm.formState.errors.pan ? (
                  <p className="problem">{clientForm.formState.errors.pan.message}</p>
                ) : null}
                <label className="field">
                  <span>Email (optional)</span>
                  <input {...clientForm.register('email')} autoComplete="off" spellCheck={false} />
                </label>
                {clientForm.formState.errors.email ? (
                  <p className="problem">{clientForm.formState.errors.email.message}</p>
                ) : null}
                <label className="field">
                  <span>Mobile (optional)</span>
                  <input {...clientForm.register('mobile')} />
                </label>
              </fieldset>
            )}
          </section>

          <section className="panel" aria-labelledby="rapid-setup-heading">
            <h2 id="rapid-setup-heading">Period, purpose and assignments</h2>
            <label className="field">
              <span>Tax period</span>
              <select value={periodCode} onChange={(event) => setPeriodCode(event.target.value)}>
                {periodOptions.map(([framework, group]) => (
                  <optgroup key={framework} label={frameworkLabel(framework)}>
                    {group.map((period) => (
                      <option key={period.id} value={period.periodCode}>
                        {periodLabel(period)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {selectedPeriod ? (
              <p className="small muted">
                {frameworkLabel(selectedPeriod.framework)} · {selectedPeriod.periodStart} to{' '}
                {selectedPeriod.periodEnd}
              </p>
            ) : null}
            <label className="field">
              <span>Purpose</span>
              <select
                value={purpose}
                onChange={(event) => setPurpose(event.target.value as typeof purpose)}
              >
                {CASE_PURPOSES.map((value) => (
                  <option key={value} value={value}>
                    {value.replaceAll('_', ' ').toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Preparer</span>
              <select value={preparerId} onChange={(event) => setPreparerId(event.target.value)}>
                <option value="">Unassigned</option>
                {preparerOptions.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Reviewer</span>
              <select value={reviewerId} onChange={(event) => setReviewerId(event.target.value)}>
                <option value="">Unassigned</option>
                {reviewerOptions.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.displayName}
                  </option>
                ))}
              </select>
            </label>
            {assignmentWarning ? (
              <p className="problem" role="alert">
                {assignmentWarning}
              </p>
            ) : null}
          </section>

          <section className="panel" aria-labelledby="rapid-heads-heading">
            <h2 id="rapid-heads-heading">Income source categories</h2>
            <p className="muted small">
              Typed case-setup intent only: it creates no income item, amount or confirmed fact.
            </p>
            <div className="choice-list">
              {INCOME_CATEGORIES.map((category) => (
                <label key={category.code} className="choice-card">
                  <input
                    type="checkbox"
                    checked={categories.includes(category.code)}
                    onChange={() => toggleCategory(category.code)}
                  />
                  <span>
                    <strong>{category.label}</strong>
                    <span className="small muted">{category.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="panel" aria-labelledby="rapid-rollforward-heading">
            <h2 id="rapid-rollforward-heading">Prior-year ITR roll-forward (optional)</h2>
            <p className="muted small">
              Attach the official ITR JSON exported from the portal for a prior year. Identity,
              refund bank accounts and reported schedules are read as proposals only (R12): they
              prefill this form on request and are never saved as confirmed facts.
            </p>
            <label className="field">
              <span>Prior-year ITR JSON</span>
              <input type="file" accept="application/json,.json" onChange={onRollforwardFile} />
            </label>
            {proposalError ? (
              <p className="problem" role="alert">
                {proposalError}
              </p>
            ) : null}
            {proposalNote ? (
              <p className="notice" role="status">
                {proposalNote}
              </p>
            ) : null}
            {proposal ? (
              <div className="wizard-subsection">
                <h3>Proposals from the prior return</h3>
                <dl className="detail">
                  <dt>Name</dt>
                  <dd>{proposal.displayName ?? '—'}</dd>
                  <dt>PAN</dt>
                  <dd>{proposal.pan ?? 'not recognised'}</dd>
                  <dt>Mobile / email</dt>
                  <dd>
                    {proposal.mobile ?? '—'} · {proposal.email ?? '—'}
                  </dd>
                  <dt>Prior form</dt>
                  <dd>
                    {proposal.formCode ?? '—'} {proposal.assessmentYear ?? ''}
                  </dd>
                  <dt>Reported schedules</dt>
                  <dd>
                    {proposal.suggestedHeads.length > 0
                      ? proposal.suggestedHeads.map(incomeCategoryLabel).join(', ')
                      : 'None recognised'}
                  </dd>
                </dl>
                {proposal.bankAccounts.length > 0 ? (
                  <>
                    <h4>Refund bank accounts (carry over manually after creation)</h4>
                    <ul className="plain-list">
                      {proposal.bankAccounts.map((account, index) => (
                        <li key={index} className="small">
                          {account.bankName ?? 'Bank'} · {account.accountType ?? 'account'} ·{' '}
                          <span>{account.ifsc ?? 'IFSC?'}</span> · …
                          {(account.accountNumber ?? '').slice(-4) || '????'}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                <div className="wizard-inline-actions">
                  <button type="button" onClick={applyProposalIdentity}>
                    Apply identity and heads to this form
                  </button>
                  <span className="small muted">
                    Everything stays a proposal until you create the case.
                  </span>
                </div>
              </div>
            ) : null}
          </section>
        </div>

        {selectedClient || clientMode === 'new' ? (
          <section className="panel" aria-label="Taxpayer profile check">
            <h2>Taxpayer profile</h2>
            {clientMode === 'existing' && selectedClient ? (
              <TaxpayerProfileForm
                key={`${selectedClient.id}:${profileEtag ?? profile?.updatedAt ?? 'none'}`}
                clientId={selectedClient.id}
                profile={profile}
                etag={profileEtag}
                showMeta
                onSaved={(next, etag) => {
                  setProfile(next);
                  setProfileEtag(etag);
                }}
                onReload={() => setProfileReloadKey((key) => key + 1)}
              />
            ) : (
              <fieldset className="wizard-fieldset">
                <legend>Taxpayer profile for the new client</legend>
                <label>
                  <input
                    type="radio"
                    name="profile-choice"
                    checked={profileChoice === 'now'}
                    onChange={() => setProfileChoice('now')}
                  />{' '}
                  Enter it after the client is created
                </label>
                <label>
                  <input
                    type="radio"
                    name="profile-choice"
                    checked={profileChoice === 'skip'}
                    onChange={() => setProfileChoice('skip')}
                  />{' '}
                  Skip for now (add it later on the canvas)
                </label>
              </fieldset>
            )}
          </section>
        ) : null}

        {error ? (
          <p className="problem" role="alert">
            {error}
          </p>
        ) : null}
        <p className="wizard-inline-actions">
          <button
            type="button"
            className="primary"
            disabled={busy || created !== null || !session}
            onClick={() => void startReview()}
          >
            Review case
          </button>
          <span className="small muted">
            Nothing is saved until you confirm on the next step. The case is created as DRAFT;
            computations and exports stay gated as before.
          </span>
        </p>
      </div>

      {phase === 'review' ? (
        <section className="panel" role="region" aria-labelledby="rapid-review-heading">
          <h2 id="rapid-review-heading">Review before creating</h2>
          <dl className="detail">
            <dt>Client</dt>
            <dd>
              {clientMode === 'new'
                ? `${clientForm.getValues('displayName')} (new ${CLIENT_KIND_LABELS[clientForm.getValues('clientKind')]})`
                : (selectedClient?.displayName ?? '—')}
            </dd>
            <dt>PAN</dt>
            <dd>
              {clientMode === 'new'
                ? clientForm.getValues('pan')
                  ? `******${clientForm.getValues('pan').slice(-4).toUpperCase()}`
                  : 'not recorded'
                : (selectedClient?.panMasked ?? 'not recorded')}
            </dd>
            <dt>Tax period</dt>
            <dd>
              {selectedPeriod
                ? `${periodLabel(selectedPeriod)} · ${frameworkLabel(selectedPeriod.framework)}`
                : periodCode}
            </dd>
            <dt>Purpose</dt>
            <dd>{purpose.replaceAll('_', ' ').toLowerCase()}</dd>
            <dt>Preparer</dt>
            <dd>{preparerId ? memberName(preparerId) : 'Unassigned'}</dd>
            <dt>Reviewer</dt>
            <dd>{reviewerId ? memberName(reviewerId) : 'Unassigned'}</dd>
            <dt>Income categories</dt>
            <dd>{categories.map(incomeCategoryLabel).join(', ')}</dd>
            <dt>Taxpayer profile</dt>
            <dd>
              {clientMode === 'existing'
                ? 'The stored profile is used as it is'
                : profileChoice === 'now'
                  ? 'Entered next, after the client is created'
                  : 'Skipped for now; add it on the canvas'}
            </dd>
          </dl>
          {clientMode === 'new' ? (
            <p className="small muted">
              Confirming creates the client record first. It stays in the client list even if you
              leave before the case is created.
            </p>
          ) : null}
          {error ? (
            <p className="problem" role="alert">
              {error}
            </p>
          ) : null}
          <p className="wizard-inline-actions">
            <button
              type="button"
              className="primary"
              disabled={busy || created !== null || !session}
              onClick={() => void confirmCreate()}
            >
              {busy ? 'Creating…' : 'Confirm and create case'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setPhase('form')}
            >
              Back to edit
            </button>
          </p>
        </section>
      ) : null}

      {phase === 'profile' && newClient ? (
        <section className="panel" role="region" aria-labelledby="rapid-newprofile-heading">
          <h2 id="rapid-newprofile-heading">Taxpayer profile for {newClient.displayName}</h2>
          <p className="small muted">
            The client record now exists. Save the profile, or skip it and add it on the canvas.
          </p>
          <TaxpayerProfileForm
            clientId={newClient.id}
            profile={newClientProfile}
            etag={newClientProfileEtag}
            onSaved={(next, etag) => {
              setNewClientProfile(next);
              setNewClientProfileEtag(etag);
            }}
            onDirtyChange={setProfileDirty}
            onSavingChange={setProfileSaving}
          />
          {error ? (
            <p className="problem" role="alert">
              {error}
            </p>
          ) : null}
          <p className="wizard-inline-actions">
            <button
              type="button"
              className="primary"
              disabled={busy || profileSaving || created !== null}
              onClick={() => void finishWithProfile(false)}
            >
              {busy ? 'Creating…' : 'Continue and create case'}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy || profileSaving || created !== null}
              onClick={() => void finishWithProfile(true)}
            >
              Skip profile and create case
            </button>
          </p>
        </section>
      ) : null}
    </main>
  );
}
