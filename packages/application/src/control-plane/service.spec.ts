import { describe, expect, it } from 'vitest';
import type {
  CaDecisionCreateInput,
  CaDecisionRecord,
  ControlPlaneRepository,
  GoldenCaseCreateInput,
  GoldenCaseRecord,
  RecoveryControlRecord,
  SourceArtifactCreateInput,
  SourceArtifactRecord,
} from './types';
import { ControlPlaneService, RECOVERY_CONTROL_DEFAULTS, goldenPayloadHash } from './service';

const FIRM = '11111111-1111-4111-8111-111111111111';
const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PARTNER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PREPARER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REVIEWER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const SOURCE_INPUT: SourceArtifactCreateInput = {
  sourceKey: 'FA-2026',
  title: 'Finance Act 2026',
  track: 'ACT_1961',
  officialUrl: 'https://egazette.gov.in/WriteReadData/2026/271439.pdf',
  sha256: 'f01136356e61b2534328153941a68f13afd06fe8587d347757c89101d9cc564f',
  byteSize: 1_600_615,
  retrievalRoute: 'official e-Gazette research retrieval',
  retrievedAt: '2026-11-23T14:49:19.000Z',
};

function actor(userId: string, roles: string[]) {
  return { firmId: FIRM, userId, roles };
}

class MemoryControlPlaneRepository implements ControlPlaneRepository {
  sources: SourceArtifactRecord[] = [];
  decisions: CaDecisionRecord[] = [];
  goldenCases: GoldenCaseRecord[] = [];
  recoveryControls: RecoveryControlRecord[] = [];

  async listSources(): Promise<SourceArtifactRecord[]> {
    return this.sources.map((item) => ({ ...item }));
  }

  async findSource(_firmId: string, sourceId: string): Promise<SourceArtifactRecord | null> {
    const found = this.sources.find((item) => item.id === sourceId);
    return found ? { ...found } : null;
  }

  async createSource(
    _firmId: string,
    actorId: string,
    input: SourceArtifactCreateInput,
  ): Promise<SourceArtifactRecord> {
    const source: SourceArtifactRecord = {
      id: `source-${this.sources.length + 1}`,
      instrumentNumber: null,
      gazetteId: null,
      publicationDate: null,
      localPath: null,
      identityCheckedBy: null,
      identityCheckedAt: null,
      caStatus: 'NOT_CONFIRMED',
      caCheckedBy: null,
      caCheckedAt: null,
      applicabilitySummary: '',
      supersedesArtifactId: null,
      status: 'RESEARCH_RETRIEVED',
      version: 1,
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
      retrievedBy: actorId,
      ...input,
    };
    this.sources.push(source);
    return { ...source };
  }

  async transitionSource(
    _firmId: string,
    actorId: string,
    sourceId: string,
    expectedVersion: number,
    action: 'ARCHIVE' | 'CONFIRM_IDENTITY' | 'CONFIRM_CA',
  ): Promise<SourceArtifactRecord> {
    const source = this.sources.find((item) => item.id === sourceId);
    if (!source) throw new Error('not found');
    if (source.version !== expectedVersion) throw new Error('stale');
    if (action === 'ARCHIVE') source.status = 'ARCHIVED';
    if (action === 'CONFIRM_IDENTITY') {
      source.status = 'IDENTITY_CONFIRMED';
      source.identityCheckedBy = actorId;
      source.identityCheckedAt = '2026-11-23T00:00:01.000Z';
    }
    if (action === 'CONFIRM_CA') {
      source.status = 'CA_CONFIRMED';
      source.caStatus = 'CA_CONFIRMED';
      source.caCheckedBy = actorId;
      source.caCheckedAt = '2026-11-23T00:00:02.000Z';
    }
    source.version += 1;
    return { ...source };
  }

  async listDecisions(): Promise<CaDecisionRecord[]> {
    return this.decisions.map((item) => ({
      ...item,
      sourceArtifactIds: [...item.sourceArtifactIds],
    }));
  }

