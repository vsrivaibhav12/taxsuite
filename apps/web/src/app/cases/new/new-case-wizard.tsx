'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { components } from '@taxsuite/api-client';
import { apiFetch } from '../../../lib/api';
import {
  frameworkLabel,
  periodLabel,
  problemText,
  purposeLabel,
  shortId,
  utcTimestamp,
} from '../../../lib/workbench';
import {
  EMPTY_PROFILE_DRAFT,
  INCOME_CATEGORIES,
  WIZARD_STEPS,
  assignmentProblem,
  buildCasePayload,
  canCreateCase,
  canPrepare,
  canReview,
  incomeCategoryLabel,
  memberName,
  profileDraftFrom,
  profilePayload,
  sameProfileDraft,
  validateProfileDraft,
  type CasePurpose,
  type FirmMember,
  type ProfileDraft,
  type TaxpayerProfile,
} from '../../../lib/wizard';

type Client = components['schemas']['Client'];
type ClientCreate = components['schemas']['ClientCreate'];
type ClientPage = components['schemas']['ClientPage'];
type TaxPeriod = components['schemas']['TaxPeriod'];
type TaxCase = components['schemas']['TaxCase'];

const API = '/api/v1';
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const CLIENT_KINDS: ReadonlyArray<{ value: ClientCreate['clientKind']; label: string }> = [
  { value: 'INDIVIDUAL', label: 'Individual' },
  { value: 'HUF', label: 'HUF' },
  { value: 'FIRM', label: 'Firm' },
  { value: 'LLP', label: 'LLP' },
  { value: 'COMPANY', label: 'Company' },
  { value: 'AOP_BOI', label: 'AOP / BOI' },
  { value: 'TRUST', label: 'Trust' },
  { value: 'LOCAL_AUTHORITY', label: 'Local authority' },
  { value: 'OTHER', label: 'Other' },
];

const PURPOSES: readonly CasePurpose[] = [
  'ORIGINAL',
  'BELATED',
  'REVISED',
  'UPDATED',
  'RECTIFICATION',
  'REASSESSMENT',
  'OTHER',
];

const PROFILE_STATUS_LABEL: Readonly<Record<string, string>> = Object.freeze({
  unchanged: 'Unchanged from the stored profile.',
  recorded: 'Loaded from the stored profile.',
  saving: 'Saving the taxpayer profile…',
  saved: 'Taxpayer profile saved.',
  skipped: 'Skipped for this wizard; the stored profile is unchanged.',
  error: 'The taxpayer profile is not available.',
});

interface SessionInfo {
  userId: string;
  roles: string[];
}

interface NewClientForm {
  clientKind: ClientCreate['clientKind'];
  displayName: string;
  legalName: string;
  pan: string;
  email: string;
  mobile: string;
}

const BLANK_CLIENT: NewClientForm = {
  clientKind: 'INDIVIDUAL',
  displayName: '',
  legalName: '',
  pan: '',
  email: '',
  mobile: '',
};

type ProfileLoadState = 'idle' | 'loading' | 'ready' | 'saving' | 'saved' | 'skipped' | 'error';

