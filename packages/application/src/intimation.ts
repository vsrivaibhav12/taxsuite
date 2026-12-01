import type { TaxComputationOutput, UUID } from '@taxsuite/domain';
import type { SensitiveFieldProtector } from '@taxsuite/security';
import type { ClientRepository } from './clients';
import { ServiceError, type ActorContext } from './errors';
import { maskPan, normaliseAssessmentYear } from './import-identity';
import { diffIntimation, draftRectificationNote, type IntimationDiff } from './intimation-diff';
import { parseEml } from './intimation-mime';
import {
  parseIntimationText,
  type IntimationProposal,
  type IntimationSourceMeta,
} from './intimation-parse';
import type { ReturnPackageRepository } from './return-packages';
import type { TaxCaseRepository } from './tax-cases';

export * from './intimation-diff';
export * from './intimation-mime';
export * from './intimation-parse';

/**
 * Turns an uploaded notice file into a proposal, links it to a case, and diffs it with the
 * frozen return package. It persists nothing and contacts nothing: the preparer reviews the
 * result and, if they choose, records it through the ordinary notices register.
 *
 * R11/R14: no mailbox, portal or e-mail access exists here; the input is a file the user
 * supplies. R12: every extracted value is a proposal with a snippet and confidence.
 */
export const MAX_INTIMATION_TEXT_CHARS = 400_000;

export type IntimationLinkReason =
  | 'NO_PAN'
  | 'NO_ASSESSMENT_YEAR'
  | 'NO_MATCHING_CLIENT'
  | 'AMBIGUOUS_CLIENT'
  | 'NO_MATCHING_CASE'
  | 'AMBIGUOUS_CASE'
  | 'PAN_MISMATCH'
  | 'ASSESSMENT_YEAR_MISMATCH'
  | 'CASE_NOT_FOUND';

export interface IntimationLink {
  status: 'LINKED' | 'UNLINKED';
  caseId: UUID | null;
  clientId: UUID | null;
  /** How the link was made, or why there is none. */
  method: 'PAN_FINGERPRINT_AND_AY' | 'MANUAL' | null;
  reason: IntimationLinkReason | null;
  /** Safe-to-show explanation; any PAN in it is masked. */
  message: string;
}

export interface IntimationFrozenReference {
  packageId: UUID;
  packageVersion: number;
  payloadSha256: string;
  runId: UUID;
}

export interface IntimationIngestResult {
  proposal: IntimationProposal;
  link: IntimationLink;
  frozen: IntimationFrozenReference | null;
  diff: IntimationDiff;
  /** Draft only; null when nothing mismatched or nothing was comparable. */
  rectificationNote: string | null;
  /** Prefill for the notices register; the preparer still has to save it. */
  registerDraft: {
    noticeTypeLabel: string;
    referenceNumber: string | null;
    receivedDate: string | null;
    notes: string;
  } | null;
}

export interface IntimationIngestInput {
  /** Raw file bytes (a .eml or text file) or already-extracted text. */
  text?: string;
  eml?: Buffer;
  /** Text already pulled from a PDF by the caller. */
  pdfText?: string;
  /** Text read from PDF attachments of the e-mail in `eml`, appended to the body. */
  attachmentTexts?: string[];
  filename?: string | null;
  /** A person's explicit link choice; still checked against the PAN and AY the file declares. */
  caseId?: UUID;
}

export interface IntimationRunReader {
  /** Output of the calculation run a package was frozen from, or null when unavailable. */
  loadRunOutput(
    actor: ActorContext,
    caseId: UUID,
    runId: UUID,
  ): Promise<TaxComputationOutput | null>;
}

export interface IntimationServiceDeps {
  clients: Pick<ClientRepository, 'list' | 'findById'>;
  cases: Pick<TaxCaseRepository, 'list' | 'findById'>;
  packages: Pick<ReturnPackageRepository, 'list'>;
  runs: IntimationRunReader;
  protector: Pick<SensitiveFieldProtector, 'protect'>;
}

const KIND_LABEL: Record<string, string> = {
  INTIMATION_143_1: 'Intimation u/s 143(1)',
  DEFECTIVE_RETURN_139_9: 'Defective return notice u/s 139(9)',
  NOTICE_148A: 'Notice u/s 148A',
};