  async findDecision(_firmId: string, decisionId: string): Promise<CaDecisionRecord | null> {
    const found = this.decisions.find((item) => item.id === decisionId);
    return found ? { ...found, sourceArtifactIds: [...found.sourceArtifactIds] } : null;
  }

  async createDecision(
    _firmId: string,
    actorId: string,
    input: CaDecisionCreateInput,
  ): Promise<CaDecisionRecord> {
    const decision: CaDecisionRecord = {
      id: `decision-${this.decisions.length + 1}`,
      proposedAnswer: '',
      status: 'OPEN',
      sourceArtifactIds: input.sourceArtifactIds ?? [],
      createdBy: actorId,
      decidedBy: null,
      decidedAt: null,
      rationale: '',
      version: 1,
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
      ...input,
    };
    this.decisions.push(decision);
    return { ...decision, sourceArtifactIds: [...decision.sourceArtifactIds] };
  }

  async decideDecision(
    _firmId: string,
    decisionId: string,
    expectedVersion: number,
    status: 'ANSWERED' | 'DISPUTED' | 'SUPERSEDED',
    rationale: string,
    actorId: string,
  ): Promise<CaDecisionRecord> {
    const decision = this.decisions.find((item) => item.id === decisionId);
    if (!decision) throw new Error('not found');
    if (decision.version !== expectedVersion) throw new Error('stale');
    decision.status = status;
    decision.rationale = rationale;
    decision.decidedBy = actorId;
    decision.decidedAt = '2026-11-23T00:00:03.000Z';
    decision.version += 1;
    return { ...decision, sourceArtifactIds: [...decision.sourceArtifactIds] };
  }

  async listGoldenCases(): Promise<GoldenCaseRecord[]> {
    return this.goldenCases.map((item) => ({
      ...item,
      expectedValues: { ...item.expectedValues },
    }));
  }

  async findGoldenCase(_firmId: string, intakeId: string): Promise<GoldenCaseRecord | null> {
    const found = this.goldenCases.find((item) => item.id === intakeId);
    return found ? { ...found, expectedValues: { ...found.expectedValues } } : null;
  }

  async createGoldenCase(
    _firmId: string,
    actorId: string,
    input: GoldenCaseCreateInput,
    payloadHash: string,
  ): Promise<GoldenCaseRecord> {
    const intake: GoldenCaseRecord = {
      id: `golden-${this.goldenCases.length + 1}`,
      sourceLineage: '',
      expectedResultStatus: 'NOT_RECORDED',
      expectedValues: input.expectedValues ?? {},
      status: 'INTAKE',
      submittedBy: actorId,
      caCheckedBy: null,
      caCheckedAt: null,
      caNote: '',
      payloadHash,
      version: 1,
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
      ...input,
    };
    this.goldenCases.push(intake);
    return { ...intake, expectedValues: { ...intake.expectedValues } };
  }

  async recordGoldenExpectedValues(
    _firmId: string,
    intakeId: string,
    expectedVersion: number,
    expectedValues: Record<string, unknown>,
    payloadHash: string,
  ): Promise<GoldenCaseRecord> {
    const intake = this.goldenCases.find((item) => item.id === intakeId);
    if (!intake) throw new Error('not found');
    if (intake.version !== expectedVersion) throw new Error('stale');
    intake.expectedResultStatus = 'INDEPENDENTLY_DERIVED';
    intake.expectedValues = expectedValues;
    intake.payloadHash = payloadHash;
    intake.status = 'EXPECTED_RECORDED';
    intake.version += 1;
    return { ...intake, expectedValues: { ...intake.expectedValues } };
  }

