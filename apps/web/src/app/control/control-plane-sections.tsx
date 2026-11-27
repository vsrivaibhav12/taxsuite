'use client';

import type { FormEvent } from 'react';
import type { components } from '@taxsuite/api-client';
import { formatCount } from '../../lib/format-date';

type SourceArtifact = components['schemas']['SourceArtifact'];
type SourceArtifactCreate = components['schemas']['SourceArtifactCreate'];
type CaDecision = components['schemas']['CaDecision'];
type CaDecisionCreate = components['schemas']['CaDecisionCreate'];
type GoldenCaseIntake = components['schemas']['GoldenCaseIntake'];
type GoldenCaseIntakeCreate = components['schemas']['GoldenCaseIntakeCreate'];
type RecoveryControl = components['schemas']['RecoveryControl'];

type JsonRecord = Record<string, unknown>;

type SourceTransitionAction = 'archive' | 'identity-confirmation' | 'ca-confirmation';

function valueOf(form: FormEvent<HTMLFormElement>, name: string): string {
  const data = new FormData(form.currentTarget);
  return String(data.get(name) ?? '').trim();
}

function optionalValue(form: FormEvent<HTMLFormElement>, name: string): string | null {
  const value = valueOf(form, name);
  return value === '' ? null : value;
}

function toIsoDateTime(localValue: string): string {
  return new Date(localValue).toISOString();
}

function shortHash(value: string): string {
  return value.length <= 18 ? value : `${value.slice(0, 10)}…${value.slice(-6)}`;
}

function statusClass(status: string): string {
  if (['CA_CONFIRMED', 'ANSWERED', 'CA_APPROVED', 'PASSED'].includes(status)) return 'badge-ok';
  if (['BLOCKED', 'DISPUTED', 'REJECTED'].includes(status)) return 'badge-danger';
  return '';
}

function sourceActionLabel(action: SourceTransitionAction): string {
  if (action === 'archive') return 'Archive';
  if (action === 'identity-confirmation') return 'Confirm identity';
  return 'Confirm for CA';
}