function unlinked(reason: IntimationLinkReason, message: string): IntimationLink {
  return { status: 'UNLINKED', caseId: null, clientId: null, method: null, reason, message };
}

export function noticeLabelOf(proposal: IntimationProposal): string {
  const kind = proposal.noticeKind.value;
  const base = kind
    ? (KIND_LABEL[kind] ?? 'Income tax notice')
    : 'Income tax notice (type not read)';
  const ay = proposal.assessmentYear.value;
  const label = ay ? `${base} AY ${ay}` : base;
  return label.length > 120 ? label.slice(0, 120) : label;
}

export class IntimationService {
  constructor(private readonly deps: IntimationServiceDeps) {}

  /** Parses only; no matching or diff. Exposed for tests and for callers that have no case yet. */
  parse(input: IntimationIngestInput): { proposal: IntimationProposal; pan: string | null } {
    const provided = [input.text, input.eml, input.pdfText].filter((value) => value !== undefined);
    if (provided.length !== 1) {
      throw new ServiceError('VALIDATION_FAILED', 'Provide exactly one of text, eml or pdfText', [
        {
          path: '/',
          code: 'INVALID_VALUE',
          message: 'Provide exactly one of text, eml or pdfText',
        },
      ]);
    }
    const size = input.eml?.length ?? input.text?.length ?? input.pdfText?.length ?? 0;
    if (size === 0 || size > MAX_INTIMATION_TEXT_CHARS * 2) {
      throw new ServiceError('VALIDATION_FAILED', 'The notice file is empty or too large');
    }
    const filename = input.filename ?? null;
    if (input.eml) {
      const email = parseEml(input.eml);
      const meta: IntimationSourceMeta = {
        kind: 'EML',
        filename,
        emailDate: email.date,
        emailSubject: email.subject,
        emailFrom: email.from,
      };
      const text = [
        email.subject ? `Subject: ${email.subject}` : '',
        email.bodyText,
        ...(input.attachmentTexts ?? []),
      ].join('\n');
      return parseIntimationText(text.slice(0, MAX_INTIMATION_TEXT_CHARS), meta);
    }
    const kind = input.pdfText !== undefined ? 'PDF' : 'TEXT';
    const text = (input.pdfText ?? input.text) as string;
    return parseIntimationText(text.slice(0, MAX_INTIMATION_TEXT_CHARS), { kind, filename });
  }

  async ingest(actor: ActorContext, input: IntimationIngestInput): Promise<IntimationIngestResult> {
    const { proposal, pan } = this.parse(input);
    const link = await this.link(actor, proposal, pan, input.caseId);

    let frozen: IntimationFrozenReference | null = null;
    let output: TaxComputationOutput | null = null;
    if (link.caseId) {
      const packages = await this.deps.packages.list(actor.firmId, link.caseId);
      const latest = packages.reduce<(typeof packages)[number] | null>(
        (best, candidate) =>
          best === null || candidate.packageVersion > best.packageVersion ? candidate : best,
        null,
      );
      if (latest) {
        frozen = {
          packageId: latest.id,
          packageVersion: latest.packageVersion,
          payloadSha256: latest.payloadSha256,
          runId: latest.calculationRunId,
        };
        output = await this.deps.runs.loadRunOutput(actor, link.caseId, latest.calculationRunId);
      }
    }

    const diff =
      link.caseId === null
        ? {
            comparable: false,
            reason: 'The intimation is not linked to a case, so there is nothing to compare with.',
            lines: [],
            cleanMatch: false,
            mismatchCount: 0,
            notComparableCount: 0,
          }
        : diffIntimation(proposal, frozen === null ? null : output);
    const rectificationNote = draftRectificationNote(proposal, diff, {
      caseReference: null,
      frozenPackageVersion: frozen?.packageVersion ?? null,
      frozenPayloadSha256: frozen?.payloadSha256 ?? null,
    });

    return {
      proposal,
      link,
      frozen,
      diff,
      rectificationNote,
      registerDraft: this.registerDraft(proposal, diff),
    };
  }

