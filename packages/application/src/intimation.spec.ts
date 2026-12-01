import { describe, expect, it } from 'vitest';
import type { TaxComputationOutput } from '@taxsuite/domain';
import {
  IntimationService,
  noticeLabelOf,
  parseEml,
  parseIndianAmount,
  parseIntimationText,
} from './intimation';

/**
 * ALL SAMPLES BELOW ARE SYNTHETIC. The PAN is a made-up, shape-valid value; the names, DINs
 * and figures are invented. No real notice or taxpayer data was used, and the layouts are an
 * engineering guess at the general form of CPC mail (ASSUMPTION_OWNER_UNVERIFIED).
 */
const PAN = 'AAAPZ9999Z';

const INTIMATION_143_1 = `
Subject: Intimation u/s 143(1) of the Income-tax Act, 1961 for A.Y. 2025-26
Dear Taxpayer,
PAN: ${PAN}
Assessment Year: 2025-26
Communication Reference Number: CPC/2526/A1/9990001112
DIN: ITBA/AST/S/143(1)/2025-26/1000000001(1)
Date: 14/03/2026
Computation of income and tax                  As per return of income     As per intimation u/s 143(1)
Gross total income                              12,00,000.00              12,50,000.00
Deductions under Chapter VI-A                    1,50,000.00               1,50,000.00
Total income                                    10,50,000.00              11,00,000.00
Tax on total income                                 1,12,500.00              1,27,500.00
Rebate                                                      0.00                     0.00
Health and education cess                              4,500.00                 5,100.00
Interest u/s 234A                                           0.00                     0.00
Fee u/s 234F                                                0.00                     0.00
Taxes paid                                          1,17,000.00              1,17,000.00
Net amount payable: Rs. 15,600.00
`;

function output(overrides: Partial<TaxComputationOutput> = {}): TaxComputationOutput {
  return {
    grossTotalIncome: '1200000.00',
    deductionsAllowed: '150000.00',
    totalIncome: '1050000.00',
    normalRateTax: '112500.00',
    specialRateTax: '0.00',
    rebate: '0.00',
    surcharge: '0.00',
    cess: '4500.00',
    interest: { status: 'COMPUTED', total: '0.00', components: [] },
    grossTaxLiability: '117000.00',
    taxCreditsAllowed: '117000.00',
    netPayableOrRefund: '0.00',
    ...overrides,
  } as unknown as TaxComputationOutput;
}

describe('amount and date helpers', () => {
  it('reads Indian-grouped amounts', () => {
    expect(parseIndianAmount('Rs. 1,23,456')).toBe('123456.00');
    expect(parseIndianAmount('(-) 5,000.5')).toBe('-5000.50');
    expect(parseIndianAmount('Nil')).toBe('0.00');
    expect(parseIndianAmount('12abc')).toBeNull();
  });
});