export function SourcesSection(args: {
  sources: SourceArtifact[];
  canManage: boolean;
  canConfirmCa: boolean;
  disabled: boolean;
  onCreate: (input: SourceArtifactCreate) => Promise<unknown>;
  onTransition: (id: string, version: number, action: SourceTransitionAction) => Promise<unknown>;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const retrievedLocal = valueOf(event, 'retrievedAt');
    await args.onCreate({
      sourceKey: valueOf(event, 'sourceKey'),
      title: valueOf(event, 'title'),
      track: valueOf(event, 'track') as SourceArtifactCreate['track'],
      instrumentNumber: optionalValue(event, 'instrumentNumber'),
      gazetteId: optionalValue(event, 'gazetteId'),
      publicationDate: optionalValue(event, 'publicationDate'),
      officialUrl: valueOf(event, 'officialUrl'),
      localPath: optionalValue(event, 'localPath'),
      sha256: valueOf(event, 'sha256'),
      byteSize: Number(valueOf(event, 'byteSize')),
      retrievalRoute: valueOf(event, 'retrievalRoute'),
      retrievedAt: retrievedLocal ? toIsoDateTime(retrievedLocal) : '',
      applicabilitySummary: valueOf(event, 'applicabilitySummary'),
      supersedesArtifactId: optionalValue(event, 'supersedesArtifactId'),
    });
    event.currentTarget.reset();
  }

  return (
    <section className="panel" aria-labelledby="source-evidence-heading">
      <h2 id="source-evidence-heading">Source evidence vault</h2>
      <p className="muted small">
        Evidence is hash-addressed and immutable. A changed source becomes a new artefact linked to
        the version it supersedes.
      </p>

      {args.canManage ? (
        <form className="income-form-grid" onSubmit={(event) => void submit(event)}>
          <label className="field">
            Source key
            <input name="sourceKey" required minLength={2} maxLength={80} placeholder="FA-2026" />
          </label>
          <label className="field">
            Title
            <input name="title" required maxLength={240} />
          </label>
          <label className="field">
            Track
            <select name="track" required defaultValue="ACT_1961">
              <option value="ACT_1961">AY / Act 1961</option>
              <option value="ACT_2025">TY / Act 2025</option>
              <option value="BOTH">Both tracks</option>
            </select>
          </label>
          <label className="field">
            Official URL
            <input name="officialUrl" required type="url" maxLength={1000} />
          </label>
          <label className="field">
            SHA-256
            <input name="sha256" required pattern="[0-9a-f]{64}" minLength={64} maxLength={64} />
          </label>
          <label className="field">
            Bytes
            <input name="byteSize" required type="number" min={1} />
          </label>
          <label className="field">
            Retrieved at
            <input
              name="retrievedAt"
              required
              type="datetime-local"
              defaultValue={new Date().toISOString().slice(0, 16)}
            />
          </label>
          <label className="field">
            Retrieval route
            <input name="retrievalRoute" required minLength={3} maxLength={500} />
          </label>
          <label className="field">
            Instrument number
            <input name="instrumentNumber" maxLength={120} />
          </label>
          <label className="field">
            Gazette ID
            <input name="gazetteId" maxLength={120} />
          </label>
          <label className="field">
            Publication date
            <input name="publicationDate" type="date" />
          </label>
          <label className="field">
            Local path
            <input name="localPath" maxLength={500} />
          </label>
          <label className="field field-wide">
            Applicability summary
            <textarea name="applicabilitySummary" rows={2} maxLength={4000} />
          </label>
          <label className="field field-wide">
            Supersedes artefact id
            <input name="supersedesArtifactId" type="text" />
          </label>
          <button className="primary" type="submit" disabled={args.disabled}>
            Record source evidence
          </button>
        </form>
      ) : null}

      <div className="table-scroll">
        <table className="trace-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Track</th>
              <th scope="col">Hash / bytes</th>
              <th scope="col">Identity</th>
              <th scope="col">CA</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {args.sources.map((source) => {
              const actions: SourceTransitionAction[] = [];
              if (args.canManage && source.status === 'RESEARCH_RETRIEVED') actions.push('archive');
              if (args.canManage && source.status === 'ARCHIVED')
                actions.push('identity-confirmation');
              if (args.canConfirmCa && source.status === 'IDENTITY_CONFIRMED') {
                actions.push('ca-confirmation');
              }
              return (
                <tr key={source.id}>
                  <td>
                    <strong>{source.sourceKey}</strong>
                    <div className="small muted">{source.title}</div>
                    <div className="small muted">{source.officialUrl}</div>
                  </td>
                  <td>{source.track.replace('_', ' ')}</td>
                  <td>
                    <code title={source.sha256}>{shortHash(source.sha256)}</code>
                    <div className="small muted">{formatCount(source.byteSize)} bytes</div>
                  </td>
                  <td>
                    {source.identityCheckedBy ? (
                      <span className="small">Checked v{source.version}</span>
                    ) : (
                      <span className="small muted">Not confirmed</span>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${statusClass(source.caStatus)}`}>
                      {source.caStatus}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${statusClass(source.status)}`}>{source.status}</span>
                  </td>
                  <td>
                    {actions.map((action) => (
                      <button
                        key={action}
                        className="link"
                        type="button"
                        disabled={args.disabled}
                        onClick={() => void args.onTransition(source.id, source.version, action)}
                      >
                        {sourceActionLabel(action)}
                      </button>
                    ))}
                    {actions.length === 0 ? <span className="small muted">No action</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function CaDecisionsSection(args: {
  decisions: CaDecision[];
  sources: SourceArtifact[];
  canCreate: boolean;
  canDecide: boolean;
  disabled: boolean;
  onCreate: (input: CaDecisionCreate) => Promise<unknown>;
  onDecide: (
    id: string,
    version: number,
    status: 'ANSWERED' | 'DISPUTED' | 'SUPERSEDED',
    rationale: string,
  ) => Promise<unknown>;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const sourceIds = valueOf(event, 'sourceArtifactIds')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    await args.onCreate({
      decisionCode: valueOf(event, 'decisionCode'),
      track: valueOf(event, 'track') as CaDecisionCreate['track'],
      title: valueOf(event, 'title'),
      question: valueOf(event, 'question'),
      proposedAnswer: valueOf(event, 'proposedAnswer'),
      ...(sourceIds.length > 0 ? { sourceArtifactIds: sourceIds } : {}),
    });
    event.currentTarget.reset();
  }

  async function decide(
    decision: CaDecision,
    status: 'ANSWERED' | 'DISPUTED' | 'SUPERSEDED',
  ): Promise<void> {
    const rationale =
      window.prompt(
        `${status} rationale (required for answered/disputed):`,
        decision.proposedAnswer,
      ) ?? '';
    await args.onDecide(decision.id, decision.version, status, rationale.trim());
  }

  return (
    <section className="panel" aria-labelledby="ca-decisions-heading">
      <h2 id="ca-decisions-heading">CA decision register</h2>
      <p className="muted small">
        A requester cannot answer their own question. Answers require reviewer or partner authority.
      </p>

      {args.canCreate ? (
        <form className="income-form-grid" onSubmit={(event) => void submit(event)}>
          <label className="field">
            Decision code
            <input name="decisionCode" required minLength={2} maxLength={60} placeholder="Q1" />
          </label>
          <label className="field">
            Track
            <select name="track" required defaultValue="ACT_1961">
              <option value="ACT_1961">AY / Act 1961</option>
              <option value="ACT_2025">TY / Act 2025</option>
              <option value="BOTH">Both tracks</option>
            </select>
          </label>
          <label className="field field-wide">
            Title
            <input name="title" required maxLength={240} />
          </label>
          <label className="field field-wide">
            Question
            <textarea name="question" required rows={3} maxLength={4000} />
          </label>
          <label className="field field-wide">
            Proposed answer
            <textarea name="proposedAnswer" rows={3} maxLength={8000} />
          </label>
          <label className="field field-wide">
            Source artefact ids (comma-separated)
            <input name="sourceArtifactIds" placeholder="optional UUIDs" />
          </label>
          <button className="primary" type="submit" disabled={args.disabled}>
            Create decision request
          </button>
        </form>
      ) : null}

      <div className="table-scroll">
        <table className="trace-table">
          <thead>
            <tr>
              <th scope="col">Decision</th>
              <th scope="col">Track</th>
              <th scope="col">Question</th>
              <th scope="col">Status</th>
              <th scope="col">Decision</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {args.decisions.map((decision) => (
              <tr key={decision.id}>
                <td>
                  <strong>{decision.decisionCode}</strong>
                  <div className="small muted">{decision.title}</div>
                  <div className="small muted">
                    {decision.sourceArtifactIds.length} linked source(s)
                  </div>
                </td>
                <td>{decision.track.replace('_', ' ')}</td>
                <td>
                  {decision.question}
                  {decision.proposedAnswer ? (
                    <div className="small muted">Proposal: {decision.proposedAnswer}</div>
                  ) : null}
                </td>
                <td>
                  <span className={`badge ${statusClass(decision.status)}`}>{decision.status}</span>
                </td>
                <td>
                  {decision.rationale ? (
                    <>
                      <div>{decision.rationale}</div>
                      <div className="small muted">v{decision.version}</div>
                    </>
                  ) : (
                    <span className="small muted">Undecided</span>
                  )}
                </td>
                <td>
                  {args.canDecide &&
                  (decision.status === 'OPEN' || decision.status === 'DISPUTED') ? (
                    <>
                      <button
                        className="link"
                        type="button"
                        disabled={args.disabled}
                        onClick={() => void decide(decision, 'ANSWERED')}
                      >
                        Answer
                      </button>{' '}
                      <button
                        className="link"
                        type="button"
                        disabled={args.disabled}
                        onClick={() => void decide(decision, 'DISPUTED')}
                      >
                        Dispute
                      </button>
                    </>
                  ) : (
                    <span className="small muted">No action</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {args.sources.length === 0 ? (
        <p className="small muted">Record source evidence before linking it to decisions.</p>
      ) : null}
    </section>
  );
}

export function GoldenCasesSection(args: {
  cases: GoldenCaseIntake[];
  canCreate: boolean;
  canDecide: boolean;
  disabled: boolean;
  onCreate: (input: GoldenCaseIntakeCreate) => Promise<unknown>;
  onExpected: (id: string, version: number, expectedValues: JsonRecord) => Promise<unknown>;
  onDecide: (
    id: string,
    version: number,
    status: 'CA_APPROVED' | 'REJECTED',
    note: string,
  ) => Promise<unknown>;
}) {
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const expectedText = valueOf(event, 'expectedValues');
    let expectedValues: JsonRecord = {};
    if (expectedText) {
      const parsed: unknown = JSON.parse(expectedText);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Expected values must be a JSON object');
      }
      expectedValues = parsed as JsonRecord;
    }
    await args.onCreate({
      fixtureId: valueOf(event, 'fixtureId'),
      caseLabel: valueOf(event, 'caseLabel'),
      framework: valueOf(event, 'framework') as GoldenCaseIntakeCreate['framework'],
      periodCode: valueOf(event, 'periodCode'),
      formCode: valueOf(event, 'formCode'),
      authorizationReference: valueOf(event, 'authorizationReference'),
      anonymisationAttestation: valueOf(event, 'anonymisationAttestation'),
      sourceLineage: valueOf(event, 'sourceLineage'),
      expectedValues,
    });
    event.currentTarget.reset();
  }

  async function recordExpected(intake: GoldenCaseIntake): Promise<void> {
    const current = JSON.stringify(intake.expectedValues, null, 2);
    const text = window.prompt('Independent expected values as a JSON object:', current);
    if (text === null) return;
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Expected values must be a JSON object');
    }
    await args.onExpected(intake.id, intake.version, parsed as JsonRecord);
  }

  async function decide(
    intake: GoldenCaseIntake,
    status: 'CA_APPROVED' | 'REJECTED',
  ): Promise<void> {
    const note = window.prompt(`${status} note:`, intake.caNote) ?? '';
    await args.onDecide(intake.id, intake.version, status, note.trim());
  }

  return (
    <section className="panel" aria-labelledby="golden-cases-heading">
      <h2 id="golden-cases-heading">Golden-case intake and approval</h2>
      <p className="muted small">
        Start with five representative cases. Expected values must be independently derived before
        CA approval; the submitter cannot approve their own intake.
      </p>

      {args.canCreate ? (
        <form className="income-form-grid" onSubmit={(event) => void submit(event)}>
          <label className="field">
            Fixture id
            <input name="fixtureId" required minLength={4} maxLength={120} />
          </label>
          <label className="field">
            Case label
            <input name="caseLabel" required maxLength={240} />
          </label>
          <label className="field">
            Framework
            <select name="framework" required defaultValue="ACT_1961">
              <option value="ACT_1961">AY / Act 1961</option>
              <option value="ACT_2025">TY / Act 2025</option>
            </select>
          </label>
          <label className="field">
            Period
            <input name="periodCode" required defaultValue="AY2026-27" maxLength={24} />
          </label>
          <label className="field">
            Form
            <input name="formCode" required defaultValue="ITR-1" maxLength={20} />
          </label>
          <label className="field">
            Authorisation reference
            <input name="authorizationReference" required minLength={3} maxLength={500} />
          </label>
          <label className="field field-wide">
            Anonymisation attestation
            <textarea name="anonymisationAttestation" required rows={3} maxLength={4000} />
          </label>
          <label className="field field-wide">
            Source lineage
            <textarea name="sourceLineage" rows={2} maxLength={4000} />
          </label>
          <label className="field field-wide">
            Expected values (optional JSON object)
            <textarea
              name="expectedValues"
              rows={4}
              placeholder='{"grossTotalIncome":"1200000.00"}'
            />
          </label>
          <button className="primary" type="submit" disabled={args.disabled}>
            Create golden-case intake
          </button>
        </form>
      ) : null}

      <div className="table-scroll">
        <table className="trace-table">
          <thead>
            <tr>
              <th scope="col">Fixture</th>
              <th scope="col">Track / form</th>
              <th scope="col">Attestation</th>
              <th scope="col">Expected</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {args.cases.map((intake) => (
              <tr key={intake.id}>
                <td>
                  <strong>{intake.fixtureId}</strong>
                  <div className="small muted">{intake.caseLabel}</div>
                  <code title={intake.payloadHash}>{shortHash(intake.payloadHash)}</code>
                </td>
                <td>
                  {intake.periodCode}
                  <div className="small muted">
                    {intake.framework.replace('_', ' ')} · {intake.formCode}
                  </div>
                </td>
                <td>
                  {intake.anonymisationAttestation}
                  <div className="small muted">{intake.authorizationReference}</div>
                </td>
                <td>
                  {intake.expectedResultStatus === 'INDEPENDENTLY_DERIVED' ? (
                    <code>{JSON.stringify(intake.expectedValues)}</code>
                  ) : (
                    <span className="small muted">Not recorded</span>
                  )}
                </td>
                <td>
                  <span className={`badge ${statusClass(intake.status)}`}>{intake.status}</span>
                  {intake.caNote ? <div className="small muted">{intake.caNote}</div> : null}
                </td>
                <td>
                  {args.canCreate &&
                  (intake.status === 'INTAKE' || intake.status === 'ANONYMISED') ? (
                    <button
                      className="link"
                      type="button"
                      disabled={args.disabled}
                      onClick={() => void recordExpected(intake)}
                    >
                      Record expected
                    </button>
                  ) : null}
                  {args.canDecide && intake.status === 'EXPECTED_RECORDED' ? (
                    <>
                      {' '}
                      <button
                        className="link"
                        type="button"
                        disabled={args.disabled}
                        onClick={() => void decide(intake, 'CA_APPROVED')}
                      >
                        Approve
                      </button>{' '}
                      <button
                        className="link"
                        type="button"
                        disabled={args.disabled}
                        onClick={() => void decide(intake, 'REJECTED')}
                      >
                        Reject
                      </button>
                    </>
                  ) : null}
                  {intake.status !== 'INTAKE' &&
                  intake.status !== 'ANONYMISED' &&
                  intake.status !== 'EXPECTED_RECORDED' ? (
                    <span className="small muted">Decided</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RecoveryControlsSection(args: {
  controls: RecoveryControl[];
  canUpdate: boolean;
  disabled: boolean;
  onUpdate: (
    id: string,
    version: number,
    requiredStatus: 'NOT_STARTED' | 'IN_PROGRESS' | 'PASSED' | 'BLOCKED',
    evidenceReference: string,
  ) => Promise<unknown>;
}) {
  async function submit(
    event: FormEvent<HTMLFormElement>,
    control: RecoveryControl,
  ): Promise<void> {
    event.preventDefault();
    await args.onUpdate(
      control.id,
      control.version,
      valueOf(event, 'requiredStatus') as 'NOT_STARTED' | 'IN_PROGRESS' | 'PASSED' | 'BLOCKED',
      valueOf(event, 'evidenceReference'),
    );
  }

  return (
    <section className="panel" aria-labelledby="recovery-controls-heading">
      <h2 id="recovery-controls-heading">OPS-001 recovery controls</h2>
      <p className="muted small">
        A control can be marked passed only with evidence. Off-machine backup and restore evidence
        remains owner-approved and is not simulated by this screen.
      </p>
      <div className="table-scroll">
        <table className="trace-table">
          <thead>
            <tr>
              <th scope="col">Control</th>
              <th scope="col">Status</th>
              <th scope="col">Evidence</th>
              <th scope="col">Update</th>
            </tr>
          </thead>
          <tbody>
            {args.controls.map((control) => (
              <tr key={control.id}>
                <td>
                  <strong>{control.title}</strong>
                  <div className="small muted">{control.description}</div>
                </td>
                <td>
                  <span className={`badge ${statusClass(control.requiredStatus)}`}>
                    {control.requiredStatus}
                  </span>
                  {control.testedAt ? (
                    <div className="small muted">Tested {control.testedAt}</div>
                  ) : null}
                </td>
                <td>{control.evidenceReference || <span className="small muted">None</span>}</td>
                <td>
                  {args.canUpdate ? (
                    <form onSubmit={(event) => void submit(event, control)}>
                      <label className="field">
                        Status
                        <select name="requiredStatus" defaultValue={control.requiredStatus}>
                          <option value="NOT_STARTED">Not started</option>
                          <option value="IN_PROGRESS">In progress</option>
                          <option value="PASSED">Passed</option>
                          <option value="BLOCKED">Blocked</option>
                        </select>
                      </label>
                      <label className="field">
                        Evidence
                        <input
                          name="evidenceReference"
                          defaultValue={control.evidenceReference}
                          maxLength={1000}
                        />
                      </label>
                      <button className="link" type="submit" disabled={args.disabled}>
                        Save
                      </button>
                    </form>
                  ) : (
                    <span className="small muted">Read only</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
