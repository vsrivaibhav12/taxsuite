/* SVMD TaxSuite — Unified Prototype Dataset (AY 2026-27 Act 1961 & TY 2026-27 Act 2025)
 * All monetary figures are exact integer rupees (deterministic arithmetic, zero floating-point tax).
 * Governance (R1-R15): Statutory rule pack is DRAFT / PREVIEW awaiting CA sign-off. ERI disabled.
 */
(function (global) {
  'use strict';

  const RULE_PACK = {
    id: 'AY2026-27-PROV-PACK-v0.9',
    status: 'PREVIEW_AWAITING_CA_SIGNOFF',
    schemaId: 'ITR-1_2026_v1.2-pinned',
    schemaHash: 'sha256:8c41d9e2…f07b11a4',
    validationRelease: 'CBDT-Val-v1.2 (2026-06-14)',
    ty25Status: 'TRACK_B_PREVIEW_UNRELEASED',
    eriEnabled: false
  };

  const CLIENTS = [
    {
      id: 'a-kumar',
      initials: 'AK',
      name: 'A. Kumar',
      fullName: 'Ananya Kumar',
      pan: 'ABCDE1234F',
      dob: '1989-07-14',
      aadhaarLinked: true,
      residentialStatus: 'Resident & Ordinarily Resident (ROR)',
      filingType: 'Original u/s 139(1)',
      assessmentYear: 'AY 2026-27',
      previousYear: 'FY 2025-26',
      framework: 'ACT_1961',
      itrForm: 'ITR-1',
      status: 'Preparing',
      lane: 'needs_preparer',
      selectedRegime: 'old',
      manager: 'A. Kapoor',
      preparer: 'Priya Raman',
      dueDate: '2026-07-31',
      hasSalary: true,
      hasHP: false,
      hasCG: false,
      hasBusiness: false,
      hasOtherSources: true,
      hasExemptClubbing: true,
      hasDeductions: true,
      hasLosses: false,
      applicability: {
        salary: true,
        houseProperty: false,
        capitalGains: false,
        business: false,
        otherSources: true,
        exemptClubbing: true,
        deductions: true,
        losses: false
      },
      enabledHeads: ['salary', 'other-sources', 'exempt-clubbing', 'deductions'],
      activeEmployerIndex: 0,
      sectionStatus: {
        'assessee': 'done',
        'filing': 'done',
        'salary': 'review',
        'house-property': 'na',
        'capital-gains': 'na',
        'business': 'na',
        'other-sources': 'done',
        'exempt-clubbing': 'done',
        'deductions': 'done',
        'losses': 'na',
        'taxes-credits': 'done',
        'tax-waterfall': 'done',
        'reconcile': 'done',
        'books': 'na',
        'portal': 'pending',
        'review': 'pending'
      },
      employers: [
        {
          id: 'emp-abc',
          name: 'ABC Private Limited',
          tan: 'MUMA12345B',
          category: 'PRIVATE',
          period: '01 Apr 2025 – 31 Mar 2026',
          employerTdsRegime: 'old',
          employerReportedGross: 1420000,
          employerReportedHraExempt: 360000,
          employerReportedTaxable: 1007500,
          employerTdsDeducted: 92000,
          components: [
            { id: 'basic', label: 'Basic salary', amount: 840000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Form 16'], status: 'ok', editable: true },
            { id: 'da', label: 'Dearness allowance', amount: 120000, section: '17(1)', treatmentOld: 'Taxable, counts for HRA', treatmentNew: 'Taxable', sources: ['Form 16'], status: 'ok', editable: true },
            { id: 'hra', label: 'House rent allowance', amount: 360000, section: '10(13A), rule 2A', treatmentOld: 'Exempt (least of 3)', treatmentNew: 'Taxable (s.115BAC(2)(ii))', sources: ['Form 16', 'Rent'], status: 'review', flagReason: 'Receipts cover 10 of 12 months (Feb & Mar awaited)', editable: true },
            { id: 'special', label: 'Special allowance', amount: 100000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Form 16'], status: 'ok', editable: true },
            { id: 'perq', label: 'Perquisites', amount: 0, section: '17(2)', treatmentOld: 'None reported', treatmentNew: 'None reported', sources: ['Form 12BA'], status: 'wait', editable: true, muted: true }
          ],
          professionalTax: { amount: 2500, section: '16(iii)', status: 'ok', source: 'Form 16' },
          hraFacts: {
            rentPaidAnnual: 480000,
            monthlyRent: 40000,
            city: 'Mumbai',
            cityClass: 'METRO',
            monthsCovered: 10,
            totalMonths: 12,
            landlordPan: 'AFZPK7190D',
            ownsResidence: false
          }
        }
      ],
      salaryEvidence: [
        { id: 'ev-f16', type: 'PDF', badgeClass: '', title: 'Form 16, Part A and B', meta: '24 of 24 fields read, all confirmed', status: 'ok', statusLabel: 'Confirmed', ocrConfidence: '99.2%' },
        { id: 'ev-12ba', type: 'PDF', badgeClass: '', title: 'Form 12BA', meta: 'No perquisites declared', status: 'ok', statusLabel: 'Confirmed', ocrConfidence: '98.8%' },
        { id: 'ev-rent', type: 'IMG', badgeClass: 'img', title: 'Rent agreement', meta: '₹40,000 a month, landlord PAN AFZPK7190D', status: 'ok', statusLabel: 'Confirmed', ocrConfidence: '96.4%' },
        { id: 'ev-rec', type: '+', badgeClass: 'miss', title: 'Rent receipts, Feb and Mar', meta: 'Requested from the client via portal link', status: 'review', statusLabel: 'Waiting', ocrConfidence: 'Pending' }
      ],
      houseProperties: [],
      capitalGains: { stcg111A: 0, ltcg112A: 0, stcgOther: 0, ltcgOther: 0, rows: [] },
      business: { enabled: false, turnover: 0, netProfit: 0, taxableProfit: 0, presumptive: false, section44AB: false, tbRows: [], clauses3CD: [] },
      otherSources: {
        items: [
          { id: 'os-1', label: 'Savings bank interest (HDFC Bank)', amount: 18000, section: '56(2)', source: 'AIS', status: 'ok' },
          { id: 'os-2', label: 'Fixed deposit interest (SBI)', amount: 12000, section: '56(2)', source: 'AIS & 26AS', status: 'ok' }
        ]
      },
      exemptClubbing: {
        exemptItems: [
          { id: 'ex-1', label: 'PPF Interest (Exempt u/s 10(11))', amount: 42500, section: '10(11)', disclosureOnly: true, status: 'ok' }
        ],
        clubbingItems: []
      },
      deductions: {
        c80: 150000,
        ccd1b: 0,
        d80: 15000,
        tta80: 10000,
        g80: 0,
        items: [
          { code: '80C', label: 'PPF + ELSS Mutual Funds', claimed: 150000, cap: 150000, oldAllowed: true, newAllowed: false, source: 'AIS / Receipts', status: 'ok' },
          { code: '80D', label: 'Health Insurance Premium (Self & Family)', claimed: 15000, cap: 25000, oldAllowed: true, newAllowed: false, source: 'Policy PDF', status: 'ok' },
          { code: '80TTA', label: 'Savings Account Interest Deduction', claimed: 10000, cap: 10000, oldAllowed: true, newAllowed: false, source: 'Auto-capped', status: 'ok' }
        ]
      },
      losses: {
        broughtForward: [],
        currentYearSetOff: []
      },
      credits: {
        tdsSalary: 92000,
        tdsOther: 0,
        tcs: 0,
        advanceTax: 0,
        selfAssessment: 0,
        challans: [
          { id: 'ch-1', type: 'TDS 192', deductor: 'ABC Private Limited (MUMA12345B)', bsr: '— (26AS Part I)', date: '31 Mar 2026', amount: 92000, status: 'ok' }
        ]
      },
      interest: { a234: 0, b234: 0, c234: 0, f234: 0 },
      aisLines: [
        { id: 'ais-1', category: 'Salary (u/s 192)', sourceName: 'ABC Private Limited', aisVal: 1420000, tisVal: 1420000, f26asVal: 1420000, docVal: 1420000, booksVal: 1420000, diffSinceLast: 0, status: 'matched', action: 'Accepted' },
        { id: 'ais-2', category: 'Savings Interest', sourceName: 'HDFC Bank Ltd', aisVal: 18000, tisVal: 18000, f26asVal: 0, docVal: 18000, booksVal: 18000, diffSinceLast: 0, status: 'matched', action: 'Accepted' },
        { id: 'ais-3', category: 'Term Deposit Interest', sourceName: 'State Bank of India', aisVal: 12000, tisVal: 12000, f26asVal: 12000, docVal: 12000, booksVal: 12000, diffSinceLast: 0, status: 'matched', action: 'Accepted' }
      ],
      bankVerification: {
        account: 'HDFC Bank · XXXX4812',
        ifsc: 'HDFC0000240',
        validated: false,
        evcReady: false
      },
      schemaValidation: {
        formVersion: 'ITR-1 Schema v1.2 (AY 2026-27)',
        errors: [
          { id: 'err-1', severity: 'warn', code: 'ITR1-BANK-04', field: 'Refund.BankAccountDtls.AccountStatus', path: '$.ITR.ITR1.Refund.BankAccountDtls[0]', message: 'Primary refund bank account pre-validation pending EVC/PFMS check.', jumpSection: 'assessee', jumpField: 'bank.account' },
          { id: 'err-2', severity: 'warn', code: 'ITR1-HRA-10', field: 'ScheduleS.AllowancesExemptUs10.Sec10_13A', path: '$.ITR.ITR1.ScheduleS.AllwncExemptUs10[0]', message: 'HRA claim ₹3,60,000 has 2 months rent receipts awaited (Feb–Mar).', jumpSection: 'salary', jumpField: 'salary.hraRent' }
        ]
      },
      signoff: {
        preparerSigned: false,
        reviewerSigned: false,
        approvedHash: null,
        payloadHash: 'sha256:pending-validation-clean',
        previousHash: null
      },
      notes: [
        { id: 'n-1', initials: 'AK', author: 'A. Kapoor', role: 'Reviewer', time: 'Today 11:18', text: 'Please match the rent with the agreement and obtain Feb–Mar receipts before sign-off.' },
        { id: 'n-2', initials: 'PR', author: 'Priya Raman', role: 'Preparer', time: 'Yesterday 17:40', text: 'Form 16 Part A & B reconciled with 26AS (TDS ₹92,000 exact match). Client portal request sent for 2 rent receipts.' }
      ],
      auditTrail: [
        { time: '14:02', actor: 'Priya Raman', action: 'AIS/26AS Pull', detail: 'Imported AIS v3 (3 items) & 26AS; 0 variance on ₹14,20,000 salary & ₹30,000 interest.' },
        { time: '13:45', actor: 'OCR Engine', action: 'Form 16 Proposed (R12)', detail: 'Extracted 24 fields from Form16_AKumar_FY2526.pdf (99.2% confidence); preparer confirmed.' },
        { time: '11:20', actor: 'A. Kapoor', action: 'Reviewer Flag', detail: 'Flagged HRA component for missing Feb–Mar rent receipts.' }
      ]
    },

    {
      id: 'm-deshmukh',
      initials: 'MD',
      name: 'Meera Deshmukh',
      fullName: 'Meera Rajesh Deshmukh',
      pan: 'BGHPD4821K',
      dob: '1984-03-22',
      aadhaarLinked: true,
      residentialStatus: 'Resident & Ordinarily Resident (ROR)',
      filingType: 'Original u/s 139(1)',
      assessmentYear: 'AY 2026-27',
      previousYear: 'FY 2025-26',
      framework: 'ACT_1961',
      itrForm: 'ITR-2',
      status: 'Needs review',
      lane: 'ready_to_review',
      selectedRegime: 'new',
      manager: 'A. Kapoor',
      preparer: 'R. Iyer',
      dueDate: '2026-07-31',
      hasSalary: true,
      hasHP: true,
      hasCG: true,
      hasBusiness: false,
      hasOtherSources: true,
      hasExemptClubbing: false,
      hasDeductions: true,
      hasLosses: true,
      applicability: {
        salary: true,
        houseProperty: true,
        capitalGains: true,
        business: false,
        otherSources: true,
        exemptClubbing: false,
        deductions: true,
        losses: true
      },
      enabledHeads: ['salary', 'house-property', 'capital-gains', 'other-sources', 'deductions', 'losses'],
      activeEmployerIndex: 0,
      sectionStatus: {
        'assessee': 'done',
        'filing': 'done',
        'salary': 'done',
        'house-property': 'done',
        'capital-gains': 'review',
        'business': 'na',
        'other-sources': 'done',
        'exempt-clubbing': 'na',
        'deductions': 'done',
        'losses': 'done',
        'taxes-credits': 'done',
        'tax-waterfall': 'done',
        'reconcile': 'review',
        'books': 'na',
        'portal': 'pending',
        'review': 'pending'
      },
      employers: [
        {
          id: 'emp-infy',
          name: 'Infosys BPM Limited',
          tan: 'BLRI01928C',
          category: 'PRIVATE',
          period: '01 Apr 2025 – 31 Mar 2026',
          employerTdsRegime: 'new',
          employerReportedGross: 1425000,
          employerReportedHraExempt: 0,
          employerReportedTaxable: 1350000,
          employerTdsDeducted: 185000,
          components: [
            { id: 'basic', label: 'Basic salary', amount: 1100000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Form 16'], status: 'ok', editable: true },
            { id: 'da', label: 'Dearness allowance', amount: 0, section: '17(1)', treatmentOld: 'None', treatmentNew: 'None', sources: ['Form 16'], status: 'ok', editable: true, muted: true },
            { id: 'hra', label: 'House rent allowance', amount: 0, section: '10(13A)', treatmentOld: 'None reported', treatmentNew: 'Disallowed u/s 115BAC', sources: ['Form 16'], status: 'wait', editable: true, muted: true },
            { id: 'special', label: 'Special & performance pay', amount: 325000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Form 16'], status: 'ok', editable: true }
          ],
          professionalTax: { amount: 2500, section: '16(iii)', status: 'ok', source: 'Form 16' },
          hraFacts: { rentPaidAnnual: 0, monthlyRent: 0, city: 'Pune', cityClass: 'NON_METRO', monthsCovered: 0, totalMonths: 12, landlordPan: '', ownsResidence: true }
        }
      ],
      salaryEvidence: [
        { id: 'ev-md1', type: 'PDF', badgeClass: '', title: 'Form 16 — Infosys BPM', meta: 'All 24 fields verified against 26AS', status: 'ok', statusLabel: 'Confirmed', ocrConfidence: '99.5%' },
        { id: 'ev-md2', type: 'PDF', badgeClass: 'img', title: 'Zerodha Tax P&L FY 25-26', meta: 'ISIN-wise equity & MF trades imported', status: 'ok', statusLabel: 'Confirmed', ocrConfidence: '98.1%' }
      ],
      houseProperties: [
        {
          id: 'hp-1',
          label: 'Flat 402, Baner Road, Pune',
          type: 'LET_OUT',
          grossRent: 360000,
          municipalTax: 24000,
          interest24b: 165200,
          netOld: 70000,
          netNew: 70000,
          status: 'ok'
        },
        {
          id: 'hp-2',
          label: 'Residence, Hiranandani Meadows, Thane',
          type: 'SELF_OCCUPIED',
          grossRent: 0,
          municipalTax: 0,
          interest24b: 180000,
          netOld: -180000,
          netNew: 0,
          status: 'ok'
        }
      ],
      capitalGains: {
        stcg111A: 120000,
        ltcg112A: 385000,
        ltcg112AExemption: 125000,
        stcgOther: 0,
        ltcgOther: 0,
        bfStclSetOff: 20000,
        rows: [
          { id: 'cg-1', asset: 'HDFC Bank Ltd (120 sh)', source: 'Zerodha', period: 'Long Term (>12m)', buyDate: '2017-06-12', sellDate: '2025-11-18', saleVal: 222000, cost: 92000, fmv31Jan18: 118000, indexedOrGrandfatheredCost: 118000, gain: 104000, section: '112A', status: 'ok' },
          { id: 'cg-2', asset: 'Nifty 50 Index Fund (CAMS)', source: 'CAMS CAS', period: 'Long Term (>12m)', buyDate: '2021-03-04', sellDate: '2026-01-22', saleVal: 615000, cost: 334000, fmv31Jan18: null, indexedOrGrandfatheredCost: 334000, gain: 281000, section: '112A', status: 'ok' },
          { id: 'cg-3', asset: 'Tata Motors Ltd (450 sh)', source: 'Zerodha vs AIS', period: 'Short Term (<=12m)', buyDate: '2025-07-02', sellDate: '2026-02-10', saleVal: 445000, cost: 325000, fmv31Jan18: null, indexedOrGrandfatheredCost: 325000, gain: 120000, section: '111A', status: 'review', flag: 'AIS reports ₹4,48,200 gross sale value (brokerage ₹3,200 variance)' }
        ]
      },
      business: { enabled: false, turnover: 0, netProfit: 0, taxableProfit: 0, presumptive: false, section44AB: false, tbRows: [], clauses3CD: [] },
      otherSources: {
        items: [
          { id: 'md-os1', label: 'Equity Dividends (ITC, TCS, Infosys)', amount: 45000, section: '56(2)', source: 'AIS', status: 'ok' },
          { id: 'md-os2', label: 'Savings Bank Interest', amount: 15000, section: '56(2)', source: 'AIS', status: 'ok' }
        ]
      },
      exemptClubbing: { exemptItems: [], clubbingItems: [] },
      deductions: {
        c80: 150000,
        ccd1b: 50000,
        d80: 25000,
        tta80: 0,
        g80: 0,
        items: [
          { code: '80C', label: 'ELSS + Home Loan Principal', claimed: 150000, cap: 150000, oldAllowed: true, newAllowed: false, source: 'Bank Cert', status: 'ok' },
          { code: '80CCD(1B)', label: 'NPS Tier-I Additional Contribution', claimed: 50000, cap: 50000, oldAllowed: true, newAllowed: false, source: 'CRA Statement', status: 'ok' },
          { code: '80D', label: 'Health Insurance (Self + Parents)', claimed: 25000, cap: 50000, oldAllowed: true, newAllowed: false, source: 'Policy', status: 'ok' }
        ]
      },
      losses: {
        broughtForward: [
          { ay: 'AY 2024-25', head: 'Short Term Capital Loss', original: 20000, setOff: 20000, carryForward: 0, expiryAy: 'AY 2032-33' }
        ],
        currentYearSetOff: [
          { sourceHead: 'House Property (Old Regime only)', amount: 110000, againstHead: 'Salary', section: '71(3A)', note: 'Not eligible under s.115BAC' }
        ]
      },
      credits: {
        tdsSalary: 185000,
        tdsOther: 4500,
        tcs: 0,
        advanceTax: 35000,
        selfAssessment: 0,
        challans: [
          { id: 'ch-m1', type: 'TDS 192', deductor: 'Infosys BPM Ltd', bsr: '—', date: '31 Mar 2026', amount: 185000, status: 'ok' },
          { id: 'ch-m2', type: 'TDS 194', deductor: 'ITC / TCS Dividends', bsr: '—', date: '15 Feb 2026', amount: 4500, status: 'ok' },
          { id: 'ch-m3', type: 'Adv Tax 100', deductor: 'HDFC Netbanking (Challan 280)', bsr: '0510002', date: '14 Mar 2026', amount: 35000, status: 'ok' }
        ]
      },
      interest: { a234: 0, b234: 0, c234: 1240, f234: 0 },
      aisLines: [
        { id: 'm-ais1', category: 'Salary u/s 192', sourceName: 'Infosys BPM Ltd', aisVal: 1425000, tisVal: 1425000, f26asVal: 1425000, docVal: 1425000, booksVal: 1425000, diffSinceLast: 0, status: 'matched', action: 'Accepted' },
        { id: 'm-ais2', category: 'Sale of Securities (SFT-17)', sourceName: 'Zerodha Broking (Tata Motors)', aisVal: 448200, tisVal: 448200, f26asVal: 0, docVal: 445000, booksVal: 445000, diffSinceLast: 3200, status: 'mismatch', action: 'Needs review' },
        { id: 'm-ais3', category: 'Dividend u/s 194', sourceName: 'NSDL / CDSL Issuers', aisVal: 45000, tisVal: 45000, f26asVal: 45000, docVal: 45000, booksVal: 45000, diffSinceLast: 0, status: 'matched', action: 'Accepted' }
      ],
      bankVerification: { account: 'ICICI Bank · XXXX9104', ifsc: 'ICIC0000104', validated: true, evcReady: true },
      schemaValidation: {
        formVersion: 'ITR-2 Schema v1.1 (AY 2026-27)',
        errors: [
          { id: 'm-err1', severity: 'error', code: 'ITR2-CG-111A', field: 'ScheduleCG.ShortTermCapGainFor20Per.FullConsideration', path: '$.ITR.ITR2.ScheduleCG.ShortTermCapGain[0].FullValue', message: 'AIS SFT-17 sale value (₹4,48,200) differs by ₹3,200 from broker Tax P&L (₹4,45,000); reconcile or submit AIS feedback.', jumpSection: 'capital-gains', jumpField: 'cg.2.saleVal' }
        ]
      },
      signoff: { preparerSigned: true, reviewerSigned: false, approvedHash: null, payloadHash: 'sha256:4a9b10c7…9e21f310', previousHash: null },
      notes: [
        { id: 'mn-1', initials: 'RI', author: 'R. Iyer', role: 'Preparer', time: 'Today 10:05', text: 'Grandfathering u/s 112A applied for HDFC Bank (31-Jan-2018 FMV ₹1,18,000 > Cost ₹92,000). ₹3,200 Tata Motors brokerage variance in AIS.' }
      ],
      auditTrail: [
        { time: '10:05', actor: 'R. Iyer', action: 'Broker Import', detail: 'Imported Zerodha & CAMS CAS statements; matched 2 of 3 SFT-17 lines.' }
      ]
    },

    {
      id: 'suresh-traders',
      initials: 'ST',
      name: 'Suresh Traders',
      fullName: 'Suresh K. Nair (Prop. Suresh Traders)',
      pan: 'AEKPN7712M',
      dob: '1976-11-08',
      aadhaarLinked: true,
      residentialStatus: 'Resident & Ordinarily Resident (ROR)',
      filingType: 'Original u/s 139(1) — Tax Audit 44AB',
      assessmentYear: 'AY 2026-27',
      previousYear: 'FY 2025-26',
      framework: 'ACT_1961',
      itrForm: 'ITR-3',
      status: 'With reviewer',
      lane: 'with_reviewer',
      selectedRegime: 'new',
      manager: 'A. Kapoor',
      preparer: 'Priya Raman',
      dueDate: '2026-10-31',
      hasSalary: false,
      hasHP: false,
      hasCG: false,
      hasBusiness: true,
      hasOtherSources: true,
      hasExemptClubbing: false,
      hasDeductions: true,
      hasLosses: false,
      applicability: {
        salary: false,
        houseProperty: false,
        capitalGains: false,
        business: true,
        otherSources: true,
        exemptClubbing: false,
        deductions: true,
        losses: false
      },
      enabledHeads: ['business', 'other-sources', 'deductions'],
      activeEmployerIndex: 0,
      sectionStatus: {
        'assessee': 'done',
        'filing': 'done',
        'salary': 'na',
        'house-property': 'na',
        'capital-gains': 'na',
        'business': 'done',
        'other-sources': 'done',
        'exempt-clubbing': 'na',
        'deductions': 'done',
        'losses': 'na',
        'taxes-credits': 'review',
        'tax-waterfall': 'done',
        'reconcile': 'done',
        'books': 'done',
        'portal': 'done',
        'review': 'review'
      },
      employers: [],
      salaryEvidence: [],
      houseProperties: [],
      capitalGains: { stcg111A: 0, ltcg112A: 0, stcgOther: 0, ltcgOther: 0, rows: [] },
      business: {
        enabled: true,
        businessName: 'Suresh Traders (Electrical Wholesale)',
        natureCode: '09004 — Wholesale Trade',
        presumptive: false,
        section44AB: true,
        turnover: 24850000,
        grossProfit: 4620000,
        netProfitBooks: 1840000,
        addBacks43B_40a: 130000,
        depreciationDiff: 120000,
        taxableProfit: 1850000,
        bsAssetsTotal: 9420000,
        bsLiabTotal: 9420000,
        tbRows: [
          { ledger: 'Sales — GST Taxable', group: 'Direct Incomes', dr: 0, cr: 24850000, itrLink: 'Trading A/c · Sales (1A)', status: 'ok' },
          { ledger: 'Purchases & Freight Inward', group: 'Direct Expenses', dr: 20230000, cr: 0, itrLink: 'Trading A/c · Purchases (9)', status: 'ok' },
          { ledger: 'Staff Salaries & Bonus', group: 'Indirect Expenses', dr: 1460000, cr: 0, itrLink: 'P&L · Compensation to Employees', status: 'ok' },
          { ledger: 'Vendor MSME Payable >45d (s.43B(h))', group: 'Current Liabilities', dr: 0, cr: 85000, itrLink: 'Schedule BP · Add back s.43B(h)', status: 'review' },
          { ledger: 'Professional Fees (TDS short u/s 194J)', group: 'Indirect Expenses', dr: 150000, cr: 0, itrLink: 'Schedule BP · 30% disallowance 40(a)(ia)', status: 'ok' },
          { ledger: 'Depreciation (Books vs IT Act s.32)', group: 'Depreciation', dr: 280000, cr: 0, itrLink: 'Schedule DPM / DOA (IT Act: ₹4,00,000)', status: 'ok' }
        ],
        clauses3CD: [
          { clause: 'Clause 11', title: 'Books of Account Maintained (TallyPrime)', status: 'ok' },
          { clause: 'Clause 18', title: 'Depreciation Allowable u/s 32 (Block-wise)', status: 'ok' },
          { clause: 'Clause 21(b)', title: 'Inadmissible u/s 40(a)(ia) — ₹45,000', status: 'ok' },
          { clause: 'Clause 22 / 26', title: 'MSME s.43B(h) Delayed Payments — ₹85,000', status: 'review' },
          { clause: 'Clause 34(a)', title: 'TDS Compliance & 26Q/24Q Reconciliation', status: 'ok' }
        ]
      },
      otherSources: {
        items: [
          { id: 'st-os1', label: 'Business FD Interest (Canara Bank)', amount: 110000, section: '56(2)', source: '26AS / AIS', status: 'ok' }
        ]
      },
      exemptClubbing: { exemptItems: [], clubbingItems: [] },
      deductions: {
        c80: 150000,
        ccd1b: 0,
        d80: 35000,
        tta80: 0,
        g80: 0,
        items: [
          { code: '80C', label: 'LIC + PPF', claimed: 150000, cap: 150000, oldAllowed: true, newAllowed: false, source: 'Receipts', status: 'ok' },
          { code: '80D', label: 'Senior Citizen Parents Health Insurance', claimed: 35000, cap: 50000, oldAllowed: true, newAllowed: false, source: 'Policy', status: 'ok' }
        ]
      },
      losses: { broughtForward: [], currentYearSetOff: [] },
      credits: {
        tdsSalary: 0,
        tdsOther: 142000,
        tcs: 0,
        advanceTax: 160000,
        selfAssessment: 0,
        challans: [
          { id: 'ch-s1', type: 'TDS 194C/194A', deductor: 'Trade Debtors & Canara Bank', bsr: '—', date: '31 Mar 2026', amount: 142000, status: 'ok' },
          { id: 'ch-s2', type: 'Adv Tax Q3', deductor: 'Canara Bank (Challan 280)', bsr: '0240018', date: '14 Dec 2025', amount: 90000, status: 'ok' },
          { id: 'ch-s3', type: 'Adv Tax Q4', deductor: 'Canara Bank (Challan 280)', bsr: '0240018', date: '15 Mar 2026', amount: 70000, status: 'ok' }
        ]
      },
      interest: { a234: 0, b234: 0, c234: 4850, f234: 0 },
      aisLines: [
        { id: 's-ais1', category: 'GST Turnover (GSTR-1)', sourceName: 'GSTN Portal', aisVal: 24850000, tisVal: 24850000, f26asVal: 0, docVal: 24850000, booksVal: 24850000, diffSinceLast: 0, status: 'matched', action: 'Accepted' },
        { id: 's-ais2', category: 'Interest u/s 194A', sourceName: 'Canara Bank', aisVal: 110000, tisVal: 110000, f26asVal: 110000, docVal: 110000, booksVal: 110000, diffSinceLast: 0, status: 'matched', action: 'Accepted' }
      ],
      bankVerification: { account: 'Canara Bank · XXXX3309', ifsc: 'CNRB0001420', validated: true, evcReady: true },
      schemaValidation: {
        formVersion: 'ITR-3 Schema v1.0 (AY 2026-27)',
        errors: []
      },
      signoff: { preparerSigned: true, reviewerSigned: false, approvedHash: null, payloadHash: 'sha256:e812c99b…14ad7c02', previousHash: null },
      notes: [
        { id: 'sn-1', initials: 'PR', author: 'Priya Raman', role: 'Preparer', time: 'Today 09:30', text: 'Tally Trial Balance tied out (Assets = Liabilities = ₹94,20,000). Clause 22 MSME s.43B(h) ₹85,000 added back in Schedule BP.' }
      ],
      auditTrail: [
        { time: '09:30', actor: 'Priya Raman', action: 'Submitted to Reviewer', detail: 'Locked computation & 3CD draft for CA A. Kapoor review.' }
      ]
    },

    {
      id: 'rohan-iyer-ty26',
      initials: 'RI',
      name: 'Rohan Iyer (TY26)',
      fullName: 'Rohan Subramanian Iyer',
      pan: 'CLQPI9034R',
      dob: '1992-05-19',
      aadhaarLinked: true,
      residentialStatus: 'Resident & Ordinarily Resident (ROR)',
      filingType: 'Preview Draft — TY 2026-27 (Act 2025)',
      assessmentYear: 'TY 2026-27',
      previousYear: 'FY 2026-27',
      framework: 'ACT_2025',
      itrForm: 'ITR-1 (TY26)',
      status: 'Draft (Track B)',
      lane: 'waiting_client',
      selectedRegime: 'new',
      manager: 'A. Kapoor',
      preparer: 'Priya Raman',
      dueDate: '2027-07-31',
      hasSalary: true,
      hasHP: false,
      hasCG: false,
      hasBusiness: false,
      hasOtherSources: true,
      hasExemptClubbing: false,
      hasDeductions: true,
      hasLosses: false,
      applicability: {
        salary: true,
        houseProperty: false,
        capitalGains: false,
        business: false,
        otherSources: true,
        exemptClubbing: false,
        deductions: true,
        losses: false
      },
      enabledHeads: ['salary', 'other-sources', 'deductions'],
      activeEmployerIndex: 0,
      sectionStatus: {
        'assessee': 'done',
        'filing': 'done',
        'salary': 'done',
        'house-property': 'na',
        'capital-gains': 'na',
        'business': 'na',
        'other-sources': 'done',
        'exempt-clubbing': 'na',
        'deductions': 'done',
        'losses': 'na',
        'taxes-credits': 'done',
        'tax-waterfall': 'review',
        'reconcile': 'done',
        'books': 'na',
        'portal': 'pending',
        'review': 'pending'
      },
      employers: [
        {
          id: 'emp-tech',
          name: 'TechCorp India Pvt Ltd',
          tan: 'BLRT99201A',
          category: 'PRIVATE',
          period: '01 Apr 2026 – 31 Mar 2027',
          employerTdsRegime: 'new',
          employerReportedGross: 1700000,
          employerReportedHraExempt: 0,
          employerReportedTaxable: 1625000,
          employerTdsDeducted: 145000,
          components: [
            { id: 'basic', label: 'Basic salary', amount: 1200000, section: 'Act 2025 s.15', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Payroll Projection'], status: 'ok', editable: true },
            { id: 'hra', label: 'House rent allowance', amount: 300000, section: 'Act 2025 Sch. II', treatmentOld: 'Exempt (if opted)', treatmentNew: 'Taxable under default regime', sources: ['Payroll Projection'], status: 'ok', editable: true },
            { id: 'special', label: 'Special allowance', amount: 200000, section: 'Act 2025 s.15', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Payroll Projection'], status: 'ok', editable: true }
          ],
          professionalTax: { amount: 2400, section: 'Act 2025 s.19', status: 'ok', source: 'Payroll' },
          hraFacts: { rentPaidAnnual: 360000, monthlyRent: 30000, city: 'Bengaluru', cityClass: 'NON_METRO', monthsCovered: 12, totalMonths: 12, landlordPan: 'BKLPS4410E', ownsResidence: false }
        }
      ],
      salaryEvidence: [
        { id: 'ev-r1', type: 'PDF', badgeClass: '', title: 'Q1–Q2 Payslips (FY 2026-27)', meta: 'Track B projection — Income-tax Act, 2025', status: 'ok', statusLabel: 'Confirmed', ocrConfidence: '98.0%' }
      ],
      houseProperties: [],
      capitalGains: { stcg111A: 0, ltcg112A: 0, stcgOther: 0, ltcgOther: 0, rows: [] },
      business: { enabled: false, turnover: 0, netProfit: 0, taxableProfit: 0, presumptive: false, section44AB: false, tbRows: [], clauses3CD: [] },
      otherSources: {
        items: [{ id: 'ri-os1', label: 'Bank Interest (Projected)', amount: 40000, section: 'Act 2025 s.92', source: 'Bank', status: 'ok' }]
      },
      exemptClubbing: { exemptItems: [], clubbingItems: [] },
      deductions: {
        c80: 150000, ccd1b: 0, d80: 25000, tta80: 0, g80: 0,
        items: [
          { code: '80C (Saved s.536)', label: 'PPF / ELSS', claimed: 150000, cap: 150000, oldAllowed: true, newAllowed: false, source: 'Projection', status: 'ok' }
        ]
      },
      losses: { broughtForward: [], currentYearSetOff: [] },
      credits: {
        tdsSalary: 145000, tdsOther: 0, tcs: 0, advanceTax: 0, selfAssessment: 0,
        challans: [{ id: 'ch-r1', type: 'TDS (Act 2025)', deductor: 'TechCorp India Pvt Ltd', bsr: '—', date: 'Projection', amount: 145000, status: 'ok' }]
      },
      interest: { a234: 0, b234: 0, c234: 0, f234: 0 },
      aisLines: [
        { id: 'r-ais1', category: 'Salary Projection', sourceName: 'TechCorp India Pvt Ltd', aisVal: 1700000, tisVal: 1700000, f26asVal: 145000, docVal: 1700000, booksVal: 1700000, diffSinceLast: 0, status: 'matched', action: 'Preview' }
      ],
      bankVerification: { account: 'Axis Bank · XXXX6619', ifsc: 'UTIB0000009', validated: true, evcReady: true },
      schemaValidation: {
        formVersion: 'TY 2026-27 (Act 2025) — Official CBDT Schema Not Yet Notified (R10)',
        errors: [
          { id: 'r-err1', severity: 'error', code: 'R3-TRACK-B-GATE', field: 'Schema.OfficialNotification', path: '$.Framework.Act2025', message: 'Track B (Income-tax Act, 2025 & Rules 2026): official ITR schema not yet notified; filing export gated until R1/R10 release.', jumpSection: 'assessee', jumpField: 'assessee.filingType' }
        ]
      },
      signoff: { preparerSigned: false, reviewerSigned: false, approvedHash: null, payloadHash: 'sha256:track-b-preview-locked', previousHash: null },
      notes: [
        { id: 'rn-1', initials: 'AK', author: 'A. Kapoor', role: 'Reviewer', time: 'Today 08:50', text: 'Keep strictly isolated under Track B (Income-tax Act, 2025, s.536 savings). Do not mix with AY 2026-27 Act 1961 returns (R3).' }
      ],
      auditTrail: [
        { time: '08:50', actor: 'System (R3 Guard)', action: 'Framework Routed', detail: 'Isolated to Track B (TY 2026-27 / Income-tax Act, 2025).' }
      ]
    }
  ];

  const PRACTICE_DATA = {
    firmName: 'SVMD & Associates, Chartered Accountants',
    seasonLabel: 'AY 2026-27 Filing Season · 214 Active Returns',
    daysToDueDate: 68,
    lanes: [
      { id: 'ready_to_review', label: 'Ready to Review', count: 34, color: 'ind' },
      { id: 'needs_preparer', label: 'Needs Preparer', count: 62, color: 'amb' },
      { id: 'waiting_client', label: 'Waiting on Client', count: 41, color: 'muted' },
      { id: 'with_reviewer', label: 'With Reviewer', count: 29, color: 'ind' },
      { id: 'filed', label: 'Filed & Verified', count: 48, color: 'ok' }
    ],
    queueExtras: [
      { id: 'q-5', name: 'Vikramjit Singh', pan: 'ABWPS1129D', itr: 'ITR-4', year: 'AY 2026-27', lane: 'ready_to_review', manager: 'A. Kapoor', preparer: 'R. Iyer', ais: 'Matched', taxDelta: '₹4,200 Refund', fee: '₹6,500', feeStatus: 'Paid' },
      { id: 'q-6', name: 'Kavita Mehta', pan: 'AFGPM8820Q', itr: 'ITR-2', year: 'AY 2026-27', lane: 'waiting_client', manager: 'S. Kulkarni', preparer: 'Priya Raman', ais: '2 Mismatches', taxDelta: '₹18,400 Payable', fee: '₹12,000', feeStatus: 'Billed' },
      { id: 'q-7', name: 'Apex Medtech LLP', pan: 'AALFA4092N', itr: 'ITR-5', year: 'AY 2026-27', lane: 'with_reviewer', manager: 'A. Kapoor', preparer: 'N. Joshi', ais: 'Matched', taxDelta: '₹1,42,000 Payable', fee: '₹35,000', feeStatus: 'Paid' },
      { id: 'q-8', name: 'Dr. Sunita Rao', pan: 'AGZPR5501H', itr: 'ITR-3', year: 'AY 2026-27', lane: 'needs_preparer', manager: 'S. Kulkarni', preparer: 'R. Iyer', ais: '1 New Entry', taxDelta: '₹22,150 Payable', fee: '₹18,000', feeStatus: 'Unbilled' },
      { id: 'q-9', name: 'Nikhil Verma', pan: 'BKMNV3391L', itr: 'ITR-1', year: 'AY 2026-27', lane: 'filed', manager: 'A. Kapoor', preparer: 'Priya Raman', ais: 'Matched', taxDelta: '₹9,800 Refund', fee: '₹3,500', feeStatus: 'Paid' },
      { id: 'q-10', name: 'Priyanka Shah', pan: 'CDTPS7741F', itr: 'ITR-2', year: 'AY 2026-27', lane: 'filed', manager: 'S. Kulkarni', preparer: 'N. Joshi', ais: 'Matched', taxDelta: '₹14,600 Refund', fee: '₹9,500', feeStatus: 'Paid' }
    ],
    notices: [
      {
        id: 'not-143-1',
        clientId: 'm-deshmukh',
        clientName: 'Meera Deshmukh',
        pan: 'BGHPD4821K',
        ay: 'AY 2025-26',
        section: '143(1)(a) Intimation',
        din: 'CPC/2526/A4/10948271',
        issueDate: '2026-11-10',
        dueDate: '2026-12-10',
        filedTax: 184200,
        cpcTax: 202800,
        demand: 18600,
        status: 'Response Due',
        diffRows: [
          { head: 'Salary u/s 16(ia) Standard Deduction', filed: 75000, cpc: 75000, variance: 0, note: 'Matched' },
          { head: 'LTCG u/s 112A Exemption', filed: 125000, cpc: 100000, variance: -25000, note: 'CPC applied older ₹1L cap instead of ₹1.25L' },
          { head: 'TDS Credit u/s 194 (26AS timing)', filed: 185000, cpc: 171400, variance: -13600, note: 'Q4 deductor revision processed after CPC run' }
        ]
      },
      {
        id: 'not-139-9',
        clientId: 'suresh-traders',
        clientName: 'Suresh Traders',
        pan: 'AEKPN7712M',
        ay: 'AY 2025-26',
        section: '139(9) Defective Notice',
        din: 'CPC/2526/D9/88392014',
        issueDate: '2026-11-18',
        dueDate: '2026-12-03',
        filedTax: 312000,
        cpcTax: 312000,
        demand: 0,
        status: 'Drafting Reply',
        diffRows: [
          { head: 'Audit Report 3CB-3CD Ack Link', filed: 1, cpc: 0, variance: 1, note: 'Form 3CD revised UDIN needs linking in ITR-3 Part A-Gen' }
        ]
      },
      {
        id: 'not-245',
        clientId: 'a-kumar',
        clientName: 'A. Kumar',
        pan: 'ABCDE1234F',
        ay: 'AY 2024-25',
        section: 'u/s 245 Refund Adjustment',
        din: 'CPC/2425/R2/55019283',
        issueDate: '2026-10-29',
        dueDate: '2026-11-28',
        filedTax: 64000,
        cpcTax: 66400,
        demand: 2400,
        status: 'Resolved',
        diffRows: [
          { head: 'Interest 234C Adjustment', filed: 0, cpc: 2400, variance: 2400, note: 'Client agreed to adjustment; closed' }
        ]
      }
    ],
    ops: {
      advanceTaxCalendar: [
        { installment: 'Q1 (15 Jun 2026)', minPct: '15%', applicableClients: 78, paidCount: 74, shortfallAlerts: 4, totalCollected: '₹42,80,000' },
        { installment: 'Q2 (15 Sep 2026)', minPct: '45%', applicableClients: 78, paidCount: 71, shortfallAlerts: 7, totalCollected: '₹1,18,40,000' },
        { installment: 'Q3 (15 Dec 2026)', minPct: '75%', applicableClients: 82, paidCount: 0, shortfallAlerts: 12, totalCollected: 'Upcoming' },
        { installment: 'Q4 (15 Mar 2027)', minPct: '100%', applicableClients: 82, paidCount: 0, shortfallAlerts: 0, totalCollected: 'Scheduled' }
      ],
      billing: [
        { client: 'Apex Medtech LLP', service: 'ITR-5 + 44AB Audit + Transfer Pricing', fee: 35000, status: 'Paid', invoice: 'INV-26-104' },
        { client: 'Suresh Traders', service: 'ITR-3 + Form 3CB-3CD Tax Audit', fee: 24000, status: 'Billed', invoice: 'INV-26-119' },
        { client: 'Meera Deshmukh', service: 'ITR-2 (Capital Gains + Dual HP)', fee: 12000, status: 'Billed', invoice: 'INV-26-127' },
        { client: 'A. Kumar', service: 'ITR-1 Salary & HRA Filing', fee: 3500, status: 'Unbilled', invoice: 'Draft' }
      ],
      registers: [
        { register: '44AB Tax Audit UDIN Register', records: 38, pending: 4, owner: 'CA A. Kapoor', lastUpdated: '2026-11-24' },
        { register: '139(1) / 139(4) Return Filing Register', records: 214, pending: 166, owner: 'Priya Raman', lastUpdated: '2026-11-25' },
        { register: '143(1) & Notice Response Tracker', records: 7, pending: 2, owner: 'R. Iyer', lastUpdated: '2026-11-25' },
        { register: 'Form 10-IEA (Opt-out New Regime) Register', records: 19, pending: 1, owner: 'CA A. Kapoor', lastUpdated: '2026-11-23' }
      ]
    }
  };

  global.TaxSuiteData = {
    RULE_PACK,
    CLIENTS,
    PRACTICE_DATA
  };
})(window);