describe('parseIntimationText', () => {
  it('extracts a 143(1) intimation with snippets and masks the PAN', () => {
    const { proposal, pan } = parseIntimationText(INTIMATION_143_1, { kind: 'TEXT' });
    expect(pan).toBe(PAN);
    expect(proposal.status).toBe('PROPOSAL_UNCONFIRMED');
    expect(proposal.noticeKind.value).toBe('INTIMATION_143_1');
    expect(proposal.section.value).toBe('143(1)');
    expect(proposal.assessmentYear.value).toBe('2025-26');
    expect(proposal.noticeDate.value).toBe('2026-03-14');
    expect(proposal.din.value).toBe('ITBA/AST/S/143(1)/2025-26/1000000001(1)');
    expect(proposal.referenceNumber.value).toBe('CPC/2526/A1/9990001112');
    expect(proposal.panMasked.value).toBe('XXXXXX999Z');
    expect(proposal.outcome).toMatchObject({ kind: 'DEMAND', amount: '15600.00' });
    const total = proposal.lines.find((line) => line.code === 'TOTAL_INCOME');
    expect(total).toMatchObject({ filed: '1050000.00', computed: '1100000.00' });
    expect(proposal.lines.find((line) => line.code === 'GROSS_TOTAL_INCOME')?.computed).toBe(
      '1250000.00',
    );
    // The PAN must not appear in the serialised proposal.
    expect(JSON.stringify(proposal)).not.toContain(PAN);
  });

  it('leaves unreadable fields empty and lists them', () => {
    const { proposal, pan } = parseIntimationText(
      'Notice under section 143(1). Please see portal.',
      { kind: 'TEXT' },
    );
    expect(pan).toBeNull();
    expect(proposal.assessmentYear.value).toBeNull();
    expect(proposal.din.value).toBeNull();
    expect(proposal.noticeDate.value).toBeNull();
    expect(proposal.outcome).toBeNull();
    expect(proposal.unreadable).toEqual(
      expect.arrayContaining([
        'assessmentYear',
        'pan',
        'din',
        'referenceNumber',
        'noticeDate',
        'demand or refund amount',
      ]),
    );
  });

  it('does not guess when two assessment years or PANs appear', () => {
    const text = `Notice u/s 143(1)\nA.Y. 2024-25 and A.Y. 2025-26\nPAN ${PAN} and PAN BBBPZ8888Z`;
    const { proposal, pan } = parseIntimationText(text, { kind: 'TEXT' });
    expect(proposal.assessmentYear.value).toBeNull();
    expect(pan).toBeNull();
    expect(proposal.unreadable.join(' ')).toContain('several found');
  });

  it('does not assign two-figure rows to columns without a header', () => {
    const text = `Intimation u/s 143(1) A.Y. 2025-26\nTotal income 10,00,000 11,00,000`;
    const { proposal } = parseIntimationText(text, { kind: 'TEXT' });
    expect(proposal.lines).toHaveLength(0);
    expect(proposal.warnings.join(' ')).toContain('columns');
  });

  it('reads a 139(9) defective return notice and its defect list', () => {
    const text = `Notice u/s 139(9) of the Income-tax Act, 1961
Assessment Year: 2025-26   PAN: ${PAN}
Date of notice: 02-04-2026
The following defects have been noticed in your return:
1. Tax paid does not match the self-assessment tax computed.
2. Schedule TDS details are incomplete.

You are requested to respond on or before 17/04/2026.`;
    const { proposal } = parseIntimationText(text, { kind: 'TEXT' });
    expect(proposal.noticeKind.value).toBe('DEFECTIVE_RETURN_139_9');
    expect(proposal.lines.map((line) => line.code)).toEqual(['DEFECT_1', 'DEFECT_2']);
    expect(proposal.responseDueDate.value).toBe('2026-04-17');
    expect(proposal.outcome).toBeNull();
  });

  it('reads a 148A notice with its sub-clause and alleged amount', () => {
    const text = `Notice under section 148A(b) of the Income-tax Act
Assessment Year 2023-24
PAN: ${PAN}
Information suggests that income of Rs. 8,50,000 has escaped assessment.
Reply on or before 30 April 2026.`;
    const { proposal } = parseIntimationText(text, { kind: 'TEXT' });
    expect(proposal.section.value).toBe('148A(b)');
    expect(proposal.lines[0]).toMatchObject({
      code: 'ESCAPED_INCOME_ALLEGED',
      computed: '850000.00',
    });
    expect(proposal.responseDueDate.value).toBe('2026-04-30');
  });

  it('warns on a non-government sender and on an out-of-framework year', () => {
    const { proposal } = parseIntimationText('Intimation u/s 143(1) A.Y. 2027-28', {
      kind: 'EML',
      emailFrom: 'refunds@example.com',
    });
    expect(proposal.warnings.join(' ')).toContain('not a gov.in');
    expect(proposal.warnings.join(' ')).toContain('2027-28');
  });
});

describe('parseEml', () => {
  it('decodes multipart quoted-printable, base64 attachments and encoded subjects', () => {
    const eml = [
      'From: "e-Filing" <donotreply@cpc.incometax.gov.in>',
      'Subject: =?UTF-8?B?SW50aW1hdGlvbiB1L3MgMTQzKDEp?=',
      'Date: Sat, 14 Mar 2026 10:00:00 +0530',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="B1"',
      '',
      '--B1',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Assessment Year: 2025-26=0APAN: AAAPZ9999Z',
      '--B1',
      'Content-Type: application/pdf; name="notice.pdf"',
      'Content-Disposition: attachment; filename="notice.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('%PDF-1.4 synthetic').toString('base64'),
      '--B1--',
      '',
    ].join('\r\n');
    const email = parseEml(eml);
    expect(email.subject).toBe('Intimation u/s 143(1)');
    expect(email.bodyText).toContain('Assessment Year: 2025-26\nPAN: AAAPZ9999Z');
    expect(email.attachments).toHaveLength(1);
    expect(email.attachments[0]?.filename).toBe('notice.pdf');
    expect(email.attachments[0]?.content.toString()).toContain('%PDF');
  });

  it('falls back to HTML text when there is no plain part', () => {
    const eml = [
      'Subject: x',
      'Content-Type: text/html',
      '',
      '<p>Assessment Year: 2025-26</p><p>DIN: ITBA/X/1234567</p>',
    ].join('\n');
    expect(parseEml(eml).bodyText).toContain('Assessment Year: 2025-26');
  });
});