  async decideGoldenCase(
    _firmId: string,
    intakeId: string,
    expectedVersion: number,
    status: 'CA_APPROVED' | 'REJECTED',
    note: string,
    actorId: string,
  ): Promise<GoldenCaseRecord> {
    const intake = this.goldenCases.find((item) => item.id === intakeId);
    if (!intake) throw new Error('not found');
    if (intake.version !== expectedVersion) throw new Error('stale');
    intake.status = status;
    intake.caNote = note;
    intake.caCheckedBy = actorId;
    intake.caCheckedAt = '2026-11-23T00:00:04.000Z';
    intake.version += 1;
    return { ...intake, expectedValues: { ...intake.expectedValues } };
  }

  async ensureRecoveryControls(): Promise<void> {
    for (const control of RECOVERY_CONTROL_DEFAULTS) {
      if (!this.recoveryControls.some((item) => item.controlKey === control.controlKey)) {
        this.recoveryControls.push({
          id: `recovery-${control.controlKey}`,
          requiredStatus: 'NOT_STARTED',
          evidenceReference: '',
          testedBy: null,
          testedAt: null,
          version: 1,
          createdAt: '2026-11-23T00:00:00.000Z',
          updatedAt: '2026-11-23T00:00:00.000Z',
          ...control,
        });
      }
    }
  }

  async listRecoveryControls(): Promise<RecoveryControlRecord[]> {
    return this.recoveryControls.map((item) => ({ ...item }));
  }

  async updateRecoveryControl(
    _firmId: string,
    controlId: string,
    expectedVersion: number,
    status: 'NOT_STARTED' | 'IN_PROGRESS' | 'PASSED' | 'BLOCKED',
    evidenceReference: string,
    actorId: string,
  ): Promise<RecoveryControlRecord> {
    const control = this.recoveryControls.find((item) => item.id === controlId);
    if (!control) throw new Error('not found');
    if (control.version !== expectedVersion) throw new Error('stale');
    control.requiredStatus = status;
    control.evidenceReference = evidenceReference;
    control.testedBy = actorId;
    control.testedAt = '2026-11-23T00:00:05.000Z';
    control.version += 1;
    return { ...control };
  }
}

function service(repo = new MemoryControlPlaneRepository()) {
  return { repo, service: new ControlPlaneService(repo) };
}

