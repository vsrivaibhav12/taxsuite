import type {
  CaDecisionCreateInput,
  CaDecisionRecord,
  CaDecisionStatus,
  ControlPlaneRepository,
  ControlPlaneTrack,
  GoldenCaseCreateInput,
  GoldenCaseRecord,
  RecoveryControlDefault,
  RecoveryControlRecord,
  RecoveryControlStatus,
  SourceArtifactCreateInput,
  SourceArtifactRecord,
} from '@taxsuite/application';
import { ServiceError } from '@taxsuite/application';
import type { UUID } from '@taxsuite/domain';
import type { Pool } from 'pg';
import { withTenant } from './tenant';

interface SourceArtifactRow {
  id: string;
  source_key: string;
  title: string;
  track: ControlPlaneTrack;
  instrument_number: string | null;
  gazette_id: string | null;
  publication_date: Date | null;
  official_url: string;
  local_path: string | null;
  sha256: string;
  byte_size: string | number;
  retrieval_route: string;
  retrieved_at: Date;
  retrieved_by: string;
  identity_checked_by: string | null;
  identity_checked_at: Date | null;
  ca_status: 'NOT_CONFIRMED' | 'CA_CONFIRMED';
  ca_checked_by: string | null;
  ca_checked_at: Date | null;
  applicability_summary: string;
  status: SourceArtifactRecord['status'];
  supersedes_artifact_id: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface CaDecisionRow {
  id: string;
  decision_code: string;
  track: ControlPlaneTrack;
  title: string;
  question: string;
  proposed_answer: string;
  status: CaDecisionStatus;
  source_artifact_ids: string[] | null;
  created_by: string;
  decided_by: string | null;
  decided_at: Date | null;
  rationale: string;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface GoldenCaseRow {
  id: string;
  fixture_id: string;
  case_label: string;
  framework: 'ACT_1961' | 'ACT_2025';
  period_code: string;
  form_code: string;
  authorization_reference: string;
  anonymisation_attestation: string;
  source_lineage: string;
  expected_result_status: 'NOT_RECORDED' | 'INDEPENDENTLY_DERIVED';
  expected_values: unknown;
  status: GoldenCaseRecord['status'];
  submitted_by: string;
  ca_checked_by: string | null;
  ca_checked_at: Date | null;
  ca_note: string;
  payload_hash: string;
  version: number;
  created_at: Date;
  updated_at: Date;
}

interface RecoveryControlRow {
  id: string;
  control_key: string;
  title: string;
  description: string;
  required_status: RecoveryControlStatus;
  evidence_reference: string;
  tested_by: string | null;
  tested_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function isoDate(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}

function isoDateTime(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function mapSource(row: SourceArtifactRow): SourceArtifactRecord {
  return {
    id: row.id,
    sourceKey: row.source_key,
    title: row.title,
    track: row.track,
    instrumentNumber: row.instrument_number,
    gazetteId: row.gazette_id,
    publicationDate: isoDate(row.publication_date),
    officialUrl: row.official_url,
    localPath: row.local_path,
    sha256: row.sha256,
    byteSize: Number(row.byte_size),
    retrievalRoute: row.retrieval_route,
    retrievedAt: row.retrieved_at.toISOString(),
    retrievedBy: row.retrieved_by,
    identityCheckedBy: row.identity_checked_by,
    identityCheckedAt: isoDateTime(row.identity_checked_at),
    caStatus: row.ca_status,
    caCheckedBy: row.ca_checked_by,
    caCheckedAt: isoDateTime(row.ca_checked_at),
    applicabilitySummary: row.applicability_summary,
    status: row.status,
    supersedesArtifactId: row.supersedes_artifact_id,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapDecision(row: CaDecisionRow): CaDecisionRecord {
  return {
    id: row.id,
    decisionCode: row.decision_code,
    track: row.track,
    title: row.title,
    question: row.question,
    proposedAnswer: row.proposed_answer,
    status: row.status,
    sourceArtifactIds: row.source_artifact_ids ?? [],
    createdBy: row.created_by,
    decidedBy: row.decided_by,
    decidedAt: isoDateTime(row.decided_at),
    rationale: row.rationale,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapGoldenCase(row: GoldenCaseRow): GoldenCaseRecord {
  return {
    id: row.id,
    fixtureId: row.fixture_id,
    caseLabel: row.case_label,
    framework: row.framework,
    periodCode: row.period_code,
    formCode: row.form_code,
    authorizationReference: row.authorization_reference,
    anonymisationAttestation: row.anonymisation_attestation,
    sourceLineage: row.source_lineage,
    expectedResultStatus: row.expected_result_status,
    expectedValues: (row.expected_values ?? {}) as Record<string, unknown>,
    status: row.status,
    submittedBy: row.submitted_by,
    caCheckedBy: row.ca_checked_by,
    caCheckedAt: isoDateTime(row.ca_checked_at),
    caNote: row.ca_note,
    payloadHash: row.payload_hash,
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapRecoveryControl(row: RecoveryControlRow): RecoveryControlRecord {
  return {
    id: row.id,
    controlKey: row.control_key,
    title: row.title,
    description: row.description,
    requiredStatus: row.required_status,
    evidenceReference: row.evidence_reference,
    testedBy: row.tested_by,
    testedAt: isoDateTime(row.tested_at),
    version: row.version,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

function duplicate(message: string): ServiceError {
  return new ServiceError('CONFLICT', message);
}

function precondition(subject: string): ServiceError {
  return new ServiceError(
    'PRECONDITION_FAILED',
    `${subject} changed since it was read; reload and retry`,
  );
}

function invalidTransition(subject: string, status: string): ServiceError {
  return new ServiceError('CONFLICT', `${subject} is ${status}`, [
    { path: '/status', code: 'INVALID_STATE', message: `${subject} is ${status}` },
  ]);
}

export class PgControlPlaneRepository implements ControlPlaneRepository {
  constructor(private readonly pool: Pool) {}

  async listSources(firmId: UUID): Promise<SourceArtifactRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<SourceArtifactRow>(
        `SELECT * FROM source_artifacts
          ORDER BY source_key, retrieved_at DESC, created_at DESC`,
      );
      return rows.map(mapSource);
    });
  }

  async findSource(firmId: UUID, sourceId: UUID): Promise<SourceArtifactRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<SourceArtifactRow>(
        'SELECT * FROM source_artifacts WHERE id = $1',
        [sourceId],
      );
      return rows[0] ? mapSource(rows[0]) : null;
    });
  }

  async createSource(
    firmId: UUID,
    actorId: UUID,
    input: SourceArtifactCreateInput,
  ): Promise<SourceArtifactRecord> {
    try {
      return await withTenant(this.pool, firmId, async (client) => {
        const { rows } = await client.query<SourceArtifactRow>(
          `INSERT INTO source_artifacts (
             firm_id, source_key, title, track, instrument_number, gazette_id,
             publication_date, official_url, local_path, sha256, byte_size,
             retrieval_route, retrieved_at, retrieved_by, applicability_summary,
             supersedes_artifact_id
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           RETURNING *`,
          [
            firmId,
            input.sourceKey,
            input.title,
            input.track,
            input.instrumentNumber ?? null,
            input.gazetteId ?? null,
            input.publicationDate ?? null,
            input.officialUrl,
            input.localPath ?? null,
            input.sha256,
            input.byteSize,
            input.retrievalRoute,
            input.retrievedAt,
            actorId,
            input.applicabilitySummary ?? '',
            input.supersedesArtifactId ?? null,
          ],
        );
        const row = rows[0];
        if (!row) throw new ServiceError('SERVICE_UNAVAILABLE', 'Source artefact insert returned no row');
        return mapSource(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw duplicate('This source-key and SHA-256 combination is already recorded');
      }
      throw error;
    }
  }

  async transitionSource(
    firmId: UUID,
    actorId: UUID,
    sourceId: UUID,
    expectedVersion: number,
    action: 'ARCHIVE' | 'CONFIRM_IDENTITY' | 'CONFIRM_CA',
  ): Promise<SourceArtifactRecord> {
    return withTenant(this.pool, firmId, async (client) => {
      const current = await client.query<SourceArtifactRow>(
        'SELECT * FROM source_artifacts WHERE id = $1',
        [sourceId],
      );
      const row = current.rows[0];
      if (!row) throw new ServiceError('NOT_FOUND', 'Source artefact was not found');
      const expectedStatus =
        action === 'ARCHIVE'
          ? 'RESEARCH_RETRIEVED'
          : action === 'CONFIRM_IDENTITY'
            ? 'ARCHIVED'
            : 'IDENTITY_CONFIRMED';
      if (row.status !== expectedStatus) throw invalidTransition('Source artefact', row.status);
      if (row.version !== expectedVersion) throw precondition('Source artefact');

      const { rows } = await client.query<SourceArtifactRow>(
        `UPDATE source_artifacts
            SET status = $2,
                identity_checked_by = CASE WHEN $2 = 'IDENTITY_CONFIRMED' THEN $3 ELSE identity_checked_by END,
                identity_checked_at = CASE WHEN $2 = 'IDENTITY_CONFIRMED' THEN now() ELSE identity_checked_at END,
                ca_status = CASE WHEN $2 = 'CA_CONFIRMED' THEN 'CA_CONFIRMED' ELSE ca_status END,
                ca_checked_by = CASE WHEN $2 = 'CA_CONFIRMED' THEN $3 ELSE ca_checked_by END,
                ca_checked_at = CASE WHEN $2 = 'CA_CONFIRMED' THEN now() ELSE ca_checked_at END,
                version = version + 1
          WHERE id = $1 AND version = $4
          RETURNING *`,
        [
          sourceId,
          action === 'ARCHIVE'
            ? 'ARCHIVED'
            : action === 'CONFIRM_IDENTITY'
              ? 'IDENTITY_CONFIRMED'
              : 'CA_CONFIRMED',
          actorId,
          expectedVersion,
        ],
      );
      if (!rows[0]) throw precondition('Source artefact');
      return mapSource(rows[0]);
    });
  }

  async listDecisions(firmId: UUID): Promise<CaDecisionRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<CaDecisionRow>(
        `SELECT d.*,
                COALESCE(array_agg(s.source_artifact_id) FILTER (WHERE s.source_artifact_id IS NOT NULL), '{}') AS source_artifact_ids
           FROM ca_decisions d
           LEFT JOIN ca_decision_sources s ON s.decision_id = d.id
          GROUP BY d.id
          ORDER BY d.decision_code`,
      );
      return rows.map(mapDecision);
    });
  }

  async findDecision(firmId: UUID, decisionId: UUID): Promise<CaDecisionRecord | null> {
    const items = await this.listDecisions(firmId);
    return items.find((item) => item.id === decisionId) ?? null;
  }

  async createDecision(
    firmId: UUID,
    actorId: UUID,
    input: CaDecisionCreateInput,
  ): Promise<CaDecisionRecord> {
    try {
      return await withTenant(this.pool, firmId, async (client) => {
        const sourceIds = input.sourceArtifactIds ?? [];
        if (sourceIds.length > 0) {
          const { rows } = await client.query<{ id: string }>(
            'SELECT id FROM source_artifacts WHERE id = ANY($1::uuid[])',
            [sourceIds],
          );
          if (rows.length !== new Set(sourceIds).size) {
            throw new ServiceError(
              'VALIDATION_FAILED',
              'Every linked source artefact must exist in the caller firm',
              [{ path: '/sourceArtifactIds', code: 'UNKNOWN_SOURCE', message: 'Unknown source artefact' }],
            );
          }
        }
        const { rows } = await client.query<CaDecisionRow>(
          `INSERT INTO ca_decisions (firm_id, decision_code, track, title, question, proposed_answer, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           RETURNING *`,
          [
            firmId,
            input.decisionCode,
            input.track,
            input.title,
            input.question,
            input.proposedAnswer ?? '',
            actorId,
          ],
        );
        const row = rows[0];
        if (!row) throw new ServiceError('SERVICE_UNAVAILABLE', 'CA decision insert returned no row');
        const decision = mapDecision({ ...row, source_artifact_ids: [] });
        for (const sourceId of sourceIds) {
          await client.query(
            'INSERT INTO ca_decision_sources (decision_id, source_artifact_id) VALUES ($1,$2)',
            [decision.id, sourceId],
          );
        }
        return { ...decision, sourceArtifactIds: sourceIds };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicate('This CA decision code already exists');
      throw error;
    }
  }

  async decideDecision(
    firmId: UUID,
    decisionId: UUID,
    expectedVersion: number,
    status: Exclude<CaDecisionStatus, 'OPEN'>,
    rationale: string,
    actorId: UUID,
  ): Promise<CaDecisionRecord> {
    return withTenant(this.pool, firmId, async (client) => {
      const current = await client.query<CaDecisionRow>(
        'SELECT * FROM ca_decisions WHERE id = $1',
        [decisionId],
      );
      const row = current.rows[0];
      if (!row) throw new ServiceError('NOT_FOUND', 'CA decision was not found');
      if (row.status !== 'OPEN' && row.status !== 'DISPUTED') {
        throw invalidTransition('CA decision', row.status);
      }
      if (row.version !== expectedVersion) throw precondition('CA decision');
      const { rows } = await client.query<CaDecisionRow>(
        `UPDATE ca_decisions
            SET status = $2, decided_by = $3, decided_at = now(), rationale = $4, version = version + 1
          WHERE id = $1 AND version = $5
          RETURNING *`,
        [decisionId, status, actorId, rationale, expectedVersion],
      );
      if (!rows[0]) throw precondition('CA decision');
      const linked = await client.query<{ source_artifact_id: string }>(
        'SELECT source_artifact_id FROM ca_decision_sources WHERE decision_id = $1',
        [decisionId],
      );
      return mapDecision({
        ...rows[0],
        source_artifact_ids: linked.rows.map((item) => item.source_artifact_id),
      });
    });
  }

  async listGoldenCases(firmId: UUID): Promise<GoldenCaseRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<GoldenCaseRow>(
        'SELECT * FROM golden_case_intakes ORDER BY fixture_id',
      );
      return rows.map(mapGoldenCase);
    });
  }

  async findGoldenCase(firmId: UUID, intakeId: UUID): Promise<GoldenCaseRecord | null> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<GoldenCaseRow>(
        'SELECT * FROM golden_case_intakes WHERE id = $1',
        [intakeId],
      );
      return rows[0] ? mapGoldenCase(rows[0]) : null;
    });
  }

  async createGoldenCase(
    firmId: UUID,
    actorId: UUID,
    input: GoldenCaseCreateInput,
    payloadHash: string,
  ): Promise<GoldenCaseRecord> {
    try {
      return await withTenant(this.pool, firmId, async (client) => {
        const { rows } = await client.query<GoldenCaseRow>(
          `INSERT INTO golden_case_intakes (
             firm_id, fixture_id, case_label, framework, period_code, form_code,
             authorization_reference, anonymisation_attestation, source_lineage,
             expected_values, submitted_by, payload_hash
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           RETURNING *`,
          [
            firmId,
            input.fixtureId,
            input.caseLabel,
            input.framework,
            input.periodCode,
            input.formCode,
            input.authorizationReference,
            input.anonymisationAttestation,
            input.sourceLineage ?? '',
            JSON.stringify(input.expectedValues ?? {}),
            actorId,
            payloadHash,
          ],
        );
        const row = rows[0];
        if (!row) {
          throw new ServiceError('SERVICE_UNAVAILABLE', 'Golden case insert returned no row');
        }
        return mapGoldenCase(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicate('This fixture id already has an intake');
      throw error;
    }
  }

  async recordGoldenExpectedValues(
    firmId: UUID,
    intakeId: UUID,
    expectedVersion: number,
    expectedValues: Record<string, unknown>,
    payloadHash: string,
  ): Promise<GoldenCaseRecord> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<GoldenCaseRow>(
        `UPDATE golden_case_intakes
            SET expected_result_status = 'INDEPENDENTLY_DERIVED',
                expected_values = $2,
                payload_hash = $3,
                status = 'EXPECTED_RECORDED',
                version = version + 1
          WHERE id = $1
            AND version = $4
            AND status IN ('INTAKE', 'ANONYMISED')
          RETURNING *`,
        [intakeId, JSON.stringify(expectedValues), payloadHash, expectedVersion],
      );
      if (!rows[0]) {
        const current = await this.findGoldenCase(firmId, intakeId);
        if (!current) throw new ServiceError('NOT_FOUND', 'Golden case intake was not found');
        if (current.version !== expectedVersion) throw precondition('Golden case intake');
        throw invalidTransition('Golden case intake', current.status);
      }
      return mapGoldenCase(rows[0]);
    });
  }

  async decideGoldenCase(
    firmId: UUID,
    intakeId: UUID,
    expectedVersion: number,
    status: 'CA_APPROVED' | 'REJECTED',
    note: string,
    actorId: UUID,
  ): Promise<GoldenCaseRecord> {
    return withTenant(this.pool, firmId, async (client) => {
      const requiredStatus = status === 'CA_APPROVED' ? 'EXPECTED_RECORDED' : 'EXPECTED_RECORDED';
      const { rows } = await client.query<GoldenCaseRow>(
        `UPDATE golden_case_intakes
            SET status = $2,
                ca_checked_by = $3,
                ca_checked_at = now(),
                ca_note = $4,
                version = version + 1
          WHERE id = $1
            AND version = $5
            AND status = $6
          RETURNING *`,
        [intakeId, status, actorId, note, expectedVersion, requiredStatus],
      );
      if (!rows[0]) {
        const current = await this.findGoldenCase(firmId, intakeId);
        if (!current) throw new ServiceError('NOT_FOUND', 'Golden case intake was not found');
        if (current.version !== expectedVersion) throw precondition('Golden case intake');
        throw invalidTransition('Golden case intake', current.status);
      }
      return mapGoldenCase(rows[0]);
    });
  }

  async ensureRecoveryControls(
    firmId: UUID,
    actorId: UUID,
    defaults: RecoveryControlDefault[],
  ): Promise<void> {
    await withTenant(this.pool, firmId, async (client) => {
      for (const control of defaults) {
        await client.query(
          `INSERT INTO recovery_controls (firm_id, control_key, title, description)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (firm_id, control_key) DO NOTHING`,
          [firmId, control.controlKey, control.title, control.description],
        );
      }
      void actorId;
    });
  }

  async listRecoveryControls(firmId: UUID): Promise<RecoveryControlRecord[]> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<RecoveryControlRow>(
        'SELECT * FROM recovery_controls ORDER BY control_key',
      );
      return rows.map(mapRecoveryControl);
    });
  }

  async updateRecoveryControl(
    firmId: UUID,
    controlId: UUID,
    expectedVersion: number,
    status: RecoveryControlStatus,
    evidenceReference: string,
    actorId: UUID,
  ): Promise<RecoveryControlRecord> {
    return withTenant(this.pool, firmId, async (client) => {
      const { rows } = await client.query<RecoveryControlRow>(
        `UPDATE recovery_controls
            SET required_status = $2,
                evidence_reference = $3,
                tested_by = $4,
                tested_at = now(),
                version = version + 1
          WHERE id = $1 AND version = $5
          RETURNING *`,
        [controlId, status, evidenceReference, actorId, expectedVersion],
      );
      if (!rows[0]) {
        const current = await client.query<RecoveryControlRow>(
          'SELECT * FROM recovery_controls WHERE id = $1',
          [controlId],
        );
        if (!current.rows[0]) {
          throw new ServiceError('NOT_FOUND', 'Recovery control was not found');
        }
        throw precondition('Recovery control');
      }
      return mapRecoveryControl(rows[0]);
    });
  }
}