function makeService(opts: {
  clients?: Array<{ id: string; panFingerprint: string | null }>;
  cases?: Array<{ id: string; clientId: string; periodCode: string; status: string }>;
  out?: TaxComputationOutput | null;
  withPackage?: boolean;
}) {
  const clients = opts.clients ?? [{ id: 'c1', panFingerprint: `fp:${PAN}` }];
  const cases = opts.cases ?? [
    { id: 'k1', clientId: 'c1', periodCode: 'AY2025-26', status: 'IN_PREPARATION' },
  ];
  return new IntimationService({
    protector: { protect: (value: string) => ({ fingerprint: `fp:${value}` }) } as never,
    clients: {
      list: async (_firm: string, q: { panFingerprint?: string }) => ({
        rows: clients.filter((c) => c.panFingerprint === q.panFingerprint) as never,
        nextCursor: null,
      }),
      findById: async (_firm: string, id: string) =>
        (clients.find((c) => c.id === id) ?? null) as never,
    },
    cases: {
      list: async (_firm: string, q: { clientId?: string; periodCode?: string }) => ({
        rows: cases.filter(
          (c) => c.clientId === q.clientId && c.periodCode === q.periodCode,
        ) as never,
        nextCursor: null,
      }),
      findById: async (_firm: string, id: string) =>
        (cases.find((c) => c.id === id) ?? null) as never,
    },
    packages: {
      list: async () =>
        opts.withPackage === false
          ? []
          : ([
              {
                id: 'p1',
                packageVersion: 1,
                payloadSha256: 'a'.repeat(64),
                calculationRunId: 'r1',
              },
              {
                id: 'p2',
                packageVersion: 2,
                payloadSha256: 'b'.repeat(64),
                calculationRunId: 'r2',
              },
            ] as never),
    },
    runs: { loadRunOutput: async () => (opts.out === undefined ? output() : opts.out) },
  });
}

const ACTOR = { firmId: 'f1' as never, userId: 'u1' as never };

