'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { components } from '@taxsuite/api-client';
import {
  TaxpayerProfileForm,
  type TaxpayerProfileFormHandle,
} from '../../../components/taxpayer-profile-form';
import { apiFetch } from '../../../lib/api';
import { useCaseWizardStore } from '../../../lib/case-wizard-store';
import {
  frameworkLabel,
  periodLabel,
  problemText,
  purposeLabel,
  shortId,
  utcTimestamp,
} from '../../../lib/workbench';
import {
  CASE_PURPOSES,
  INCOME_CATEGORIES,
  WIZARD_STEPS,
  assignmentProblem,
  buildCasePayload,
  canCreateCase,
  canPrepare,
  canReview,
  incomeCategoryLabel,
  memberName,
  type FirmMember,
  type IncomeHead,
  type TaxpayerProfile,
} from '../../../lib/wizard';
import {
  CLIENT_KIND_VALUES,
  clientFormSchema,
  incomeFormSchema,
  setupFormSchema,
  type ClientFormValues,
  type ClientKind,
  type IncomeFormValues,
  type SetupFormValues,
} from '../../../lib/wizard-schemas';

type Client = components['schemas']['Client'];
type ClientCreate = components['schemas']['ClientCreate'];
type ClientPage = components['schemas']['ClientPage'];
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

const PROFILE_STATUS_LABEL: Readonly<Record<string, string>> = Object.freeze({
  recorded: 'Loaded from the stored profile.',
  saved: 'Taxpayer profile saved.',
  skipped: 'Skipped for this wizard; the stored profile is unchanged.',
  error: 'The taxpayer profile is not available.',
});

interface SessionInfo {
  userId: string;
  roles: string[];
}

const BLANK_CLIENT: ClientFormValues = {
  clientKind: 'INDIVIDUAL',
  displayName: '',
  legalName: '',
  pan: '',
  email: '',
  mobile: '',
};

async function loadJson<T>(url: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) throw new Error(await problemText(response));
  return (await response.json()) as T;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Six-step new-case wizard. Cross-step selections live in an in-memory Zustand
 * store; forms use React Hook Form with Zod. Nothing is written to
 * localStorage/sessionStorage. It composes only the existing client, taxpayer
 * profile, tax-period and tax-case APIs and always creates a Draft case under
 * exactly one tax period and law framework.
 */