  private registerDraft(
    proposal: IntimationProposal,
    diff: IntimationDiff,
  ): IntimationIngestResult['registerDraft'] {
    const lines: string[] = [
      'Imported from a forwarded notice file. UNCONFIRMED proposal; verify against the source.',
      `Section: ${proposal.section.value ?? 'not read'}; AY: ${proposal.assessmentYear.value ?? 'not read'}; DIN: ${proposal.din.value ?? 'not read'}`,
    ];
    if (proposal.outcome) lines.push(`${proposal.outcome.kind}: ${proposal.outcome.amount}`);
    if (diff.comparable) {
      lines.push(
        diff.cleanMatch
          ? 'Comparison with frozen package: clean match.'
          : `Comparison with frozen package: ${diff.mismatchCount} mismatch(es), ${diff.notComparableCount} not comparable.`,
      );
    }
    if (proposal.unreadable.length > 0) lines.push(`Unread: ${proposal.unreadable.join('; ')}`);
    return {
      noticeTypeLabel: noticeLabelOf(proposal),
      referenceNumber: proposal.din.value ?? proposal.referenceNumber.value,
      receivedDate: proposal.noticeDate.value,
      notes: lines.join('\n').slice(0, 4000),
    };
  }

  private async link(
    actor: ActorContext,
    proposal: IntimationProposal,
    pan: string | null,
    requestedCaseId: UUID | undefined,
  ): Promise<IntimationLink> {
    const ay = proposal.assessmentYear.value;
    const fingerprint = pan ? this.deps.protector.protect(pan).fingerprint : null;

    if (requestedCaseId) {
      const taxCase = await this.deps.cases.findById(actor.firmId, requestedCaseId);
      if (!taxCase)
        return unlinked('CASE_NOT_FOUND', 'The chosen case was not found in this firm.');
      const client = await this.deps.clients.findById(actor.firmId, taxCase.clientId);
      // A declared PAN or AY that contradicts the chosen case blocks the link; absent ones do not.
      if (fingerprint !== null && client?.panFingerprint !== fingerprint) {
        return unlinked(
          'PAN_MISMATCH',
          `The PAN in the file (${maskPan(pan as string)}) does not belong to the chosen case's client.`,
        );
      }
      if (ay !== null && taxCase.periodCode !== `AY${ay}`) {
        return unlinked(
          'ASSESSMENT_YEAR_MISMATCH',
          `The file is for AY ${ay} but the chosen case is ${taxCase.periodCode}.`,
        );
      }
      return {
        status: 'LINKED',
        caseId: taxCase.id,
        clientId: taxCase.clientId,
        method: 'MANUAL',
        reason: null,
        message: 'Linked by a person to the chosen case.',
      };
    }

    if (fingerprint === null)
      return unlinked('NO_PAN', 'No single PAN could be read, so the notice is not linked.');
    if (normaliseAssessmentYear(ay) === null || ay === null) {
      return unlinked(
        'NO_ASSESSMENT_YEAR',
        'No single assessment year could be read, so the notice is not linked.',
      );
    }
    const clients = await this.deps.clients.list(actor.firmId, {
      panFingerprint: fingerprint,
      limit: 2,
    });
    if (clients.rows.length === 0) {
      return unlinked(
        'NO_MATCHING_CLIENT',
        `No client in this firm has PAN ${maskPan(pan as string)}.`,
      );
    }
    if (clients.rows.length > 1) {
      return unlinked(
        'AMBIGUOUS_CLIENT',
        'More than one client matched; link the notice manually.',
      );
    }
    const client = clients.rows[0] as (typeof clients.rows)[number];
    const cases = await this.deps.cases.list(actor.firmId, {
      clientId: client.id,
      periodCode: `AY${ay}`,
      limit: 10,
    });
    const live = cases.rows.filter((entry) => entry.status !== 'CANCELLED');
    if (live.length === 0) {
      return unlinked(
        'NO_MATCHING_CASE',
        `The client has no case for AY ${ay}; link the notice manually.`,
      );
    }
    if (live.length > 1) {
      return unlinked(
        'AMBIGUOUS_CASE',
        `The client has several cases for AY ${ay}; choose one to link.`,
      );
    }
    const match = live[0] as (typeof live)[number];
    return {
      status: 'LINKED',
      caseId: match.id,
      clientId: client.id,
      method: 'PAN_FINGERPRINT_AND_AY',
      reason: null,
      message: `Matched by PAN ${maskPan(pan as string)} and AY ${ay}.`,
    };
  }
}