describe('ControlPlaneService', () => {
  it('records source evidence and walks archive, identity and CA states', async () => {
    const { service: control } = service();
    const source = await control.createSource(actor(ADMIN, ['ADMIN']), SOURCE_INPUT);
    expect(source.status).toBe('RESEARCH_RETRIEVED');

    const archived = await control.transitionSource(
      actor(ADMIN, ['ADMIN']),
      source.id,
      source.version,
      'ARCHIVE',
    );
    const identity = await control.transitionSource(
      actor(PARTNER, ['PARTNER']),
      source.id,
      archived.version,
      'CONFIRM_IDENTITY',
    );
    const confirmed = await control.transitionSource(
      actor(REVIEWER, ['REVIEWER']),
      source.id,
      identity.version,
      'CONFIRM_CA',
    );

    expect(confirmed.status).toBe('CA_CONFIRMED');
    expect(confirmed.caStatus).toBe('CA_CONFIRMED');
    expect(confirmed.identityCheckedBy).toBe(PARTNER);
    expect(confirmed.caCheckedBy).toBe(REVIEWER);
  });

  it('refuses source evidence writes from read-only actors', async () => {
    const { service: control } = service();
    await expect(
      control.createSource(actor(PREPARER, ['TAX_PREPARER']), SOURCE_INPUT),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('requires an independent reviewer to answer a CA question', async () => {
    const { service: control } = service();
    const decision = await control.createDecision(actor(PREPARER, ['TAX_PREPARER']), {
      decisionCode: 'Q1',
      track: 'ACT_1961',
      title: 'Retrieval route',
      question: 'Which retrieval route is permitted?',
    });

    await expect(
      control.decideDecision(
        actor(PREPARER, ['TAX_PREPARER', 'REVIEWER']),
        decision.id,
        decision.version,
        'ANSWERED',
        'owner retrieval',
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const answered = await control.decideDecision(
      actor(REVIEWER, ['REVIEWER']),
      decision.id,
      decision.version,
      'ANSWERED',
      'manual owner retrieval from an official host',
    );
    expect(answered.status).toBe('ANSWERED');
    expect(answered.decidedBy).toBe(REVIEWER);
  });

  it('requires independent expected values before CA golden-case approval', async () => {
    const { service: control } = service();
    const intake = await control.createGoldenCase(actor(PREPARER, ['TAX_PREPARER']), {
      fixtureId: 'GOLD-AY2026-ITR-1-001',
      caseLabel: 'Synthetic salary baseline',
      framework: 'ACT_1961',
      periodCode: 'AY2026-27',
      formCode: 'ITR-1',
      authorizationReference: 'AUTHORISED-SYNTHETIC',
      anonymisationAttestation: 'No real identifiers are present.',
      sourceLineage: 'Synthetic engineering candidate',
    });

    await expect(
      control.decideGoldenCase(
        actor(REVIEWER, ['REVIEWER']),
        intake.id,
        intake.version,
        'CA_APPROVED',
        'approved',
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const withExpected = await control.recordGoldenExpectedValues(
      actor(PREPARER, ['TAX_PREPARER']),
      intake.id,
      intake.version,
      { grossTotalIncome: '1200000.00', netPayableOrRefund: '25000.00' },
    );
    const approved = await control.decideGoldenCase(
      actor(REVIEWER, ['REVIEWER']),
      intake.id,
      withExpected.version,
      'CA_APPROVED',
      'Expected values independently recomputed.',
    );
    expect(approved.status).toBe('CA_APPROVED');
    expect(approved.payloadHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('requires evidence before marking a recovery control passed', async () => {
    const { service: control } = service();
    const controls = await control.listRecoveryControls(actor(ADMIN, ['ADMIN']));
    const node22 = controls.items.find((item) => item.controlKey === 'NODE22_PDF_TIMEOUT');
    expect(node22).toBeDefined();

    await expect(
      control.updateRecoveryControl(
        actor(ADMIN, ['ADMIN']),
        node22!.id,
        node22!.version,
        'PASSED',
        '',
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const passed = await control.updateRecoveryControl(
      actor(ADMIN, ['ADMIN']),
      node22!.id,
      node22!.version,
      'PASSED',
      'docs/runtime-matrix Node 22 rerun evidence',
    );
    expect(passed.requiredStatus).toBe('PASSED');
    expect(passed.testedBy).toBe(ADMIN);
  });

  it('reports Stage 0B readiness blockers without green-washing missing evidence', async () => {
    const { service: control } = service();
    const readiness = await control.readiness(actor(ADMIN, ['ADMIN']));
    expect(readiness.stage0bStatus).toBe('BLOCKED');
    expect(readiness.blockers.join(' ')).toContain('golden case');
    expect(readiness.blockers.join(' ')).toContain('recovery controls');
  });

  it('computes a stable canonical golden payload hash', () => {
    const first = goldenPayloadHash({
      fixtureId: 'GOLD-1',
      caseLabel: 'Case',
      framework: 'ACT_1961',
      periodCode: 'AY2026-27',
      formCode: 'ITR-1',
      authorizationReference: 'AUTH',
      anonymisationAttestation: 'ATTEST',
      sourceLineage: 'LINEAGE',
      expectedValues: { a: 1, b: { c: 2, d: [3] } },
    });
    const second = goldenPayloadHash({
      fixtureId: 'GOLD-1',
      caseLabel: 'Case',
      framework: 'ACT_1961',
      periodCode: 'AY2026-27',
      formCode: 'ITR-1',
      authorizationReference: 'AUTH',
      anonymisationAttestation: 'ATTEST',
      sourceLineage: 'LINEAGE',
      expectedValues: { b: { d: [3], c: 2 }, a: 1 },
    });
    expect(second).toBe(first);
  });
});