export function NewCaseWizard() {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const creatingRef = useRef(false);
  const profileFormRef = useRef<TaxpayerProfileFormHandle | null>(null);

  const wizard = useCaseWizardStore();
  const {
    step,
    client: selectedClient,
    profile,
    profileEtag,
    profileState,
    profileError,
    period,
    purpose,
    preparerId,
    reviewerId,
    categories,
    reset: resetWizard,
    beginProfileLoad,
    profileLoaded,
    profileFailed,
    setSetup,
  } = wizard;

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
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [newClientError, setNewClientError] = useState<string | null>(null);
  const [creatingClient, setCreatingClient] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);

  const [stepError, setStepError] = useState<string | null>(null);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [created, setCreated] = useState<TaxCase | null>(null);
  const [createState, setCreateState] = useState<'idle' | 'submitting' | 'error'>('idle');
  const [createError, setCreateError] = useState<string | null>(null);

  const clientForm = useForm<ClientFormValues>({
    resolver: zodResolver(clientFormSchema),
    defaultValues: BLANK_CLIENT,
  });
  const setupForm = useForm<SetupFormValues>({
    resolver: zodResolver(setupFormSchema),
    mode: 'onChange',
    defaultValues: { purpose, preparerId, reviewerId },
  });
  const incomeForm = useForm<IncomeFormValues>({
    resolver: zodResolver(incomeFormSchema),
    defaultValues: { incomeSourceCategories: categories },
  });

  useEffect(() => {
    resetWizard();
    clientForm.reset(BLANK_CLIENT);
    setupForm.reset({ purpose: 'ORIGINAL', preparerId: '', reviewerId: '' });
    incomeForm.reset({ incomeSourceCategories: [] });
    // Forms and store start empty once per wizard mount.
  }, []);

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

  const loadProfile = useCallback(
    async (clientId: string) => {
      beginProfileLoad();
      try {
        const response = await apiFetch(`${API}/clients/${clientId}/taxpayer-profile`);
        if (!response.ok) throw new Error(await problemText(response));
        const body = (await response.json()) as TaxpayerProfile;
        profileLoaded(body, response.headers.get('etag'));
      } catch (error) {
        profileFailed(messageOf(error));
      }
    },
    [beginProfileLoad, profileLoaded, profileFailed],
  );

  useEffect(() => {
    if (!selectedClient) return;
    void loadProfile(selectedClient.id);
  }, [selectedClient, loadProfile]);

  useEffect(() => {
    if (!session || !members || preparerId) return;
    const self = members.find(
      (member) => member.userId === session.userId && canPrepare(member.role),
    );
    if (self) {
      setSetup({ purpose, preparerId: self.userId, reviewerId });
      setupForm.setValue('preparerId', self.userId);
    }
  }, [session, members, preparerId, purpose, reviewerId, setSetup, setupForm]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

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
    const timer = setTimeout(() => router.push(`/cases/${created.id}/canvas`), 1400);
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
    profileSaving ||
    profileState === 'loading';

  function leaveWizard(event: MouseEvent<HTMLAnchorElement>): void {
    if (!started) return;
    event.preventDefault();
    setConfirmingLeave(true);
  }

  function chooseExistingClient(client: Client): void {
    setStepError(null);
    wizard.selectClient(client);
  }

  async function createClient(values: ClientFormValues): Promise<void> {
    if (creatingClient || created) return;
    setCreatingClient(true);
    setNewClientError(null);
    try {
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
      if (response.status === 201) {
        const body = (await response.json()) as Client;
        clientForm.reset(BLANK_CLIENT);
        setNewClientOpen(false);
        setClientSearch(body.displayName);
        chooseExistingClient(body);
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

  function toggleCategory(code: IncomeHead): void {
    const current = incomeForm.getValues('incomeSourceCategories');
    const next = current.includes(code)
      ? current.filter((item) => item !== code)
      : [...current, code];
    incomeForm.setValue('incomeSourceCategories', next, { shouldDirty: true });
    wizard.setCategories(next);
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
        wizard.setStep(0);
        return;
      }
      if (profileState === 'loading') {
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
        const saved = await profileFormRef.current?.save();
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
      const valid = await setupForm.trigger();
      if (!valid) return;
      const values = setupForm.getValues();
      const problem = assignmentProblem(values.preparerId || null, values.reviewerId || null);
      if (problem) {
        setStepError(problem);
        return;
      }
      wizard.setSetup(values);
    } else if (step === 4) {
      const valid = await incomeForm.trigger();
      if (!valid) return;
      wizard.setCategories(incomeForm.getValues('incomeSourceCategories'));
    }
    wizard.setStep(Math.min(step + 1, WIZARD_STEPS.length - 1));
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
            incomeSourceCategories: categories,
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
    wizard.setStep(step - 1);
  }

  function profileStatusText(): string {
    if (profileState === 'skipped') return PROFILE_STATUS_LABEL.skipped!;
    if (profileDirty) return 'Unsaved changes.';
    if (profileState === 'saved') return PROFILE_STATUS_LABEL.saved!;
    if (profile?.recorded) return PROFILE_STATUS_LABEL.recorded!;
    return 'No profile recorded yet.';
  }

  if (booting) {
    return (
      <main id="main-content" className="review-shell">
        <p className="muted" role="status">
          Preparing the new-case wizard…
        </p>
      </main>
    );
  }

  if (bootstrapError || !session) {
    return (
      <main id="main-content" className="review-shell">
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
      <main id="main-content" className="review-shell">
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
  const reviewerError = setupForm.formState.errors.reviewerId?.message;
  const incomeError = incomeForm.formState.errors.incomeSourceCategories?.message;

  return (
    <main id="main-content" className="review-shell wizard-shell">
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

      {confirmingLeave ? (
        <div className="problem" role="alert">
          <p>Discard this new case and leave the wizard?</p>
          <a href="/" className="link">
            Discard and leave
          </a>{' '}
          <button type="button" onClick={() => setConfirmingLeave(false)}>
            Keep editing
          </button>
        </div>
      ) : null}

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
                        onChange={() => chooseExistingClient(client)}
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
                <form
                  className="wizard-form"
                  noValidate
                  onSubmit={(event) => void clientForm.handleSubmit(createClient)(event)}
                >
                  <label className="field" htmlFor="new-client-kind">
                    Client kind
                    <select id="new-client-kind" {...clientForm.register('clientKind')}>
                      {CLIENT_KIND_VALUES.map((kind) => (
                        <option key={kind} value={kind}>
                          {CLIENT_KIND_LABELS[kind]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field" htmlFor="new-client-name">
                    Display name (required)
                    <input
                      id="new-client-name"
                      maxLength={200}
                      aria-invalid={Boolean(clientForm.formState.errors.displayName)}
                      {...clientForm.register('displayName')}
                    />
                    {clientForm.formState.errors.displayName?.message ? (
                      <span className="field-error" role="alert">
                        {clientForm.formState.errors.displayName.message}
                      </span>
                    ) : null}
                  </label>
                  <label className="field" htmlFor="new-client-legal-name">
                    Legal name (optional)
                    <input
                      id="new-client-legal-name"
                      maxLength={250}
                      {...clientForm.register('legalName')}
                    />
                  </label>
                  <label className="field" htmlFor="new-client-pan">
                    PAN (optional)
                    <input
                      id="new-client-pan"
                      maxLength={10}
                      autoComplete="off"
                      aria-describedby="new-client-pan-hint"
                      aria-invalid={Boolean(clientForm.formState.errors.pan)}
                      {...clientForm.register('pan')}
                      spellCheck={false}
                    />
                    <span id="new-client-pan-hint" className="small muted">
                      Stored encrypted and fingerprinted, then shown masked. Never logged or kept in
                      browser storage.
                    </span>
                    {clientForm.formState.errors.pan?.message ? (
                      <span className="field-error" role="alert">
                        {clientForm.formState.errors.pan.message}
                      </span>
                    ) : null}
                  </label>
                  <label className="field" htmlFor="new-client-email">
                    Email (optional)
                    <input
                      id="new-client-email"
                      maxLength={254}
                      aria-invalid={Boolean(clientForm.formState.errors.email)}
                      {...clientForm.register('email')}
                      spellCheck={false}
                    />
                    {clientForm.formState.errors.email?.message ? (
                      <span className="field-error" role="alert">
                        {clientForm.formState.errors.email.message}
                      </span>
                    ) : null}
                  </label>
                  <label className="field" htmlFor="new-client-mobile">
                    Mobile (optional)
                    <input
                      id="new-client-mobile"
                      maxLength={30}
                      aria-invalid={Boolean(clientForm.formState.errors.mobile)}
                      {...clientForm.register('mobile')}
                    />
                    {clientForm.formState.errors.mobile?.message ? (
                      <span className="field-error" role="alert">
                        {clientForm.formState.errors.mobile.message}
                      </span>
                    ) : null}
                  </label>
                  {newClientError ? (
                    <p className="problem" role="alert">
                      {newClientError}
                    </p>
                  ) : null}
                  <button type="submit" className="primary" disabled={creatingClient}>
                    {creatingClient ? 'Creating client…' : 'Create client master'}
                  </button>
                </form>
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
            {profileState === 'error' && profileEtag === null ? (
              <div className="wizard-subsection">
                <p className="problem" role="alert">
                  {profileError ?? PROFILE_STATUS_LABEL.error}
                </p>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    if (selectedClient) void loadProfile(selectedClient.id);
                  }}
                >
                  Retry loading the profile
                </button>
                <button type="button" className="link" onClick={() => wizard.skipProfile()}>
                  Skip profile
                </button>
              </div>
            ) : null}

            {selectedClient && profileState !== 'loading' && profileState !== 'error' ? (
              <TaxpayerProfileForm
                key={`${selectedClient.id}:${profileEtag ?? 'unrecorded'}`}
                ref={profileFormRef}
                clientId={selectedClient.id}
                profile={profile}
                etag={profileEtag}
                onSaved={(saved, etag) => wizard.profileSaved(saved, etag)}
                onDirtyChange={setProfileDirty}
                onSavingChange={setProfileSaving}
                onReload={() => {
                  if (selectedClient) void loadProfile(selectedClient.id);
                }}
                actions={
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setProfileDirty(false);
                      wizard.skipProfile();
                    }}
                  >
                    Skip profile for this case
                  </button>
                }
              />
            ) : null}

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
                {Object.keys(profile?.profileJson ?? {}).length} stored field
                {Object.keys(profile?.profileJson ?? {}).length === 1 ? '' : 's'} preserved
                unchanged
              </dd>
            </dl>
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
                          wizard.setPeriod(item);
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
              <select id="case-purpose" {...setupForm.register('purpose')}>
                {CASE_PURPOSES.map((value) => (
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
                  aria-describedby="case-preparer-hint"
                  {...setupForm.register('preparerId')}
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
                  aria-describedby="case-reviewer-hint"
                  aria-invalid={Boolean(reviewerError)}
                  {...setupForm.register('reviewerId')}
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
            {reviewerError ? (
              <p className="problem" role="alert">
                {reviewerError}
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
                {INCOME_CATEGORIES.map((category) => {
                  const selected = incomeForm
                    .watch('incomeSourceCategories')
                    .includes(category.code);
                  return (
                    <label key={category.code} className="choice-card">
                      <input
                        type="checkbox"
                        value={category.code}
                        checked={selected}
                        onChange={() => toggleCategory(category.code)}
                      />
                      <span>
                        <strong>{category.label}</strong>
                        <span className="small muted">{category.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {incomeError ? (
              <p className="problem" role="alert">
                {incomeError}
              </p>
            ) : null}
            <p className="notice">
              Selection only: this records which categories the preparer expects to see on the case.
              It creates no income item, no amount, no tax fact and no computation. Amounts are
              entered in the case workspace after the case exists.
            </p>
            <p className="muted small">
              {categories.length === 0
                ? 'No categories selected yet. Select at least one to continue.'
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
              Creating records a Draft case assigned to the selected period, with the selected
              income categories stored as case setup. It does not confirm facts, run a computation,
              order a review or mark the case ready.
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
                <a className="primary button-link" href={`/cases/${created.id}/canvas`}>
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
