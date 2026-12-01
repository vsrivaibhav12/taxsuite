import { describe, expect, it } from 'vitest';
import {
  CaseAutoAdvanceService,
  evaluateCollectingAdvance,
  type AutoAdvanceDecision,
  type AutoAdvanceFacts,
  type CaseAutoAdvanceStore,
} from './case-auto-advance';

const FIRM = '11111111-1111-4111-8111-111111111111';
const CASE = '22222222-2222-4222-8222-222222222222';

function facts(overrides: Partial<AutoAdvanceFacts> = {}): AutoAdvanceFacts {
  return {
    caseStatus: 'COLLECTING',
    documents: [{ status: 'REVIEW_REQUIRED', scanStatus: 'CLEAN' }],
    pendingExtractedFactCount: 0,
    proposedTaxFactCount: 0,
    ...overrides,
  };
}

describe('collecting to processing condition', () => {
  it('advances when every document finished extraction and nothing awaits review', () => {
    expect(evaluateCollectingAdvance(facts())).toMatchObject({ advance: true, code: 'ALL_CLEAR' });
    expect(
      evaluateCollectingAdvance(
        facts({
          documents: [
            { status: 'REVIEW_REQUIRED', scanStatus: 'CLEAN' },
            { status: 'EXTRACTED', scanStatus: 'SKIPPED' },
            { status: 'ACCEPTED', scanStatus: 'CLEAN' },
          ],
        }),
      ).advance,
    ).toBe(true);
  });

  it('never advances a case that is not COLLECTING', () => {
    for (const caseStatus of ['DRAFT', 'PROCESSING', 'CLARIFICATION', 'ON_HOLD', 'APPROVED']) {
      expect(evaluateCollectingAdvance(facts({ caseStatus }))).toMatchObject({
        advance: false,
        code: 'NOT_COLLECTING',
      });
    }
  });

  it('never advances on a case with no live documents', () => {
    expect(evaluateCollectingAdvance(facts({ documents: [] })).code).toBe('NO_DOCUMENTS');
    expect(
      evaluateCollectingAdvance(facts({ documents: [{ status: 'ARCHIVED', scanStatus: 'CLEAN' }] }))
        .code,
    ).toBe('NO_DOCUMENTS');
  });

  it.each(['UPLOAD_PENDING', 'UPLOADED', 'QUEUED', 'PROCESSING'])(
    'waits while a document is %s',
    (status) => {
      const decision = evaluateCollectingAdvance(
        facts({
          documents: [
            { status: 'REVIEW_REQUIRED', scanStatus: 'CLEAN' },
            { status, scanStatus: 'PENDING' },
          ],
        }),
      );
      expect(decision).toMatchObject({ advance: false, code: 'DOCUMENTS_IN_FLIGHT' });
      expect(decision.evidence.inFlightDocuments).toBe(1);
    },
  );

  it('stays put when a document failed, was quarantined or is infected', () => {
    for (const document of [
      { status: 'FAILED', scanStatus: 'CLEAN' },
      { status: 'QUARANTINED', scanStatus: 'INFECTED' },
      { status: 'SCAN_FAILED', scanStatus: 'FAILED' },
      { status: 'REVIEW_REQUIRED', scanStatus: 'INFECTED' },
    ]) {
      expect(evaluateCollectingAdvance(facts({ documents: [document] })).code).toBe(
        'DOCUMENT_FAILED',
      );
    }
  });

  it('ignores rejected and archived documents', () => {
    expect(
      evaluateCollectingAdvance(
        facts({
          documents: [
            { status: 'REVIEW_REQUIRED', scanStatus: 'CLEAN' },
            { status: 'REJECTED', scanStatus: 'CLEAN' },
            { status: 'ARCHIVED', scanStatus: 'PENDING' },
          ],
        }),
      ).advance,
    ).toBe(true);
  });

  it('waits for pending extracted facts and proposed tax facts', () => {
    expect(evaluateCollectingAdvance(facts({ pendingExtractedFactCount: 1 })).code).toBe(
      'EXTRACTED_FACTS_PENDING',
    );
    expect(evaluateCollectingAdvance(facts({ proposedTaxFactCount: 2 })).code).toBe(
      'TAX_FACTS_PROPOSED',
    );
  });

  it('fails safe on a count that could not be read', () => {
    expect(
      evaluateCollectingAdvance(facts({ pendingExtractedFactCount: Number.NaN })).advance,
    ).toBe(false);
    expect(evaluateCollectingAdvance(facts({ proposedTaxFactCount: Number.NaN })).advance).toBe(
      false,
    );
  });
});

describe('case auto-advance service', () => {
  function store(overrides: Partial<CaseAutoAdvanceStore> = {}) {
    const advanced: Array<{ trigger: string; decision: AutoAdvanceDecision }> = [];
    const impl: CaseAutoAdvanceStore = {
      readFacts: async () => facts(),
      advance: async (input) => {
        advanced.push({ trigger: input.trigger, decision: input.decision });
        return true;
      },
      ...overrides,
    };
    return { impl, advanced };
  }

  it('advances once the condition holds and records the trigger and evidence', async () => {
    const { impl, advanced } = store();
    const result = await new CaseAutoAdvanceService(impl).check(
      FIRM,
      CASE,
      null,
      'EXTRACTION_COMPLETED',
    );
    expect(result?.advance).toBe(true);
    expect(advanced).toHaveLength(1);
    expect(advanced[0]?.trigger).toBe('EXTRACTION_COMPLETED');
    expect(advanced[0]?.decision.evidence.liveDocuments).toBe(1);
  });

  it('does not write when the condition does not hold', async () => {
    const { impl, advanced } = store({
      readFacts: async () => facts({ pendingExtractedFactCount: 3 }),
    });
    expect((await new CaseAutoAdvanceService(impl).check(FIRM, CASE, null, 't'))?.advance).toBe(
      false,
    );
    expect(advanced).toHaveLength(0);
  });

  it('fails safe when reading or writing throws, and when the case moved meanwhile', async () => {
    const reading = store({ readFacts: async () => Promise.reject(new Error('db down')) });
    await expect(
      new CaseAutoAdvanceService(reading.impl).check(FIRM, CASE, null, 't'),
    ).resolves.toBeNull();
    const writing = store({ advance: async () => Promise.reject(new Error('conflict')) });
    await expect(
      new CaseAutoAdvanceService(writing.impl).check(FIRM, CASE, null, 't'),
    ).resolves.toBeNull();
    const raced = store({ advance: async () => false });
    expect(
      (await new CaseAutoAdvanceService(raced.impl).check(FIRM, CASE, null, 't'))?.advance,
    ).toBe(false);
    const missing = store({ readFacts: async () => null });
    await expect(
      new CaseAutoAdvanceService(missing.impl).check(FIRM, CASE, null, 't'),
    ).resolves.toBeNull();
  });
});