describe('IntimationService', () => {
  it('links by PAN fingerprint and AY and flags mismatches against the newest frozen package', async () => {
    const result = await makeService({}).ingest(ACTOR, { text: INTIMATION_143_1 });
    expect(result.link).toMatchObject({
      status: 'LINKED',
      caseId: 'k1',
      method: 'PAN_FINGERPRINT_AND_AY',
    });
    expect(result.frozen).toMatchObject({ packageVersion: 2, runId: 'r2' });
    expect(result.diff.cleanMatch).toBe(false);
    const total = result.diff.lines.find((line) => line.code === 'TOTAL_INCOME');
    expect(total).toMatchObject({
      status: 'MISMATCH',
      delta: '50000.00',
      returnFigureDiffers: false,
    });
    expect(result.diff.lines.find((line) => line.code === 'DEDUCTIONS_VI_A')?.status).toBe('MATCH');
    expect(result.diff.lines.find((line) => line.code === 'NET_PAYABLE_OR_REFUND')).toMatchObject({
      status: 'MISMATCH',
      intimationComputed: '15600.00',
    });
    expect(result.rectificationNote).toContain('NOT SENT');
    expect(result.rectificationNote).toContain('Total income');
    expect(result.rectificationNote).not.toContain(PAN);
    expect(JSON.stringify(result)).not.toContain(PAN);
    expect(result.registerDraft?.noticeTypeLabel).toBe('Intimation u/s 143(1) AY 2025-26');
    expect(result.registerDraft?.receivedDate).toBe('2026-03-14');
  });

  it('reports a clean match and drafts no note when every figure agrees', async () => {
    const agreeing = INTIMATION_143_1.replace('12,50,000.00', '12,00,000.00')
      .replace('11,00,000.00', '10,50,000.00')
      .replace('1,27,500.00', '1,12,500.00')
      .replace('5,100.00', '4,500.00')
      .replace('Net amount payable: Rs. 15,600.00', 'No demand and no refund');
    const result = await makeService({}).ingest(ACTOR, { text: agreeing });
    expect(result.proposal.outcome?.kind).toBe('NIL');
    expect(result.diff.mismatchCount).toBe(0);
    expect(result.diff.cleanMatch).toBe(true);
    expect(result.rectificationNote).toBeNull();
  });

  it('flags an intimation whose "as per return" column differs from the frozen package', async () => {
    const result = await makeService({ out: output({ totalIncome: '1040000.00' }) }).ingest(ACTOR, {
      text: INTIMATION_143_1,
    });
    const total = result.diff.lines.find((line) => line.code === 'TOTAL_INCOME');
    expect(total?.returnFigureDiffers).toBe(true);
    expect(result.diff.cleanMatch).toBe(false);
  });

  it('treats a refund as a negative net figure', async () => {
    const refund = INTIMATION_143_1.replace(
      'Net amount payable: Rs. 15,600.00',
      'Net refund determined: Rs. 3,000.00',
    );
    const result = await makeService({ out: output({ netPayableOrRefund: '-3000.00' }) }).ingest(
      ACTOR,
      { text: refund },
    );
    expect(result.diff.lines.find((line) => line.code === 'NET_PAYABLE_OR_REFUND')?.status).toBe(
      'MATCH',
    );
  });

  it('stays unlinked when no client, no case, or several cases match', async () => {
    const none = await makeService({ clients: [] }).ingest(ACTOR, { text: INTIMATION_143_1 });
    expect(none.link).toMatchObject({ status: 'UNLINKED', reason: 'NO_MATCHING_CLIENT' });
    expect(none.diff.comparable).toBe(false);

    const noCase = await makeService({ cases: [] }).ingest(ACTOR, { text: INTIMATION_143_1 });
    expect(noCase.link.reason).toBe('NO_MATCHING_CASE');

    const two = await makeService({
      cases: [
        { id: 'k1', clientId: 'c1', periodCode: 'AY2025-26', status: 'IN_PREPARATION' },
        { id: 'k2', clientId: 'c1', periodCode: 'AY2025-26', status: 'IN_PREPARATION' },
      ],
    }).ingest(ACTOR, { text: INTIMATION_143_1 });
    expect(two.link.reason).toBe('AMBIGUOUS_CASE');
    expect(two.link.caseId).toBeNull();

    const noPan = await makeService({}).ingest(ACTOR, {
      text: 'Intimation u/s 143(1) A.Y. 2025-26',
    });
    expect(noPan.link.reason).toBe('NO_PAN');
  });

  it('ignores a cancelled case when matching', async () => {
    const result = await makeService({
      cases: [{ id: 'k1', clientId: 'c1', periodCode: 'AY2025-26', status: 'CANCELLED' }],
    }).ingest(ACTOR, { text: INTIMATION_143_1 });
    expect(result.link.reason).toBe('NO_MATCHING_CASE');
  });

  it('accepts a manual link but rejects one that contradicts the declared PAN or AY', async () => {
    const service = makeService({
      clients: [
        { id: 'c1', panFingerprint: `fp:${PAN}` },
        { id: 'c2', panFingerprint: 'fp:other' },
      ],
      cases: [
        { id: 'k1', clientId: 'c1', periodCode: 'AY2025-26', status: 'IN_PREPARATION' },
        { id: 'k2', clientId: 'c2', periodCode: 'AY2025-26', status: 'IN_PREPARATION' },
        { id: 'k3', clientId: 'c1', periodCode: 'AY2024-25', status: 'IN_PREPARATION' },
      ],
    });
    const ok = await service.ingest(ACTOR, { text: INTIMATION_143_1, caseId: 'k1' as never });
    expect(ok.link).toMatchObject({ status: 'LINKED', method: 'MANUAL' });
    const wrongClient = await service.ingest(ACTOR, {
      text: INTIMATION_143_1,
      caseId: 'k2' as never,
    });
    expect(wrongClient.link.reason).toBe('PAN_MISMATCH');
    expect(wrongClient.link.message).not.toContain(PAN);
    const wrongYear = await service.ingest(ACTOR, {
      text: INTIMATION_143_1,
      caseId: 'k3' as never,
    });
    expect(wrongYear.link.reason).toBe('ASSESSMENT_YEAR_MISMATCH');
    // Nothing declared in the file: a person may still link it.
    const bare = await service.ingest(ACTOR, {
      text: 'Notice u/s 139(9) received.',
      caseId: 'k2' as never,
    });
    expect(bare.link.status).toBe('LINKED');
  });

  it('reports no comparison when the case has no frozen package, and for non-143(1) notices', async () => {
    const none = await makeService({ withPackage: false }).ingest(ACTOR, {
      text: INTIMATION_143_1,
    });
    expect(none.link.status).toBe('LINKED');
    expect(none.frozen).toBeNull();
    expect(none.diff.reason).toContain('frozen return package');
    const defective = await makeService({}).ingest(ACTOR, {
      text: `Notice u/s 139(9)\nA.Y. 2025-26\nPAN ${PAN}\nDefects noticed as follows:\n1. Missing schedule`,
    });
    expect(defective.diff.comparable).toBe(false);
    expect(defective.rectificationNote).toBeNull();
    expect(noticeLabelOf(defective.proposal)).toBe('Defective return notice u/s 139(9) AY 2025-26');
  });

  it('requires exactly one input form', () => {
    expect(() => makeService({}).parse({})).toThrow();
    expect(() => makeService({}).parse({ text: 'a', pdfText: 'b' })).toThrow();
  });
});