async function loadJson<T>(url: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function newProfileDraft(): ProfileDraft {
  return { ...EMPTY_PROFILE_DRAFT, profileJson: {} };
}

/**
 * Six-step new-case wizard. It composes only the existing client, taxpayer
 * profile, tax-period and tax-case APIs; it keeps the in-progress case in React
 * memory (never localStorage/sessionStorage) and always creates a Draft case
 * under exactly one tax period and law framework.
 */
export function NewCaseWizard() {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const creatingRef = useRef(false);

  const [step, setStep] = useState(0);
  const [booting, setBooting] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [members, setMembers] = useState<FirmMember[] | null>(null);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [periods, setPeriods] = useState<TaxPeriod[] | null>(null);
  const [periodsError, setPeriodsError] = useState<string | null>(null);

  const [clientSearch, setClientSearch] = useState('');
  const [clients, setClients] = useState<Client[] | null>(null);
  const [clientsLoading, setClientsLoading] = useState(true);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClient, setNewClient] = useState<NewClientForm>(BLANK_CLIENT);
  const [newClientError, setNewClientError] = useState<string | null>(null);
  const [creatingClient, setCreatingClient] = useState(false);

  const [profile, setProfile] = useState<TaxpayerProfile | null>(null);
  const [profileEtag, setProfileEtag] = useState<string | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>(newProfileDraft);
  const [profileBase, setProfileBase] = useState<ProfileDraft>(newProfileDraft);
  const [profileState, setProfileState] = useState<ProfileLoadState>('idle');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});

  const [period, setPeriod] = useState<TaxPeriod | null>(null);
  const [purpose, setPurpose] = useState<CasePurpose>('ORIGINAL');
  const [preparerId, setPreparerId] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [categories, setCategories] = useState<string[]>([]);

  const [stepError, setStepError] = useState<string | null>(null);
  const [created, setCreated] = useState<TaxCase | null>(null);
  const [createState, setCreateState] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [meResult, membersResult, periodsResult] = await Promise.allSettled([
        loadJson<SessionInfo>(`${API}/auth/me`),
        loadJson<{ items: FirmMember[] }>(`${API}/firm-members`),
        loadJson<{ items: TaxPeriod[] }>(`${API}/tax-periods?openForNewCases=true`),
      ]);
      if (cancelled) return;
      if (meResult.status === 'fulfilled') setSession(meResult.value);
      else setBootstrapError(messageOf(meResult.reason));
      if (membersResult.status === 'fulfilled') setMembers(membersResult.value.items);
      else setMembersError(messageOf(membersResult.reason));
      if (periodsResult.status === 'fulfilled') setPeriods(periodsResult.value.items);
      else setPeriodsError(messageOf(periodsResult.reason));
      setBooting(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setClientsLoading(true);
      const query = clientSearch ? `&search=${encodeURIComponent(clientSearch)}` : '';
      loadJson<ClientPage>(`${API}/clients?limit=25${query}`)
        .then((page) => {
          if (cancelled) return;
          setClients(page.items);
          setClientsError(null);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setClientsError(messageOf(error));
        })
        .finally(() => {
          if (!cancelled) setClientsLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clientSearch]);

  const loadProfile = useCallback(async (clientId: string) => {
    setProfileState('loading');
    setProfileError(null);
    setProfile(null);
    setProfileEtag(null);
    try {
      const response = await apiFetch(`${API}/clients/${clientId}/taxpayer-profile`);
      if (!response.ok) throw new Error(await problemText(response));
      const body = (await response.json()) as TaxpayerProfile;
      const draft = profileDraftFrom(body);
      setProfile(body);
      setProfileEtag(response.headers.get('etag'));
      setProfileDraft(draft);
      setProfileBase(draft);
      setProfileErrors({});
      setProfileState('ready');
    } catch (error) {
      setProfileState('error');
      setProfileError(messageOf(error));
    }
  }, []);

  useEffect(() => {
    if (!selectedClient) return;
    void loadProfile(selectedClient.id);
  }, [selectedClient, loadProfile]);

  useEffect(() => {
    if (!session || !members || preparerId) return;
    const self = members.find(
      (member) => member.userId === session.userId && canPrepare(member.role),
    );
    if (self) setPreparerId(self.userId);
  }, [session, members, preparerId]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const profileDirty = profileState !== 'skipped' && !sameProfileDraft(profileDraft, profileBase);
  const started = !created && (selectedClient !== null || step > 0 || newClientOpen);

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
    if (!created) return;
    const timer = setTimeout(() => router.push(`/cases/${created.id}`), 1400);
    return () => clearTimeout(timer);
  }, [created, router]);

  const frameworkGroups = useMemo(() => {
    const groups = new Map<string, TaxPeriod[]>();
    for (const item of periods ?? []) {
      const list = groups.get(item.framework) ?? [];
      list.push(item);
      groups.set(item.framework, list);
    }
    return [...groups.entries()];
  }, [periods]);

  const preparerOptions = (members ?? []).filter((member) => canPrepare(member.role));
  const reviewerOptions = (members ?? []).filter((member) => canReview(member.role));
  const busy =
    booting ||
    creatingClient ||
    createState === 'submitting' ||
    profileState === 'saving' ||
    profileState === 'loading';

  function leaveWizard(event: MouseEvent<HTMLAnchorElement>): void {
    if (!started) return;
    if (!window.confirm('Discard this new case and leave the wizard?')) event.preventDefault();
  }

  function selectClient(client: Client): void {
    setSelectedClient(client);
    setStepError(null);
    setProfileState('loading');
  }

  function updateProfile(patch: Partial<ProfileDraft>): void {
    setProfileDraft((current) => ({ ...current, ...patch }));
    if (profileState === 'skipped' || profileState === 'saved') setProfileState('ready');
  }

  async function saveProfile(): Promise<boolean> {
    if (!selectedClient) return false;
    const errors = validateProfileDraft(profileDraft);
    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return false;
    setProfileState('saving');
    setProfileError(null);
    try {
      const response = await apiFetch(`${API}/clients/${selectedClient.id}/taxpayer-profile`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': profileEtag ?? '"unrecorded"',
        },
        body: JSON.stringify(profilePayload(profileDraft)),
      });
      if (!response.ok) {
        setProfileState('error');
        setProfileError(
          response.status === 412
            ? 'This client profile changed in another session. Reload the profile before saving again.'
            : await problemText(response),
        );
        return false;
      }
      const body = (await response.json()) as TaxpayerProfile;
      const saved = profileDraftFrom(body);
      setProfile(body);
      const etag = response.headers.get('etag');
      if (etag) setProfileEtag(etag);
      setProfileDraft(saved);
      setProfileBase(saved);
      setProfileErrors({});
      setProfileState('saved');
      return true;
    } catch (error) {
      setProfileState('error');
      setProfileError(messageOf(error));
      return false;
    }
  }

  async function reloadProfile(): Promise<void> {
    if (!selectedClient) return;
    await loadProfile(selectedClient.id);
    setProfileError(null);
  }

  async function createClient(): Promise<void> {
    if (creatingClient || created) return;
    const displayName = newClient.displayName.trim();
    if (!displayName) {
      setNewClientError("Enter the client's display name.");
      return;
    }
    const pan = newClient.pan.trim().toUpperCase();
    if (pan && !PAN_PATTERN.test(pan)) {
      setNewClientError('PAN must match the format AAAAA9999A.');
      return;
    }
    setCreatingClient(true);
    setNewClientError(null);
    try {
      const payload: ClientCreate = {
        clientKind: newClient.clientKind,
        displayName,
      };
      const legalName = newClient.legalName.trim();
      const email = newClient.email.trim();
      const mobile = newClient.mobile.trim();
      if (legalName) payload.legalName = legalName;
      if (pan) payload.pan = pan;
      if (email) payload.email = email;
      if (mobile) payload.mobile = mobile;
      const response = await apiFetch(`${API}/clients`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (response.status === 201) {
        const body = (await response.json()) as Client;
        setNewClient(BLANK_CLIENT);
        setNewClientOpen(false);
        setClientSearch(body.displayName);
        selectClient(body);
        return;
      }
      if (response.status === 409) {
        setNewClientError(
          'A client with this identity already exists in the firm. Search for the existing client instead.',
        );
        return;
      }
      setNewClientError(await problemText(response));
    } catch (error) {
      setNewClientError(messageOf(error));
    } finally {
      setCreatingClient(false);
    }
  }

  function toggleCategory(code: string): void {
    setCategories((current) =>
      current.includes(code) ? current.filter((item) => item !== code) : [...current, code],
    );
  }

  async function next(): Promise<void> {
    if (created) return;
    setStepError(null);
    if (step === 0) {
      if (!selectedClient) {
        setStepError('Select an existing client or create a client master before continuing.');
        return;
      }
    } else if (step === 1) {
      if (!selectedClient) {
        setStep(0);
        return;
      }
      if (profileState === 'loading' || profileState === 'saving') {
        setStepError('Wait for the taxpayer profile request to finish.');
        return;
      }
      if (profileState === 'error' && profileEtag === null) {
        setStepError(
          'The taxpayer profile could not be loaded. Retry it, or choose “Skip profile” to continue without it.',
        );
        return;
      }
      if (profileState !== 'skipped' && profileDirty) {
        const saved = await saveProfile();
        if (!saved) {
          setStepError(
            'The taxpayer profile was not saved. Resolve the problem above, or skip the profile.',
          );
          return;
        }
      }
    } else if (step === 2) {
      if (!period) {
        setStepError('Select exactly one open tax period.');
        return;
      }
    } else if (step === 3) {
      const problem = assignmentProblem(preparerId || null, reviewerId || null);
      if (problem) {
        setStepError(problem);
        return;
      }
    }
    setStep(Math.min(step + 1, WIZARD_STEPS.length - 1));
  }

  async function createCase(): Promise<void> {
    if (creatingRef.current || created || !selectedClient || !period) return;
    const problem = assignmentProblem(preparerId || null, reviewerId || null);
    if (problem) {
      setStepError(problem);
      return;
    }
    creatingRef.current = true;
    setCreateState('submitting');
    setCreateError(null);
    setStepError(null);
    try {
      const response = await apiFetch(`${API}/tax-cases`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          buildCasePayload({
            clientId: selectedClient.id,
            periodCode: period.periodCode,
            purpose,
            preparerId: preparerId || null,
            reviewerId: reviewerId || null,
          }),
        ),
      });
      if (response.status === 201) {
        setCreated((await response.json()) as TaxCase);
        setCreateState('idle');
        return;
      }
      setCreateState('error');
      setCreateError(await problemText(response));
    } catch (error) {
      setCreateState('error');
      setCreateError(messageOf(error));
    } finally {
      creatingRef.current = false;
    }
  }

  function back(): void {
    if (step === 0 || created) return;
    setStepError(null);
    setStep(step - 1);
  }

  function profileStatusText(): string {
    if (profileState === 'skipped') return PROFILE_STATUS_LABEL.skipped!;
    if (profileState === 'saving') return PROFILE_STATUS_LABEL.saving!;
    if (profileState === 'saved' && !profileDirty) return PROFILE_STATUS_LABEL.saved!;
    if (profileDirty) return 'Unsaved changes.';
    if (profile?.recorded) return PROFILE_STATUS_LABEL.recorded!;
    return 'No profile recorded yet.';
  }

  if (booting) {
    return (
      <main className="review-shell">
        <p className="muted" role="status">
          Preparing the new-case wizard…
        </p>
      </main>
    );
  }

  if (bootstrapError || !session) {
    return (
      <main className="review-shell">
        <p className="eyebrow">SVMD &amp; Associates</p>
        <h1>New tax case</h1>
        <p className="problem" role="alert">
          The wizard could not confirm your session: {bootstrapError ?? 'no session returned'}
        </p>
        <p>
          <button type="button" className="primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
        <p>
          <a href="/">Back to dashboard</a>
        </p>
      </main>
    );
  }

  if (!canCreateCase(session.roles)) {
    return (
      <main className="review-shell">
        <p className="eyebrow">SVMD &amp; Associates</p>
        <h1>New tax case</h1>
        <section className="panel" aria-labelledby="wizard-denied-heading">
          <h2 id="wizard-denied-heading">Your role cannot create cases</h2>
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

  const currentStep = WIZARD_STEPS[step]!;

  return (
    <main className="review-shell wizard-shell">
      <header className="review-header">
        <div>
          <p className="eyebrow">SVMD &amp; Associates</p>
          <h1>New tax case</h1>
          <p className="lede">
            Create a Draft case through six checked steps. This wizard records no income amounts,
            confirms no facts and computes no tax.
          </p>
        </div>
        <a href="/" className="link" onClick={leaveWizard}>
          Back to dashboard
        </a>
      </header>

      <ol className="wizard-steps" aria-label="New case steps">
        {WIZARD_STEPS.map((item, index) => {
          const status = index < step ? 'complete' : index === step ? 'current' : 'upcoming';
          return (
            <li key={item.key} className={`wizard-step wizard-step-${status}`}>
              <span className="wizard-step-number" aria-hidden="true">
                {index + 1}
              </span>
              <span className="wizard-step-body">
                <span className="wizard-step-title">{item.title}</span>
                <span className="wizard-step-status">
                  {status === 'complete'
                    ? 'Done'
                    : status === 'current'
                      ? 'Current step'
                      : 'Not yet'}
                </span>
              </span>
              {index === step ? (
                <span className="wizard-step-current" aria-current="step">
                  You are here
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      <section className="panel wizard-panel" aria-labelledby="wizard-step-heading">
        <h2 id="wizard-step-heading" ref={headingRef} tabIndex={-1}>
          Step {step + 1} of {WIZARD_STEPS.length}: {currentStep.title}
        </h2>
        <p className="muted">{currentStep.hint}</p>

        {step === 0 ? (
          <div className="wizard-section">
            <label className="field" htmlFor="client-search">
              Search client masters
              <input
                id="client-search"
                type="search"
                value={clientSearch}
                onChange={(event) => setClientSearch(event.target.value)}
                placeholder="Display name"
                autoComplete="off"
                aria-describedby="client-search-hint"
              />
              <span id="client-search-hint" className="small muted">
                Searches within your firm only. Identifiers are shown masked.
              </span>
            </label>

            {clientsLoading ? (
              <p className="muted" role="status">
                Loading client masters…
              </p>
            ) : null}
            {clientsError ? (
              <p className="problem" role="alert">
                Client search failed: {clientsError}
              </p>
            ) : null}
            {!clientsLoading && clients && clients.length === 0 && !clientsError ? (
              <p className="muted">
                No client master matches this search. Create one below if this is a new client.
              </p>
            ) : null}

            {clients && clients.length > 0 ? (
              <fieldset className="wizard-fieldset">
                <legend>Client search results</legend>
                <div className="choice-list">
                  {clients.map((client) => (
                    <label
                      key={client.id}
                      className={`choice-card${selectedClient?.id === client.id ? ' selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="client"
                        value={client.id}
                        checked={selectedClient?.id === client.id}
                        onChange={() => selectClient(client)}
                      />
                      <span>
                        <strong>{client.displayName}</strong>
                        <span className="small muted">
                          {client.clientKind} · PAN {client.panMasked ?? 'not recorded'} · Email{' '}
                          {client.emailMasked ?? 'not recorded'} · Mobile{' '}
                          {client.mobileMasked ?? 'not recorded'}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            <div className="wizard-subsection">
              <button
                type="button"
                className="link"
                aria-expanded={newClientOpen}
                onClick={() => setNewClientOpen((open) => !open)}
              >
                {newClientOpen ? 'Close new client form' : 'Create a new client master'}
              </button>
              {newClientOpen ? (
                <div className="wizard-form">
                  <label className="field" htmlFor="new-client-kind">
                    Client kind
                    <select
                      id="new-client-kind"
                      value={newClient.clientKind}
                      onChange={(event) =>
                        setNewClient((current) => ({
                          ...current,
                          clientKind: event.target.value as ClientCreate['clientKind'],
                        }))
                      }
                    >
                      {CLIENT_KINDS.map((kind) => (
                        <option key={kind.value} value={kind.value}>
                          {kind.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field" htmlFor="new-client-name">
                    Display name (required)
                    <input
                      id="new-client-name"
                      value={newClient.displayName}
                      maxLength={200}
                      onChange={(event) =>
                        setNewClient((current) => ({
                          ...current,
                          displayName: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="field" htmlFor="new-client-legal-name">
                    Legal name (optional)
                    <input
                      id="new-client-legal-name"
                      value={newClient.legalName}
                      maxLength={250}
                      onChange={(event) =>
                        setNewClient((current) => ({
                          ...current,
                          legalName: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="field" htmlFor="new-client-pan">
                    PAN (optional)
                    <input
                      id="new-client-pan"
                      value={newClient.pan}
                      maxLength={10}
                      autoComplete="off"
                      aria-describedby="new-client-pan-hint"
                      onChange={(event) =>
                        setNewClient((current) => ({
                          ...current,
                          pan: event.target.value.toUpperCase(),
                        }))
                      }
                    />
                    <span id="new-client-pan-hint" className="small muted">
                      Stored encrypted and fingerprinted, then shown masked. Never logged or kept in
                      browser storage.
                    </span>
                  </label>
                  <label className="field" htmlFor="new-client-email">
                    Email (optional)
                    <input
                      id="new-client-email"
                      type="email"
                      value={newClient.email}
                      maxLength={254}
                      onChange={(event) =>
                        setNewClient((current) => ({
                          ...current,
                          email: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="field" htmlFor="new-client-mobile">
                    Mobile (optional)
                    <input
                      id="new-client-mobile"
                      value={newClient.mobile}
                      maxLength={30}
                      onChange={(event) =>
                        setNewClient((current) => ({
                          ...current,
                          mobile: event.target.value,
                        }))
                      }
                    />
                  </label>
                  {newClientError ? (
                    <p className="problem" role="alert">
                      {newClientError}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    className="primary"
                    onClick={() => void createClient()}
                    disabled={creatingClient}
                  >
                    {creatingClient ? 'Creating client…' : 'Create client master'}
                  </button>
                </div>
              ) : null}
            </div>

            {selectedClient ? (
              <p className="state state-accepted" role="status">
                Selected client: {selectedClient.displayName}
              </p>
            ) : null}
          </div>
        ) : null}

        {step === 1 ? (
          <div className="wizard-section">
            <p className="notice">
              This is client-level reference information shared across this client&apos;s cases.
              Editing it here may change what other cases see. It never confirms period-specific
              facts, and verification fields are set by the server, not this form.
            </p>
            {profileState === 'loading' ? (
              <p className="muted" role="status">
                Loading the taxpayer profile…
              </p>
            ) : null}
            {profileState === 'error' ? (
              <div className="wizard-subsection">
                <p className="problem" role="alert">
                  {profileError ?? PROFILE_STATUS_LABEL.error}
                </p>
                <button type="button" className="link" onClick={() => void reloadProfile()}>
                  Retry loading the profile
                </button>
                <button type="button" className="link" onClick={() => setProfileState('skipped')}>
                  Skip profile
                </button>
              </div>
            ) : null}

            <div className="wizard-form">
              <label className="field" htmlFor="profile-category">
                Taxpayer category
                <input
                  id="profile-category"
                  value={profileDraft.taxpayerCategory}
                  maxLength={60}
                  aria-invalid={Boolean(profileErrors.taxpayerCategory)}
                  onChange={(event) => updateProfile({ taxpayerCategory: event.target.value })}
                />
                {profileErrors.taxpayerCategory ? (
                  <span className="field-error" role="alert">
                    {profileErrors.taxpayerCategory}
                  </span>
                ) : null}
              </label>
              <label className="field" htmlFor="profile-status">
                Default residential status
                <input
                  id="profile-status"
                  value={profileDraft.residentialStatusDefault}
                  maxLength={60}
                  aria-invalid={Boolean(profileErrors.residentialStatusDefault)}
                  onChange={(event) =>
                    updateProfile({ residentialStatusDefault: event.target.value })
                  }
                />
                {profileErrors.residentialStatusDefault ? (
                  <span className="field-error" role="alert">
                    {profileErrors.residentialStatusDefault}
                  </span>
                ) : null}
              </label>
              <label className="field" htmlFor="profile-citizenship">
                Citizenship country (ISO alpha-2)
                <input
                  id="profile-citizenship"
                  value={profileDraft.citizenshipCountry}
                  maxLength={2}
                  aria-invalid={Boolean(profileErrors.citizenshipCountry)}
                  onChange={(event) =>
                    updateProfile({ citizenshipCountry: event.target.value.toUpperCase() })
                  }
                />
                {profileErrors.citizenshipCountry ? (
                  <span className="field-error" role="alert">
                    {profileErrors.citizenshipCountry}
                  </span>
                ) : null}
              </label>
              <label className="field" htmlFor="profile-passport">
                Passport country (ISO alpha-2, no passport number)
                <input
                  id="profile-passport"
                  value={profileDraft.passportCountry}
                  maxLength={2}
                  aria-invalid={Boolean(profileErrors.passportCountry)}
                  onChange={(event) =>
                    updateProfile({ passportCountry: event.target.value.toUpperCase() })
                  }
                />
                {profileErrors.passportCountry ? (
                  <span className="field-error" role="alert">
                    {profileErrors.passportCountry}
                  </span>
                ) : null}
              </label>
              <label className="checkbox-field" htmlFor="profile-representative">
                <input
                  id="profile-representative"
                  type="checkbox"
                  checked={profileDraft.representativeAssessee}
                  onChange={(event) =>
                    updateProfile({ representativeAssessee: event.target.checked })
                  }
                />
                Representative assessee
              </label>
            </div>

            <dl className="detail">
              <dt>Status</dt>
              <dd>{profileStatusText()}</dd>
              <dt>Stored</dt>
              <dd>{profile?.updatedAt ? utcTimestamp(profile.updatedAt) : 'Not recorded'}</dd>
              <dt>Verification</dt>
              <dd>
                {profile?.verifiedAt
                  ? `${utcTimestamp(profile.verifiedAt)} by ${profile.verifiedBy ?? 'unknown'}`
                  : 'Not verified; verification is server-managed'}
              </dd>
              <dt>Extra fields</dt>
              <dd>
                {Object.keys(profileDraft.profileJson).length} stored field
                {Object.keys(profileDraft.profileJson).length === 1 ? '' : 's'} preserved unchanged
              </dd>
            </dl>

            {profileError && profileState === 'error' && profileEtag !== null ? (
              <div className="wizard-subsection">
                <button type="button" className="link" onClick={() => void reloadProfile()}>
                  Reload profile and discard local edits
                </button>
              </div>
            ) : null}

            <div className="wizard-inline-actions">
              <button
                type="button"
                className="primary"
                onClick={() => void saveProfile()}
                disabled={profileState === 'loading' || profileState === 'saving'}
              >
                {profileState === 'saving' ? 'Saving profile…' : 'Save profile'}
              </button>
              <button
                type="button"
                className="link"
                onClick={() => {
                  setProfileState('skipped');
                  setProfileErrors({});
                  setProfileError(null);
                }}
              >
                Skip profile for this case
              </button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="wizard-section">
            <p className="notice">
              AY 2026-27 under the Income-tax Act, 1961 and TY 2026-27 under the Income-tax Act,
              2025 are separate frameworks. A case belongs to exactly one open period below; the
              framework is fixed by that period. No filing deadline is assumed here.
            </p>
            {periods === null && !periodsError ? (
              <p className="muted" role="status">
                Loading open tax periods…
              </p>
            ) : null}
            {periodsError ? (
              <p className="problem" role="alert">
                Open tax periods are unavailable: {periodsError}
              </p>
            ) : null}
            {periods && periods.length === 0 ? (
              <p className="muted">
                No tax period is open for new cases. A partner or administrator must open one before
                a case can be created.
              </p>
            ) : null}
            {frameworkGroups.map(([framework, items]) => (
              <fieldset className="wizard-fieldset" key={framework}>
                <legend>{frameworkLabel(framework)}</legend>
                <div className="choice-list">
                  {items.map((item) => (
                    <label
                      key={item.id}
                      className={`choice-card${period?.id === item.id ? ' selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="tax-period"
                        value={item.periodCode}
                        checked={period?.id === item.id}
                        onChange={() => {
                          setPeriod(item);
                          setStepError(null);
                        }}
                      />
                      <span>
                        <strong>{periodLabel(item)}</strong>
                        <span className="small muted">
                          {frameworkLabel(item.framework)} · {item.periodKind.replace('_', ' ')} ·{' '}
                          {item.periodStart} to {item.periodEnd}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            {period ? (
              <p className="state state-accepted" role="status">
                Selected {period.periodCode} under {frameworkLabel(period.framework)}; other periods
                are not part of this case.
              </p>
            ) : null}
          </div>
        ) : null}

        {step === 3 ? (
          <div className="wizard-section">
            <label className="field" htmlFor="case-purpose">
              Case purpose
              <select
                id="case-purpose"
                value={purpose}
                onChange={(event) => setPurpose(event.target.value as CasePurpose)}
              >
                {PURPOSES.map((value) => (
                  <option key={value} value={value}>
                    {purposeLabel(value)}
                  </option>
                ))}
              </select>
            </label>
            <p className="notice">
              This wizard never sets a lifecycle status. The case is created as Draft; status
              changes remain explicit actions in the case workspace.
            </p>
            {membersError ? (
              <p className="problem" role="alert">
                The firm directory is unavailable: {membersError}. Assignments can be left
                unassigned and set later by a partner or administrator.
              </p>
            ) : null}
            <div className="wizard-grid">
              <label className="field" htmlFor="case-preparer">
                Preparer
                <select
                  id="case-preparer"
                  value={preparerId}
                  onChange={(event) => setPreparerId(event.target.value)}
                  aria-describedby="case-preparer-hint"
                >
                  <option value="">Unassigned</option>
                  {preparerOptions.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.displayName} ({member.role})
                    </option>
                  ))}
                </select>
                <span id="case-preparer-hint" className="small muted">
                  Preparer, administrator or partner role.
                </span>
              </label>
              <label className="field" htmlFor="case-reviewer">
                Reviewer
                <select
                  id="case-reviewer"
                  value={reviewerId}
                  onChange={(event) => setReviewerId(event.target.value)}
                  aria-describedby="case-reviewer-hint"
                >
                  <option value="">Unassigned</option>
                  {reviewerOptions.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.displayName} ({member.role})
                    </option>
                  ))}
                </select>
                <span id="case-reviewer-hint" className="small muted">
                  Reviewer or partner role. The reviewer must differ from the preparer.
                </span>
              </label>
            </div>
            {assignmentProblem(preparerId || null, reviewerId || null) ? (
              <p className="problem" role="alert">
                {assignmentProblem(preparerId || null, reviewerId || null)}
              </p>
            ) : null}
            <p className="muted small">
              The server re-validates firm membership, role eligibility and the no-self-review rule
              on create. Firm identifiers are never taken from this form.
            </p>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="wizard-section">
            <fieldset className="wizard-fieldset">
              <legend>Income categories expected on this case</legend>
              <div className="choice-list">
                {INCOME_CATEGORIES.map((category) => (
                  <label key={category.code} className="choice-card">
                    <input
                      type="checkbox"
                      value={category.code}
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
            </fieldset>
            <p className="notice">
              Selection only: this records which categories the preparer expects to see. It creates
              no income item, no amount, no tax fact and no computation. Amounts are entered in the
              case workspace after the case exists.
            </p>
            <p className="muted small">
              {categories.length === 0
                ? 'No categories selected; you can add income items later.'
                : `${categories.length} categor${categories.length === 1 ? 'y' : 'ies'} selected: ${categories
                    .map(incomeCategoryLabel)
                    .join(', ')}.`}
            </p>
          </div>
        ) : null}

        {step === 5 ? (
          <div className="wizard-section">
            <dl className="detail wizard-summary">
              <dt>Client</dt>
              <dd>
                {selectedClient?.displayName} · PAN {selectedClient?.panMasked ?? 'not recorded'}
              </dd>
              <dt>Taxpayer profile</dt>
              <dd>
                {profileStatusText()}
                {profileState !== 'skipped' && profile?.recorded
                  ? ` · ${profile.taxpayerCategory ?? 'category not set'} · ${
                      profile.citizenshipCountry ?? 'citizenship not set'
                    }`
                  : ''}
                <span className="small muted">
                  {' '}
                  Shared client-level reference information; not a period-specific fact.
                </span>
              </dd>
              <dt>Tax period</dt>
              <dd>
                {period
                  ? `${periodLabel(period)} · ${frameworkLabel(period.framework)}`
                  : 'Not selected'}
                {period ? (
                  <span className="small muted">
                    {' '}
                    {period.periodStart} to {period.periodEnd}
                  </span>
                ) : null}
              </dd>
              <dt>Purpose</dt>
              <dd>{purposeLabel(purpose)}</dd>
              <dt>Preparer</dt>
              <dd>{memberName(members ?? [], preparerId || null)}</dd>
              <dt>Reviewer</dt>
              <dd>{memberName(members ?? [], reviewerId || null)}</dd>
              <dt>Income categories</dt>
              <dd>
                {categories.length > 0
                  ? categories.map(incomeCategoryLabel).join(', ')
                  : 'None selected (intent only)'}
              </dd>
            </dl>
            <p className="notice">
              Creating records a Draft case assigned to the selected period. It does not confirm
              facts, run a computation, order a review or mark the case ready.
            </p>
            {createError ? (
              <p className="problem" role="alert">
                The case was not created: {createError}
              </p>
            ) : null}
            {created ? (
              <section className="wizard-success" aria-labelledby="wizard-created-heading">
                <h3 id="wizard-created-heading">Draft case created</h3>
                <p>
                  Case {created.caseReference ?? shortId(created.id)} was created as{' '}
                  {created.status}. Opening its workspace…
                </p>
                <dl className="detail">
                  <dt>Case ID</dt>
                  <dd>
                    <code>{created.id}</code>
                  </dd>
                  <dt>Period</dt>
                  <dd>
                    {created.periodCode} · {frameworkLabel(created.framework)}
                  </dd>
                </dl>
                <a className="primary button-link" href={`/cases/${created.id}`}>
                  Open case workspace
                </a>
              </section>
            ) : null}
          </div>
        ) : null}

        {stepError ? (
          <p className="problem" role="alert">
            {stepError}
          </p>
        ) : null}

        <nav className="wizard-actions" aria-label="Wizard navigation">
          <button
            type="button"
            className="secondary"
            onClick={back}
            disabled={step === 0 || Boolean(created)}
          >
            Back
          </button>
          <div className="wizard-actions-right">
            <a href="/" className="link" onClick={leaveWizard}>
              Cancel
            </a>
            {step < WIZARD_STEPS.length - 1 ? (
              <button type="button" className="primary" onClick={() => void next()} disabled={busy}>
                Continue
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                onClick={() => void createCase()}
                disabled={busy || Boolean(created)}
              >
                {createState === 'submitting' ? 'Creating case…' : 'Create case'}
              </button>
            )}
          </div>
        </nav>
      </section>
    </main>
  );
}
