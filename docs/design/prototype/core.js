/* SVMD TaxSuite — Single-Canvas Luxury Core Shell, Deterministic Engine & Module Contract
 * Owns: 56px Top Command Bar, Quick-Entry Parser, 164px Anchor Strip,
 *       Continuous Return Sheet (Assessee + Salary & HRA + Conditional Section Slots),
 *       Split-Canvas Dock & Wide Slide-Over Drawer Host, Right Live Consequence & Governance Rail.
 */
(function (global) {
  'use strict';

  const Data = global.TaxSuiteData;

  /* ==================== MODULE REGISTRY CONTRACT ==================== */
  const TaxSuiteModules = global.TaxSuiteModules || {};
  TaxSuiteModules.sections = TaxSuiteModules.sections || {};
  TaxSuiteModules.drawers = TaxSuiteModules.drawers || {};
  TaxSuiteModules.registerSection = function (id, fn) {
    this.sections[id] = fn;
  };
  TaxSuiteModules.registerDrawer = function (id, fn) {
    this.drawers[id] = fn;
  };
  TaxSuiteModules.register = function (key, fn) {
    if (String(key).startsWith('section:')) this.sections[key.slice(8)] = fn;
    else if (String(key).startsWith('drawer:')) this.drawers[key.slice(7)] = fn;
    else this.sections[key] = fn;
  };
  global.TaxSuiteModules = TaxSuiteModules;

  /* ==================== APP STATE ==================== */
  const state = {
    clientId: 'a-kumar',
    activeSection: 'salary',
    anchorCollapsed: false,
    clientMenuOpen: false,
    filterExceptions: false,
    activeDrawer: null,      // null | 'queue' | 'ais' | 'books' | 'notices' | 'portal' | 'review' | 'ops' | 'explain'
    drawerMode: null,        // 'split' | 'wide'
    activeEvidenceId: 'ev-f16',
    notesTab: 'notes',       // 'notes' | 'audit'
    revealPanInHeader: false,
    cmdQuery: '',
    cmdOpen: false,
    cmdIndex: 0,
    pendingFocusField: null,
    flashField: null
  };

  /* ==================== FORMATTING, CRYPTO SHA-256 & ICONS ==================== */
  function fmtNum(n) {
    const v = Math.round(Number(n) || 0);
    const neg = v < 0;
    const abs = Math.abs(v).toLocaleString('en-IN');
    return neg ? '-' + abs : abs;
  }

  function fmtINR(n, withSymbol = true) {
    const v = Math.round(Number(n) || 0);
    const neg = v < 0;
    const abs = Math.abs(v).toLocaleString('en-IN');
    return (neg ? '-' : '') + (withSymbol ? '₹' : '') + abs;
  }

  function maskPan(pan) {
    const s = String(pan || '');
    if (s.length !== 10) return s;
    return s.slice(0, 5) + '••••' + s.slice(9);
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Synchronous pure-JS SHA-256 for real deterministic R13 payload fingerprinting
  function sha256Hex(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const maxWord = Math.pow(2, 32);
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = sha256Hex.h = sha256Hex.h || [];
    const k = sha256Hex.k = sha256Hex.k || [];
    let primeCounter = k.length;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    const h = hash.slice(0, 8);
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = h.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = h[0], e = h[4];
        const temp1 = h[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & h[5]) ^ ((~e) & h[6])) +
          k[i] +
          (w[i] = i < 16 ? w[i] : (
            w[i - 16] +
            (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
            w[i - 7] +
            (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
        h.unshift((temp1 + temp2) | 0);
        h[4] = (h[4] + temp1) | 0;
        h.pop();
      }
      for (let i = 0; i < 8; i++) h[i] = (h[i] + oldHash[i]) | 0;
    }
    let out = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (h[i] >> (j * 8)) & 255;
        out += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return out;
  }

  function getPayloadHash(client) {
    const c = client || getActiveClient();
    const comp = computeClient(c);
    const canonical = JSON.stringify({
      id: c.id,
      fw: c.framework,
      reg: c.selectedRegime,
      filing: c.filingType,
      name: c.fullName,
      bank: c.bankVerification,
      emp: (c.employers || []).map(e => ({
        c: (e.components || []).map(x => [x.id, x.amount, x.status]),
        pt: e.professionalTax && e.professionalTax.amount,
        hra: e.hraFacts
      })),
      hp: c.houseProperties,
      cg: c.capitalGains,
      biz: c.business && c.business.enabled ? {
        t: c.business.turnover,
        np: c.business.netProfitBooks,
        add: c.business.addBacks43B_40a,
        dep: c.business.depreciationDiff,
        tp: c.business.taxableProfit,
        pr: c.business.presumptive
      } : null,
      os: c.otherSources,
      via: (c.deductions && c.deductions.items || []).map(d => [d.code, d.claimed]),
      cr: c.credits,
      intr: c.interest,
      ais: (c.aisLines || []).map(l => [l.id, l.booksVal, l.status]),
      ti: comp.active.totalIncome,
      tax: comp.active.totalLiability
    });
    const hex = sha256Hex(canonical);
    return 'sha256:' + hex.slice(0, 12) + '…' + hex.slice(-8);
  }

  function invalidateApproval(client, reason) {
    const c = client || getActiveClient();
    const liveHash = getPayloadHash(c);
    c.signoff = c.signoff || { preparerSigned: false, reviewerSigned: false, approvedHash: null, payloadHash: liveHash };
    c.signoff.payloadHash = liveHash;
    if (c.signoff.reviewerSigned && c.signoff.approvedHash && c.signoff.approvedHash !== liveHash) {
      c.signoff.previousHash = c.signoff.approvedHash;
      c.signoff.reviewerSigned = false;
      c.sectionStatus.review = 'review';
      c.status = 'Re-approval Needed (R13)';
      addAuditEvent(c.id, c.preparer, 'System (R13)', 'Approval Hash Invalidated', (reason || 'Return data modified') + ' — prior sign-off invalidated.');
      return true;
    }
    return false;
  }

  const ICONS = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
    search: '<svg class="i" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    bell: '<svg class="i" viewBox="0 0 24 24"><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a2 2 0 003.4 0"/></svg>',
    chevronRight: '<svg class="i" viewBox="0 0 24 24" style="width:12px;height:12px"><path d="M9 6l6 6-6 6"/></svg>',
    chevronDown: '<svg class="i" viewBox="0 0 24 24" style="width:13px;height:13px"><path d="M6 9l6 6 6-6"/></svg>',
    chevronLeft: '<svg class="i" viewBox="0 0 24 24" style="width:13px;height:13px"><path d="M15 6l-6 6 6 6"/></svg>',
    plus: '<svg class="i" viewBox="0 0 24 24" style="width:13px;height:13px"><path d="M12 5v14M5 12h14"/></svg>',
    briefcase: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 12h18"/></svg>',
    download: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>',
    bars: '<svg class="i" viewBox="0 0 24 24" style="color:var(--ind)"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    filter: '<svg class="i" viewBox="0 0 24 24"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5z"/></svg>',
    shield: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 5-3.5 8-7 9-3.5-1-7-4-7-9V6l7-3z"/></svg>',
    link: '<svg class="i" viewBox="0 0 24 24" style="width:13px;height:13px"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>',
    close: '<svg class="i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  function icon(name) {
    return ICONS[name] || '';
  }

  function statusIcon(st) {
    if (st === 'ok' || st === 'done' || st === 'matched') {
      return '<span class="st-dot ok" title="Verified / Confirmed">' + ICONS.check + '</span>';
    }
    if (st === 'review' || st === 'warn' || st === 'mismatch') {
      return '<span class="st-dot amb" title="Needs Review / Awaited"></span>';
    }
    if (st === 'error' || st === 'bad') {
      return '<span class="st-dot bad" title="Blocking Error"></span>';
    }
    return '<span class="st-dot wait" title="Pending / Nil"></span>';
  }

  /* ==================== DETERMINISTIC TAX ENGINE (R6/R8) ==================== */
  function computeSalaryDetail(client, regime) {
    const reg = regime === 'old' ? 'old' : 'new';
    const employers = client.employers || [];
    if (!employers.length) {
      return {
        gross: 0,
        hraExempt: 0,
        stdDeduction: 0,
        profTax: 0,
        sec16Total: 0,
        netSalary: 0,
        employerBreakdown: []
      };
    }

    let gross = 0;
    let hraExemptTotal = 0;
    let profTaxTotal = 0;
    const employerBreakdown = employers.map(emp => {
      const comps = emp.components || [];
      const empGross = comps.reduce((s, c) => s + Math.round(Number(c.amount) || 0), 0);
      const basic = Math.round(Number((comps.find(c => c.id === 'basic') || {}).amount) || 0);
      const da = Math.round(Number((comps.find(c => c.id === 'da') || {}).amount) || 0);
      const hraRec = Math.round(Number((comps.find(c => c.id === 'hra') || {}).amount) || 0);
      const hraFacts = emp.hraFacts || { rentPaidAnnual: 0, cityClass: 'NON_METRO', ownsResidence: false };
      const salaryForRule2A = basic + da;
      const rentLess10Pct = Math.max(0, Math.round(Number(hraFacts.rentPaidAnnual) || 0) - Math.round(salaryForRule2A * 0.10));
      const metroPct = hraFacts.cityClass === 'METRO' ? 0.50 : 0.40;
      const cityLimit = Math.round(salaryForRule2A * metroPct);
      const leastOf3 = hraRec > 0 && !hraFacts.ownsResidence
        ? Math.max(0, Math.min(hraRec, rentLess10Pct, cityLimit))
        : 0;
      const empHraExempt = reg === 'old' ? leastOf3 : 0;
      const empProfTax = reg === 'old' ? Math.round(Number((emp.professionalTax || {}).amount) || 0) : 0;

      gross += empGross;
      hraExemptTotal += empHraExempt;
      profTaxTotal += empProfTax;

      return {
        employerId: emp.id,
        employerName: emp.name,
        gross: empGross,
        salaryForRule2A,
        hraRec,
        rentLess10Pct,
        cityLimit,
        metroPct,
        leastOf3,
        hraExempt: empHraExempt,
        profTax: empProfTax
      };
    });

    const salaryAfterSec10 = Math.max(0, gross - hraExemptTotal);
    const stdCap = reg === 'old' ? 50000 : 75000;
    const stdDeduction = salaryAfterSec10 > 0 ? Math.min(salaryAfterSec10, stdCap) : 0;
    const sec16Total = stdDeduction + profTaxTotal;
    const netSalary = Math.max(0, salaryAfterSec10 - sec16Total);

    return {
      gross,
      hraExempt: hraExemptTotal,
      stdDeduction,
      profTax: profTaxTotal,
      sec16Total,
      netSalary,
      employerBreakdown
    };
  }

  function computeSlabsOld(normalIncome) {
    if (normalIncome <= 0) return { tax: 0, rebate: 0, slabRows: [] };
    let tax = 0;
    const slabRows = [];
    const s1 = Math.min(normalIncome, 250000);
    slabRows.push({ band: '₹0 – ₹2,50,000', rate: '0%', base: s1, tax: 0 });
    if (normalIncome > 250000) {
      const s2 = Math.min(normalIncome - 250000, 250000);
      const t2 = Math.round(s2 * 0.05);
      tax += t2;
      slabRows.push({ band: '₹2,50,001 – ₹5,00,000', rate: '5%', base: s2, tax: t2 });
    }
    if (normalIncome > 500000) {
      const s3 = Math.min(normalIncome - 500000, 500000);
      const t3 = Math.round(s3 * 0.20);
      tax += t3;
      slabRows.push({ band: '₹5,00,001 – ₹10,00,000', rate: '20%', base: s3, tax: t3 });
    }
    if (normalIncome > 1000000) {
      const s4 = normalIncome - 1000000;
      const t4 = Math.round(s4 * 0.30);
      tax += t4;
      slabRows.push({ band: 'Above ₹10,00,000', rate: '30%', base: s4, tax: t4 });
    }
    const rebate = normalIncome <= 500000 ? Math.min(tax, 12500) : 0;
    return { tax, rebate, slabRows };
  }

  function computeSlabsNew(normalIncome) {
    if (normalIncome <= 0) return { tax: 0, rebate: 0, slabRows: [] };
    const bands = [
      { limit: 400000, rate: 0, label: '₹0 – ₹4,00,000' },
      { limit: 400000, rate: 0.05, label: '₹4,00,001 – ₹8,00,000' },
      { limit: 400000, rate: 0.10, label: '₹8,00,001 – ₹12,00,000' },
      { limit: 400000, rate: 0.15, label: '₹12,00,001 – ₹16,00,000' },
      { limit: 400000, rate: 0.20, label: '₹16,00,001 – ₹20,00,000' },
      { limit: 400000, rate: 0.25, label: '₹20,00,001 – ₹24,00,000' },
      { limit: Infinity, rate: 0.30, label: 'Above ₹24,00,000' }
    ];
    let rem = normalIncome;
    let tax = 0;
    const slabRows = [];
    for (const b of bands) {
      if (rem <= 0) break;
      const chunk = Math.min(rem, b.limit);
      const t = Math.round(chunk * b.rate);
      tax += t;
      slabRows.push({ band: b.label, rate: (b.rate * 100) + '%', base: chunk, tax: t });
      rem -= chunk;
    }
    let rebate = 0;
    if (normalIncome <= 1200000) {
      rebate = Math.min(tax, 60000);
    } else if (normalIncome <= 1275000) {
      const excess = normalIncome - 1200000;
      if (tax > excess) rebate = tax - excess;
    }
    return { tax, rebate, slabRows };
  }

  function computeClientTax(client, regime) {
    const reg = regime === 'old' ? 'old' : 'new';
    const sal = computeSalaryDetail(client, reg);

    let hpNet = 0;
    (client.houseProperties || []).forEach(hp => {
      hpNet += reg === 'old' ? Math.round(hp.netOld || 0) : Math.round(hp.netNew || 0);
    });
    if (hpNet < -200000) hpNet = -200000;

    const biz = client.business && client.business.enabled ? Math.round(client.business.taxableProfit || 0) : 0;

    const cg = client.capitalGains || {};
    const bfStcl = Math.round(cg.bfStclSetOff || 0);
    const netStcg111A = Math.max(0, Math.round(cg.stcg111A || 0) - bfStcl);
    const ltcg112AGross = Math.round(cg.ltcg112A || 0);
    const ltcg112AEx = Math.min(ltcg112AGross, 125000);
    const netLtcg112A = Math.max(0, ltcg112AGross - ltcg112AEx);
    const cgTotal = netStcg111A + ltcg112AGross;

    const otherSources = (client.otherSources && client.otherSources.items || [])
      .reduce((s, x) => s + Math.round(Number(x.amount) || 0), 0);

    const normalGTI = Math.max(0, sal.netSalary + hpNet + biz + otherSources);
    const gti = normalGTI + netStcg111A + ltcg112AGross;

    const rawVia = (client.deductions && client.deductions.items || [])
      .filter(d => reg === 'old' ? d.oldAllowed : d.newAllowed)
      .reduce((s, d) => s + Math.min(Math.round(d.claimed || 0), Math.round(d.cap || 0)), 0);
    const viaTotal = Math.min(rawVia, normalGTI);

    const normalTaxable = Math.max(0, Math.round((normalGTI - viaTotal) / 10) * 10);
    const totalIncome = Math.round((normalTaxable + netStcg111A + ltcg112AGross) / 10) * 10;

    const slabRes = reg === 'old' ? computeSlabsOld(normalTaxable) : computeSlabsNew(normalTaxable);
    const cgTax111A = Math.round(netStcg111A * 0.20);
    const cgTax112A = Math.round(netLtcg112A * 0.125);
    const baseTax = slabRes.tax + cgTax111A + cgTax112A;
    const rebate87A = slabRes.rebate;
    const taxAfterRebate = Math.max(0, baseTax - rebate87A);

    let surchargeRate = 0;
    if (totalIncome > 5000000 && totalIncome <= 10000000) surchargeRate = 0.10;
    else if (totalIncome > 10000000 && totalIncome <= 20000000) surchargeRate = 0.15;
    const surcharge = Math.round(taxAfterRebate * surchargeRate);
    const cess = Math.round((taxAfterRebate + surcharge) * 0.04);

    const intr = client.interest || { a234: 0, b234: 0, c234: 0, f234: 0 };
    const interestTotal = Math.round((intr.a234 || 0) + (intr.b234 || 0) + (intr.c234 || 0) + (intr.f234 || 0));
    const totalLiability = taxAfterRebate + surcharge + cess + interestTotal;

    const cr = client.credits || { tdsSalary: 0, tdsOther: 0, tcs: 0, advanceTax: 0, selfAssessment: 0 };
    const totalCredits = Math.round((cr.tdsSalary || 0) + (cr.tdsOther || 0) + (cr.tcs || 0) + (cr.advanceTax || 0) + (cr.selfAssessment || 0));
    const netPayable = totalLiability - totalCredits;
    const isRefund = netPayable < 0;

    const trace = [
      { step: '1', label: 'Gross Salary', sec: 's.17(1)-(3)', val: sal.gross, note: 'Sum across ' + (client.employers || []).length + ' employer(s)' },
      { step: '2', label: 'Less: Exempt Allowances (HRA)', sec: reg === 'old' ? 's.10(13A), r.2A' : 's.115BAC(2)(ii)', val: -sal.hraExempt, note: reg === 'old' ? 'Least of 3 Rule 2A working' : 'Disallowed under New Regime' },
      { step: '3', label: 'Less: Section 16 Deductions', sec: reg === 'old' ? 's.16(ia), 16(iii)' : 's.16(ia) only', val: -sal.sec16Total, note: 'Std Ded ₹' + fmtNum(sal.stdDeduction) + (sal.profTax ? ' + Prof Tax ₹' + fmtNum(sal.profTax) : '') },
      { step: '4', label: 'Net Income from Salary', sec: 's.15–17', val: sal.netSalary, bold: true },
      ...(hpNet !== 0 ? [{ step: '5', label: 'Income from House Property', sec: 's.22–24', val: hpNet, note: reg === 'new' ? 'Self-occupied interest disallowed u/s 115BAC' : 'Let-out + Self-occupied' }] : []),
      ...(biz !== 0 ? [{ step: '6', label: 'Profits & Gains of Business', sec: 's.28–44AD', val: biz, note: 'Post s.43B(h) & depreciation adjustments' }] : []),
      ...(cgTotal !== 0 ? [{ step: '7', label: 'Capital Gains (111A / 112A)', sec: 's.111A / 112A', val: netStcg111A + ltcg112AGross, note: 'STCG ₹' + fmtNum(netStcg111A) + ' @20%, LTCG ₹' + fmtNum(netLtcg112A) + ' taxable @12.5% (₹1.25L exempt)' }] : []),
      { step: '8', label: 'Income from Other Sources', sec: 's.56', val: otherSources },
      { step: '9', label: 'Less: Chapter VI-A Deductions', sec: reg === 'old' ? 's.80C–80U' : 's.115BAC(2) / 80CCD(2)', val: -viaTotal, note: reg === 'old' ? 'Allowed under Old Regime' : (viaTotal > 0 ? '80CCD(2) / 80CCH admissible under New Regime' : 'Not admissible under New Regime') },
      { step: '10', label: 'Total Income (Rounded u/s 288A)', sec: 's.288A', val: totalIncome, bold: true },
      { step: '11', label: 'Tax at Slab Rates', sec: reg === 'old' ? 'FA 2026 Part I-A' : 's.115BAC(1A)', val: slabRes.tax },
      ...(cgTax111A + cgTax112A > 0 ? [{ step: '12', label: 'Special Rate CG Tax (111A + 112A)', sec: 's.111A / 112A', val: cgTax111A + cgTax112A }] : []),
      ...(rebate87A > 0 ? [{ step: '13', label: 'Less: Rebate u/s 87A', sec: 's.87A', val: -rebate87A }] : []),
      ...(surcharge > 0 ? [{ step: '14', label: 'Add: Surcharge', sec: 'FA 2026', val: surcharge }] : []),
      { step: '15', label: 'Add: Health & Education Cess (4%)', sec: 'FA 2026 s.2(11)', val: cess },
      ...(interestTotal > 0 ? [{ step: '16', label: 'Add: Interest u/s 234A/B/C', sec: 's.234A/B/C', val: interestTotal }] : []),
      { step: '17', label: 'Total Tax Liability', sec: 'Computed', val: totalLiability, bold: true },
      { step: '18', label: 'Less: TDS / TCS / Advance Tax', sec: 's.192–210', val: -totalCredits },
      { step: '19', label: isRefund ? 'Refund Due' : 'Net Tax Payable', sec: 's.140A / s.237', val: Math.abs(netPayable), bold: true, highlight: isRefund ? 'ok' : 'amb' }
    ];

    return {
      regime: reg,
      salary: sal,
      hpNet,
      bizNet: biz,
      cgTotal,
      netStcg111A,
      netLtcg112A,
      ltcg112AEx,
      otherSources,
      gti,
      viaTotal,
      normalTaxable,
      totalIncome,
      slabTax: slabRes.tax,
      slabRows: slabRes.slabRows,
      cgTax111A,
      cgTax112A,
      rebate87A,
      surcharge,
      cess,
      interest234A: intr.a234 || 0,
      interest234B: intr.b234 || 0,
      interest234C: intr.c234 || 0,
      fee234F: intr.f234 || 0,
      interestTotal,
      totalLiability,
      totalCredits,
      netPayable,
      isRefund,
      refundAmount: isRefund ? Math.abs(netPayable) : 0,
      payableAmount: !isRefund ? netPayable : 0,
      trace
    };
  }

  function computeClient(client) {
    const oldRes = computeClientTax(client, 'old');
    const newRes = computeClientTax(client, 'new');
    const active = client.selectedRegime === 'old' ? oldRes : newRes;
    const recommendedRegime = oldRes.totalLiability <= newRes.totalLiability ? 'old' : 'new';
    const savings = Math.abs(oldRes.totalLiability - newRes.totalLiability);
    return {
      old: oldRes,
      new: newRes,
      active,
      recommendedRegime,
      savings
    };
  }

  function computeReadiness(client) {
    const checks = [];
    const aisMismatches = (client.aisLines || []).filter(l => l.status !== 'matched').length;
    checks.push({
      id: 'chk-ais',
      status: aisMismatches === 0 ? 'ok' : 'review',
      text: aisMismatches === 0
        ? 'AIS and 26AS reconciled (0 variances)'
        : aisMismatches + ' AIS/26AS mismatch(es) open',
      action: () => openDrawer('ais')
    });

    const emp = (client.employers || [])[0];
    if (emp && emp.hraFacts && emp.hraFacts.monthsCovered < emp.hraFacts.totalMonths && client.selectedRegime === 'old') {
      const missingMonths = emp.hraFacts.totalMonths - emp.hraFacts.monthsCovered;
      checks.push({
        id: 'chk-hra',
        status: 'review',
        text: 'HRA receipts for ' + missingMonths + ' months awaited',
        action: () => focusField('salary.hraRent')
      });
    } else if (client.capitalGains && (client.capitalGains.rows || []).some(r => r.status === 'review')) {
      checks.push({
        id: 'chk-cg',
        status: 'review',
        text: 'Capital Gains SFT-17 variance open',
        action: () => scrollToSection('capital-gains')
      });
    } else if (client.business && client.business.enabled && (client.business.clauses3CD || []).some(c => c.status === 'review')) {
      checks.push({
        id: 'chk-3cd',
        status: 'review',
        text: '3CD Clause 22 MSME s.43B(h) review',
        action: () => openDrawer('books')
      });
    }

    checks.push({
      id: 'chk-bank',
      status: client.bankVerification && client.bankVerification.validated ? 'ok' : 'wait',
      text: client.bankVerification && client.bankVerification.validated
        ? 'Refund bank validated (' + client.bankVerification.account + ')'
        : 'Refund bank pre-validation pending',
      action: () => focusField('bank.account')
    });

    const errCount = (client.schemaValidation && client.schemaValidation.errors || []).filter(e => e.severity === 'error').length;
    checks.push({
      id: 'chk-schema',
      status: (errCount > 0 || client.framework === 'ACT_2025') ? 'error' : 'ok',
      text: client.framework === 'ACT_2025'
        ? 'Track B (Act 2025): Official schema unreleased'
        : (errCount > 0 ? errCount + ' schema error(s) in ' + client.itrForm : client.itrForm + ' schema clean (pinned v1.2)'),
      action: () => openDrawer('portal')
    });

    return checks;
  }

  /* ==================== APPLICABILITY & CLIENT HELPERS ==================== */
  function getActiveClient() {
    return Data.CLIENTS.find(c => c.id === state.clientId) || Data.CLIENTS[0];
  }

  function isHeadApplicable(c, headId) {
    const app = c.applicability || {};
    const enabled = c.enabledHeads || [];
    if (headId === 'assessee' || headId === 'taxes-credits') return true;
    if (headId === 'salary') return Boolean(app.salary || c.hasSalary || (c.employers || []).length > 0 || enabled.includes('salary'));
    if (headId === 'house-property') return Boolean(app.houseProperty || c.hasHP || (c.houseProperties || []).length > 0 || enabled.includes('house-property'));
    if (headId === 'capital-gains') return Boolean(app.capitalGains || c.hasCG || (c.capitalGains && (c.capitalGains.rows || []).length > 0) || enabled.includes('capital-gains'));
    if (headId === 'business') return Boolean(app.business || c.hasBusiness || (c.business && c.business.enabled) || enabled.includes('business'));
    if (headId === 'other-sources') return Boolean(app.otherSources !== false || c.hasOtherSources || enabled.includes('other-sources'));
    if (headId === 'exempt-clubbing') return Boolean(app.exemptClubbing || (c.exemptClubbing && ((c.exemptClubbing.exemptItems || []).length > 0 || (c.exemptClubbing.clubbingItems || []).length > 0)) || enabled.includes('exempt-clubbing'));
    if (headId === 'deductions') return Boolean(app.deductions !== false || c.hasDeductions !== false || enabled.includes('deductions'));
    if (headId === 'losses') return Boolean(app.losses || c.hasLosses || (c.losses && ((c.losses.broughtForward || []).length > 0 || (c.losses.currentYearSetOff || []).length > 0)) || enabled.includes('losses'));
    return enabled.includes(headId);
  }

  function enableHead(headId) {
    const c = getActiveClient();
    c.applicability = c.applicability || {};
    c.enabledHeads = c.enabledHeads || [];
    if (!c.enabledHeads.includes(headId)) c.enabledHeads.push(headId);
    if (headId === 'salary') {
      c.hasSalary = true;
      c.applicability.salary = true;
    } else if (headId === 'house-property') {
      c.hasHP = true;
      c.applicability.houseProperty = true;
    } else if (headId === 'capital-gains') {
      c.hasCG = true;
      c.applicability.capitalGains = true;
    } else if (headId === 'business') {
      c.hasBusiness = true;
      c.applicability.business = true;
      c.business = c.business || { enabled: true, turnover: 0, netProfitBooks: 0, taxableProfit: 0, presumptive: true, section44AB: false, tbRows: [], clauses3CD: [] };
      c.business.enabled = true;
    } else if (headId === 'other-sources') {
      c.hasOtherSources = true;
      c.applicability.otherSources = true;
    } else if (headId === 'exempt-clubbing') {
      c.hasExemptClubbing = true;
      c.applicability.exemptClubbing = true;
    } else if (headId === 'deductions') {
      c.hasDeductions = true;
      c.applicability.deductions = true;
    } else if (headId === 'losses') {
      c.hasLosses = true;
      c.applicability.losses = true;
    }
    if (c.sectionStatus && c.sectionStatus[headId] === 'na') c.sectionStatus[headId] = 'pending';
    addAuditEvent(c.id, c.preparer, 'Preparer', 'Schedule Enabled', 'Enabled ' + headId + ' on single return sheet.');
    renderAll();
    scrollToSection(headId);
  }

  function addAuditEvent(clientId, actor, role, action, detail) {
    const c = Data.CLIENTS.find(x => x.id === clientId);
    if (!c) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    c.auditTrail = c.auditTrail || [];
    c.auditTrail.unshift({
      time: hh + ':' + mm,
      actor: actor || 'Priya Raman',
      action,
      detail
    });
  }

  function toast(message, tone = 'ok') {
    const wrap = document.getElementById('toast-wrap');
    if (!wrap) return;
    while (wrap.children.length >= 2) {
      wrap.removeChild(wrap.firstElementChild);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + tone;
    el.innerHTML = '<span>' + esc(message) + '</span>';
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s';
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  /* ==================== DRAWERS, FOCUS & NAVIGATION ==================== */
  function openDrawer(id, opts = {}) {
    if (!id) return;
    state.activeDrawer = id;
    state.drawerMode = opts.mode || (id === 'ais' ? 'split' : 'wide');
    state.clientMenuOpen = false;
    state.cmdOpen = false;
    renderAll();
  }

  function closeDrawer() {
    if (!state.activeDrawer) return;
    state.activeDrawer = null;
    state.drawerMode = null;
    renderAll();
  }

  function selectClient(clientId, section) {
    if (!Data.CLIENTS.some(c => c.id === clientId)) return;
    state.clientId = clientId;
    state.clientMenuOpen = false;
    const c = getActiveClient();
    state.activeSection = section || (isHeadApplicable(c, 'salary') ? 'salary' : (isHeadApplicable(c, 'business') ? 'business' : 'assessee'));
    if (state.drawerMode === 'wide') {
      state.activeDrawer = null;
      state.drawerMode = null;
    }
    renderAll();
    const scroller = document.getElementById('sheet-scroll');
    if (scroller) scroller.scrollTop = 0;
  }

  function scrollToSection(secId) {
    const c = getActiveClient();
    if (!isHeadApplicable(c, secId)) enableHead(secId);
    state.activeSection = secId;
    renderAnchorRail();
    const target = document.getElementById('sec-' + secId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function focusField(fieldKey) {
    if (!fieldKey) return;
    if (state.drawerMode === 'wide') {
      state.activeDrawer = null;
      state.drawerMode = null;
      renderAll();
    }
    const c = getActiveClient();
    if (fieldKey.startsWith('hp.') && !isHeadApplicable(c, 'house-property')) enableHead('house-property');
    else if (fieldKey.startsWith('cg.') && !isHeadApplicable(c, 'capital-gains')) enableHead('capital-gains');
    else if (fieldKey.startsWith('biz.') && !isHeadApplicable(c, 'business')) enableHead('business');
    else if (fieldKey.startsWith('via.') && !isHeadApplicable(c, 'deductions')) enableHead('deductions');

    setTimeout(() => {
      const el = document.querySelector('[data-field="' + CSS.escape(fieldKey) + '"]');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
        if (typeof el.select === 'function') el.select();
        el.classList.remove('flash-updated');
        void el.offsetWidth;
        el.classList.add('flash-updated');
      } else {
        const secEl = document.getElementById('sec-' + fieldKey);
        if (secEl) {
          scrollToSection(fieldKey);
          return;
        }
        const secHint = fieldKey.split('.')[0];
        const map = { salary: 'salary', via: 'deductions', hp: 'house-property', cg: 'capital-gains', biz: 'business', bank: 'assessee', assessee: 'assessee', os: 'other-sources', credits: 'taxes-credits' };
        if (map[secHint]) scrollToSection(map[secHint]);
      }
    }, 30);
  }

  function setRegime(reg) {
    const c = getActiveClient();
    const next = (reg === 'old' || reg === 'new') ? reg : (c.selectedRegime === 'old' ? 'new' : 'old');
    if (c.selectedRegime === next) return;
    c.selectedRegime = next;
    invalidateApproval(c, 'Tax regime switched to ' + next.toUpperCase());
    addAuditEvent(c.id, c.preparer, 'Preparer', 'Regime Switched', 'Selected ' + (next === 'old' ? 'Old Regime' : 'New Regime (s.115BAC)') + ' for computation.');
    renderAll();
    toast('Switched to ' + (next === 'old' ? 'Old Regime' : 'New Regime (115BAC)') + ' — Live calculation updated.');
  }

  function setFramework(fw) {
    if (fw === 'ACT_2025') {
      selectClient('rohan-iyer-ty26', 'salary');
      toast('Switched to TY 2026-27 (Income-tax Act, 2025 — Track B Isolated)', 'warn');
    } else {
      selectClient('a-kumar', 'salary');
      toast('Switched to AY 2026-27 (Income-tax Act, 1961 — Track A)');
    }
  }

  function setFilterExceptions(val) {
    state.filterExceptions = typeof val === 'boolean' ? val : !state.filterExceptions;
    renderAll();
    toast(state.filterExceptions ? 'Filtering sheet to Needs Review items' : 'Showing all sheet rows');
  }

  function updateClient(mutatorFn, auditAction, auditDetail) {
    const c = getActiveClient();
    mutatorFn(c);
    invalidateApproval(c, auditAction || 'Return data updated');
    if (auditAction) addAuditEvent(c.id, c.preparer, 'Preparer', auditAction, auditDetail || '');
    renderAll();
  }

  function bulkTickMatches() {
    const c = getActiveClient();
    let count = 0;
    (c.employers || []).forEach(emp => {
      (emp.components || []).forEach(comp => {
        if (comp.status === 'wait' || (comp.status !== 'review' && comp.status !== 'ok')) {
          comp.status = 'ok';
          count++;
        }
      });
    });
    (c.aisLines || []).forEach(line => {
      if (line.aisVal === line.docVal && line.status !== 'matched') {
        line.status = 'matched';
        line.action = 'Accepted';
        count++;
      }
    });
    invalidateApproval(c, 'Bulk-confirmed AIS/Form 16 exact matches');
    addAuditEvent(c.id, c.preparer, 'Preparer', 'Accept All Matches', 'Confirmed ' + count + ' exact-match line(s); items flagged for review preserved.');
    renderAll();
    toast('Confirmed ' + count + ' exact AIS/Form 16 match(es); review exceptions preserved.');
  }

  /* ==================== NATURAL QUICK-ENTRY COMMAND PARSER ==================== */
  function parseAmountToken(raw) {
    if (!raw) return NaN;
    const s = String(raw).toLowerCase().replace(/[,₹\s]/g, '');
    const m = s.match(/^(\d+(?:\.\d+)?)(k|l|lac|lakh|cr)?$/);
    if (!m) return NaN;
    let val = parseFloat(m[1]);
    if (m[2] === 'k') val *= 1000;
    else if (m[2] === 'l' || m[2] === 'lac' || m[2] === 'lakh') val *= 100000;
    else if (m[2] === 'cr') val *= 10000000;
    return Math.round(val);
  }

  function flashCommandBar(tone = 'ok') {
    const box = document.querySelector('.qcmd-box');
    if (!box) return;
    box.classList.remove('flash-ok', 'flash-warn');
    void box.offsetWidth;
    box.classList.add(tone === 'warn' ? 'flash-warn' : 'flash-ok');
    setTimeout(() => box.classList.remove('flash-ok', 'flash-warn'), 1100);
  }

  function setDeductionAmount(c, codeMatch, labelDefault, capDefault, newAllowedDefault, amt) {
    c.deductions = c.deductions || { items: [] };
    c.deductions.items = c.deductions.items || [];
    let item = c.deductions.items.find(d => d.code.toLowerCase().replace(/[^a-z0-9]/g, '') === codeMatch.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (!item) {
      item = {
        code: codeMatch,
        label: labelDefault,
        claimed: amt,
        cap: capDefault,
        oldAllowed: true,
        newAllowed: newAllowedDefault,
        source: 'Quick Entry',
        status: 'ok'
      };
      c.deductions.items.push(item);
    } else {
      item.claimed = amt;
      item.status = 'ok';
    }
    if (!isHeadApplicable(c, 'deductions')) enableHead('deductions');
    return item;
  }

  function executeQuickCommand(rawStr) {
    const raw = String(rawStr || '').trim();
    if (!raw) return false;
    const q = raw.toLowerCase();
    const c = getActiveClient();

    // 1. Regime switches
    if (q === 'old' || q === 'old regime') {
      setRegime('old');
      flashCommandBar('ok');
      return true;
    }
    if (q === 'new' || q === 'new regime' || q === '115bac') {
      setRegime('new');
      flashCommandBar('ok');
      return true;
    }

    // 2. Accept AIS / Confirm HRA
    if (q === 'accept ais' || q === 'tick matches' || q === 'accept matches') {
      bulkTickMatches();
      flashCommandBar('ok');
      return true;
    }
    if (q === 'confirm hra' || q === '12/12') {
      const emp = (c.employers || [])[c.activeEmployerIndex || 0];
      if (emp) {
        emp.hraFacts.monthsCovered = 12;
        const hraComp = emp.components.find(x => x.id === 'hra');
        if (hraComp) { hraComp.status = 'ok'; hraComp.flagReason = ''; }
        c.sectionStatus.salary = 'done';
        invalidateApproval(c, 'Confirmed 12/12 HRA receipts');
        addAuditEvent(c.id, c.preparer, 'Preparer', 'HRA Verified', 'Confirmed 12/12 monthly rent receipts via quick command.');
        renderAll();
        toast('HRA Rule 2A confirmed (12/12 months).');
        flashCommandBar('ok');
        return true;
      }
    }

    // 3. Natural Numeric Quick Entries
    const rentMatch = q.match(/^rent\s+([0-9.,]+(?:k|l|lac|lakh)?)\s*(\/\s*mo|pm|mo|month)?$/);
    if (rentMatch) {
      const base = parseAmountToken(rentMatch[1]);
      if (!isNaN(base)) {
        const isMonthly = Boolean(rentMatch[2]);
        const annual = isMonthly ? base * 12 : base;
        const emp = (c.employers || [])[c.activeEmployerIndex || 0];
        if (emp) {
          emp.hraFacts.rentPaidAnnual = annual;
          emp.hraFacts.monthlyRent = Math.round(annual / 12);
          invalidateApproval(c, 'Quick entry HRA rent');
          addAuditEvent(c.id, c.preparer, 'Preparer', 'Quick Entry (Rent)', 'Annual rent set to ' + fmtINR(annual));
          state.flashField = 'salary.hraRent';
          renderAll();
          focusField('salary.hraRent');
          toast('Updated annual rent to ' + fmtINR(annual) + (isMonthly ? ' (' + fmtINR(base) + '/mo)' : ''));
          flashCommandBar('ok');
          return true;
        }
      }
    }

    const dedMatch = q.match(/^(80d|80c|80ccd2|80ccd\(2\)|80ccd1b|80ccd\(1b\)|nps|80tta)\s+([0-9.,]+(?:k|l|lac|lakh)?)$/);
    if (dedMatch) {
      const amt = parseAmountToken(dedMatch[2]);
      if (!isNaN(amt)) {
        const key = dedMatch[1];
        let code = '80D';
        if (key === '80c') code = '80C';
        else if (key === '80ccd2' || key === '80ccd(2)') code = '80CCD(2)';
        else if (key === '80ccd1b' || key === '80ccd(1b)' || key === 'nps') code = '80CCD(1B)';
        else if (key === '80tta') code = '80TTA';

        const metaMap = {
          '80C': ['PPF + ELSS Mutual Funds', 150000, false],
          '80D': ['Health Insurance Premium', 25000, false],
          '80CCD(1B)': ['NPS Tier-I Additional Contribution', 50000, false],
          '80CCD(2)': ['Employer NPS Contribution', 117600, true],
          '80TTA': ['Savings Account Interest Deduction', 10000, false]
        };
        const meta = metaMap[code];
        setDeductionAmount(c, code, meta[0], meta[1], meta[2], amt);
        invalidateApproval(c, 'Quick entry ' + code);
        addAuditEvent(c.id, c.preparer, 'Preparer', 'Quick Entry (' + code + ')', code + ' set to ' + fmtINR(amt));
        const fk = 'via.' + code;
        state.flashField = fk;
        renderAll();
        focusField(fk);
        toast('Applied ' + code + ' = ' + fmtINR(amt) + ' — Right rail recomputed.');
        flashCommandBar('ok');
        return true;
      }
    }

    const salMatch = q.match(/^(basic|da|hra|special|perq)\s+([0-9.,]+(?:k|l|lac|lakh)?)$/);
    if (salMatch) {
      const amt = parseAmountToken(salMatch[2]);
      const emp = (c.employers || [])[c.activeEmployerIndex || 0];
      if (!isNaN(amt) && emp) {
        const comp = (emp.components || []).find(x => x.id === salMatch[1]);
        if (comp) {
          comp.amount = amt;
          comp.muted = amt === 0;
          invalidateApproval(c, 'Quick entry ' + comp.label);
          addAuditEvent(c.id, c.preparer, 'Preparer', 'Quick Entry (Salary)', comp.label + ' updated to ' + fmtINR(amt));
          const fk = 'salary.' + comp.id;
          state.flashField = fk;
          renderAll();
          focusField(fk);
          toast('Updated ' + comp.label + ' to ' + fmtINR(amt));
          flashCommandBar('ok');
          return true;
        }
      }
    }

    // 4. Client Switcher shortcuts
    const clMatch = Data.CLIENTS.find(cl => cl.name.toLowerCase().includes(q) || cl.fullName.toLowerCase().includes(q));
    if (clMatch) {
      selectClient(clMatch.id);
      toast('Loaded ' + clMatch.name + ' (' + clMatch.itrForm + ')');
      flashCommandBar('ok');
      return true;
    }

    // 5. Drawer shortcuts
    const drawerAliases = {
      queue: 'queue', practice: 'queue',
      ais: 'ais', docs: 'ais', reconcile: 'ais', 'form 16': 'ais',
      books: 'books', tally: 'books', '3cd': 'books',
      notices: 'notices', '143': 'notices', '143(1)': 'notices',
      portal: 'portal', json: 'portal', schema: 'portal',
      review: 'review', sign: 'review', signoff: 'review', export: 'review',
      ops: 'ops', billing: 'ops',
      explain: 'explain', waterfall: 'explain'
    };
    if (drawerAliases[q]) {
      openDrawer(drawerAliases[q]);
      flashCommandBar('ok');
      return true;
    }

    // 6. Section jump
    const secAliases = {
      assessee: 'assessee', bank: 'assessee',
      salary: 'salary', hp: 'house-property', 'house property': 'house-property',
      cg: 'capital-gains', 'capital gains': 'capital-gains',
      business: 'business', 'other sources': 'other-sources', os: 'other-sources',
      deductions: 'deductions', 'via': 'deductions', losses: 'losses', taxes: 'taxes-credits', challans: 'taxes-credits'
    };
    if (secAliases[q]) {
      scrollToSection(secAliases[q]);
      flashCommandBar('ok');
      return true;
    }

    flashCommandBar('warn');
    toast('Try: "80d 25000", "nps 50000", "rent 45000/mo", "old", "meera", "ais", "queue"', 'warn');
    return false;
  }

  function getCommandSuggestions(query) {
    const q = (query || '').trim().toLowerCase();
    const list = [
      { label: '80d 25000', desc: 'Set Section 80D health insurance to ₹25,000', run: () => executeQuickCommand('80d 25000') },
      { label: 'nps 50000', desc: 'Add/set 80CCD(1B) NPS contribution to ₹50,000', run: () => executeQuickCommand('nps 50000') },
      { label: 'rent 45000/mo', desc: 'Set HRA annual rent to ₹5,40,000 (₹45k/mo)', run: () => executeQuickCommand('rent 45000/mo') },
      { label: 'accept ais', desc: 'Confirm all exact AIS / Form 16 matches', run: () => executeQuickCommand('accept ais') },
      { label: 'old / new', desc: 'Toggle Old vs New (s.115BAC) Regime', run: () => setRegime() },
      { label: 'Open AIS / Evidence Split Dock', desc: 'Side-by-side AIS & Form 16 verification', run: () => openDrawer('ais') },
      { label: 'Open Season Queue (214)', desc: 'Switch client or filter lanes', run: () => openDrawer('queue') },
      { label: 'Open Explain Waterfall', desc: 'Step-by-step tax & 234A/B/C breakdown', run: () => openDrawer('explain') }
    ];
    Data.CLIENTS.forEach(cl => {
      list.push({
        label: 'Switch → ' + cl.name,
        desc: maskPan(cl.pan) + ' · ' + cl.itrForm + ' · ' + cl.assessmentYear,
        run: () => selectClient(cl.id)
      });
    });
    if (!q) return list.slice(0, 7);
    const filtered = list.filter(it => (it.label + ' ' + it.desc).toLowerCase().includes(q));
    return filtered.length ? filtered.slice(0, 7) : [
      { label: 'Run "' + query + '"', desc: 'Press Enter to apply command or quick-entry', run: () => executeQuickCommand(query) }
    ];
  }

  /* ==================== MODALS (ADD HEAD, FORM 16 OCR, SHORTCUTS) ==================== */
  function openModal(title, bodyHtml) {
    const bd = document.getElementById('modal-backdrop');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    bd.classList.remove('hide');
  }

  function closeModal() {
    const bd = document.getElementById('modal-backdrop');
    if (bd) bd.classList.add('hide');
  }

  function openExplainModal() {
    openDrawer('explain');
  }

  function openForm16Modal() {
    const c = getActiveClient();
    const emp = (c.employers || [])[c.activeEmployerIndex || 0];
    if (!emp) {
      toast('No employer record found for this client.', 'warn');
      return;
    }
    const rows = (emp.components || []).map(comp => `
      <tr>
        <td><b>${esc(comp.label)}</b><div class="muted" style="font-size:11px">Part B · Sec ${esc(comp.section)}</div></td>
        <td class="r num">${fmtINR(comp.amount)}</td>
        <td><span class="pill ok">99.2% OCR</span></td>
        <td>${statusIcon(comp.status)}</td>
      </tr>
    `).join('');

    openModal('Form 16 OCR Proposal Inspector (R12)', `
      <div class="callout amb" style="margin-bottom:12px">
        <b>R12 Guardrail:</b> Document extraction is a proposal with source-page evidence &amp; confidence — never truth until confirmed by a preparer.
      </div>
      <div class="card" style="margin-bottom:12px">
        <div class="ch">${esc(emp.name)} · TAN <span class="mono">${esc(emp.tan)}</span><small>Employer TDS Regime: ${emp.employerTdsRegime.toUpperCase()}</small></div>
        <table class="data-table">
          <thead><tr><th>Extracted Field</th><th class="r">Proposed Amount</th><th>Confidence</th><th>Status</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button class="btn" type="button" id="f16-close-btn">Keep current status</button>
        <button class="btn pri" type="button" id="f16-confirm-btn">Confirm all Form 16 proposals</button>
      </div>
    `);

    document.getElementById('f16-close-btn').onclick = closeModal;
    document.getElementById('f16-confirm-btn').onclick = () => {
      emp.components.forEach(x => {
        if (x.id !== 'hra') x.status = 'ok';
      });
      invalidateApproval(c, 'Confirmed Form 16 Part B proposals');
      addAuditEvent(c.id, c.preparer, 'Preparer', 'Form 16 Confirmed', 'Confirmed extracted Part B salary proposals for ' + emp.name + ' (HRA kept for rent receipt verification).');
      closeModal();
      renderAll();
      toast('Confirmed Form 16 Part B proposals (HRA flagged item preserved).');
    };
  }

  function openAddHeadModal() {
    const c = getActiveClient();
    const heads = [
      { id: 'salary', label: 'Salary & HRA', color: 'var(--h-sal)', desc: 's.15–17, Form 16, HRA Rule 2A' },
      { id: 'business', label: 'Business & Profession', color: 'var(--h-biz)', desc: 's.28–44AD, Tally TB & 3CD Audit' },
      { id: 'house-property', label: 'House Property', color: 'var(--h-hp)', desc: 's.22–24 Let-out & Self-occupied' },
      { id: 'capital-gains', label: 'Capital Gains', color: 'var(--h-cg)', desc: 's.111A / 112A, Grandfathering, CAS' },
      { id: 'other-sources', label: 'Other Sources', color: 'var(--h-oth)', desc: 'Interest, Dividends, Family Pension' },
      { id: 'exempt-clubbing', label: 'Exempt & Clubbing', color: 'var(--h-oth)', desc: 'Schedule EI & Sec 64 SPI' },
      { id: 'losses', label: 'Losses & Set-Off', color: 'var(--h-cg)', desc: 'CYLA, BFLA & Sec 74 Carry Forward' }
    ];
    openModal('Add / Jump to Income Head on Sheet', `
      <p class="muted" style="margin-top:0">Irrelevant heads stay hidden by default. Enable a head below to add it directly to <b>${esc(c.name)}</b>'s Return Sheet:</p>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${heads.map(h => {
          const active = isHeadApplicable(c, h.id);
          return `
            <div class="card" style="padding:10px 12px;display:flex;align-items:center;gap:10px">
              <span style="width:9px;height:9px;border-radius:3px;background:${h.color};flex:none"></span>
              <div>
                <b>${esc(h.label)}</b>
                <div class="muted" style="font-size:11.5px">${esc(h.desc)}</div>
              </div>
              <button class="btn sm ${active ? '' : 'pri'}" style="margin-left:auto" data-add-head-pick="${h.id}">${active ? 'Jump to section' : '+ Enable on sheet'}</button>
            </div>
          `;
        }).join('')}
      </div>
    `);
    document.querySelectorAll('[data-add-head-pick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hid = btn.getAttribute('data-add-head-pick');
        closeModal();
        scrollToSection(hid);
      });
    });
  }

  /* ==================== RENDER: 56px TOP COMMAND BAR ==================== */
  function renderTopBar() {
    const el = document.getElementById('top-bar');
    const c = getActiveClient();
    const aisWarns = (c.aisLines || []).filter(l => l.status !== 'matched').length;
    const schemaErrs = (c.schemaValidation && c.schemaValidation.errors || []).length;

    const clientOpts = Data.CLIENTS.map(cl => {
      const comp = computeClient(cl).active;
      return `
        <button type="button" class="cp-opt ${cl.id === c.id ? 'on' : ''}" data-pick-client="${esc(cl.id)}">
          <span class="cp-av">${esc(cl.initials)}</span>
          <div>
            <b>${esc(cl.name)}</b>
            <small class="mono">${esc(maskPan(cl.pan))} · ${esc(cl.itrForm)} · ${esc(cl.assessmentYear)}</small>
          </div>
          <div class="cp-opt-right">
            <span class="cp-track ${cl.framework === 'ACT_2025' ? 'ty25' : ''}">${cl.framework === 'ACT_2025' ? 'Track B' : 'Track A'}</span>
            <small class="num muted" style="display:block;margin-top:2px">${comp.isRefund ? fmtINR(comp.refundAmount) + ' Ref' : fmtINR(comp.payableAmount) + ' Pay'}</small>
          </div>
        </button>
      `;
    }).join('');

    el.innerHTML = `
      <div class="brand-mark">
        <span class="brand-emblem">
          <svg width="14" height="14" viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <span class="brand-title">TaxSuite</span>
        <span class="brand-tag">CA</span>
      </div>

      <span class="tb-sep" aria-hidden="true"></span>

      <div class="client-switch-wrap">
        <button type="button" id="client-pill-btn" class="client-pill" aria-expanded="${state.clientMenuOpen}">
          <span class="cp-av">${esc(c.initials)}</span>
          <span class="cp-main">
            <b>${esc(c.name)}</b>
            <small class="mono">${esc(maskPan(c.pan))} · ${esc(c.itrForm)}</small>
          </span>
          <span class="cp-track ${c.framework === 'ACT_2025' ? 'ty25' : ''}">${c.framework === 'ACT_2025' ? 'TY26 · Act 2025' : 'AY26 · Act 1961'}</span>
          ${ICONS.chevronDown}
        </button>
        <div id="client-popover" class="client-popover ${state.clientMenuOpen ? '' : 'hide'}">
          <div class="cp-pop-head"><span>Active Returns (R15 Masked PANs)</span><span>Click to switch</span></div>
          ${clientOpts}
          <div class="cp-pop-foot">
            <button type="button" class="btn sm" id="pop-open-queue">Open 214-Client Queue</button>
            <button type="button" class="btn sm ghost" id="pop-switch-fw">${c.framework === 'ACT_2025' ? 'Switch to Track A' : 'Track B (Act 2025)'}</button>
          </div>
        </div>
      </div>

      <div class="qcmd-wrap">
        <div class="qcmd-box">
          ${ICONS.search}
          <input id="quick-cmd-input" class="qcmd-input" type="text" value="${esc(state.cmdQuery)}" placeholder="Quick entry: 80d 25000, rent 45000/mo, nps 50000, old…" autocomplete="off" aria-label="Natural quick entry and command bar">
          <kbd class="kbd">/</kbd>
        </div>
        <div id="qcmd-suggest" class="qcmd-suggest ${state.cmdOpen ? '' : 'hide'}"></div>
      </div>

      <div class="tb-drawers">
        <button type="button" class="dpill ${state.activeDrawer === 'queue' ? 'on' : ''}" data-open-drawer="queue">
          <span>Queue</span><span class="dcnt">214</span>
        </button>
        <button type="button" class="dpill ${state.activeDrawer === 'ais' ? 'on' : ''}" data-open-drawer="ais">
          <span>AIS / Docs</span>
          ${aisWarns > 0 ? `<span class="dcnt amb">${aisWarns}</span>` : ''}
        </button>
        <button type="button" class="dpill ${state.activeDrawer === 'notices' ? 'on' : ''}" data-open-drawer="notices">
          <span>Notices</span><span class="dcnt amb">${Data.PRACTICE_DATA.notices.length + 4}</span>
        </button>
        <button type="button" class="dpill ${state.activeDrawer === 'portal' ? 'on' : ''}" data-open-drawer="portal">
          <span>Portal JSON</span>
          ${schemaErrs > 0 ? `<span class="dcnt ${c.framework === 'ACT_2025' ? 'bad' : 'amb'}">${schemaErrs}</span>` : ''}
        </button>
        <button type="button" class="dpill ${state.activeDrawer === 'review' ? 'on' : ''}" data-open-drawer="review">
          <span>Review &amp; Sign</span>
        </button>
        <button type="button" class="dpill ${state.activeDrawer === 'ops' ? 'on' : ''}" data-open-drawer="ops">
          <span>Ops</span>
        </button>
      </div>
    `;

    // Client switcher bindings
    document.getElementById('client-pill-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      state.clientMenuOpen = !state.clientMenuOpen;
      state.cmdOpen = false;
      renderTopBar();
    });

    el.querySelectorAll('[data-pick-client]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectClient(btn.getAttribute('data-pick-client'));
      });
    });

    const popQ = document.getElementById('pop-open-queue');
    if (popQ) popQ.addEventListener('click', () => openDrawer('queue'));
    const popFw = document.getElementById('pop-switch-fw');
    if (popFw) popFw.addEventListener('click', () => setFramework(c.framework === 'ACT_2025' ? 'ACT_1961' : 'ACT_2025'));

    // Drawer pill bindings
    el.querySelectorAll('[data-open-drawer]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-open-drawer');
        if (state.activeDrawer === id) closeDrawer();
        else openDrawer(id);
      });
    });

    // Quick-Entry Command Bar bindings
    const qIn = document.getElementById('quick-cmd-input');
    const qSug = document.getElementById('qcmd-suggest');

    function renderSuggestions() {
      const sugs = getCommandSuggestions(state.cmdQuery);
      if (state.cmdIndex >= sugs.length) state.cmdIndex = 0;
      qSug.innerHTML = `
        <div class="qcmd-hint">Type &amp; press <kbd class="kbd">Enter</kbd>: <code>80d 25000</code> · <code>nps 50000</code> · <code>rent 45000/mo</code> · <code>accept ais</code> · <code>old</code> · <code>meera</code></div>
        ${sugs.map((s, idx) => `
          <button type="button" class="qcmd-item ${idx === state.cmdIndex ? 'active' : ''}" data-qsug="${idx}">
            <span><b>${esc(s.label)}</b></span>
            <small class="muted">${esc(s.desc)}</small>
          </button>
        `).join('')}
      `;
      qSug.querySelectorAll('[data-qsug]').forEach(b => {
        b.addEventListener('mousedown', (ev) => {
          ev.preventDefault();
          const idx = Number(b.getAttribute('data-qsug'));
          state.cmdOpen = false;
          state.cmdQuery = '';
          sugs[idx].run();
        });
      });
    }

    qIn.addEventListener('focus', () => {
      state.cmdOpen = true;
      state.clientMenuOpen = false;
      qSug.classList.remove('hide');
      renderSuggestions();
    });

    qIn.addEventListener('input', () => {
      state.cmdQuery = qIn.value;
      state.cmdIndex = 0;
      state.cmdOpen = true;
      qSug.classList.remove('hide');
      renderSuggestions();
    });

    qIn.addEventListener('keydown', (e) => {
      const sugs = getCommandSuggestions(state.cmdQuery);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.cmdIndex = sugs.length ? (state.cmdIndex + 1) % sugs.length : 0;
        renderSuggestions();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.cmdIndex = sugs.length ? (state.cmdIndex - 1 + sugs.length) % sugs.length : 0;
        renderSuggestions();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const raw = qIn.value.trim();
        state.cmdOpen = false;
        qSug.classList.add('hide');
        if (raw) {
          state.cmdQuery = '';
          qIn.value = '';
          executeQuickCommand(raw);
        } else if (sugs[state.cmdIndex]) {
          sugs[state.cmdIndex].run();
        }
      } else if (e.key === 'Escape') {
        state.cmdOpen = false;
        qSug.classList.add('hide');
        qIn.blur();
      }
    });

    qIn.addEventListener('blur', () => {
      setTimeout(() => {
        state.cmdOpen = false;
        if (qSug) qSug.classList.add('hide');
      }, 140);
    });
  }

  /* ==================== RENDER: 164px CONTEXTUAL ANCHOR STRIP ==================== */
  function getApplicableSections(c) {
    const all = [
      { id: 'assessee', label: 'Assessee & Bank', color: 'var(--brand)' },
      { id: 'salary', label: 'Salary & HRA', color: 'var(--h-sal)' },
      { id: 'business', label: 'Business & 3CD', color: 'var(--h-biz)' },
      { id: 'house-property', label: 'House Property', color: 'var(--h-hp)' },
      { id: 'capital-gains', label: 'Capital Gains', color: 'var(--h-cg)' },
      { id: 'other-sources', label: 'Other Sources', color: 'var(--h-oth)' },
      { id: 'exempt-clubbing', label: 'Exempt & Clubbing', color: 'var(--h-oth)' },
      { id: 'deductions', label: 'Chapter VI-A', color: 'var(--ind)' },
      { id: 'losses', label: 'Losses & Set-Off', color: 'var(--h-cg)' },
      { id: 'taxes-credits', label: 'Taxes & Challans', color: 'var(--ok)' }
    ];
    return all.filter(s => isHeadApplicable(c, s.id));
  }

  function renderAnchorRail() {
    const ws = document.getElementById('workspace');
    const el = document.getElementById('anchor-rail');
    const c = getActiveClient();

    ws.classList.toggle('anchor-collapsed', state.anchorCollapsed);
    ws.classList.toggle('has-split', state.drawerMode === 'split' && Boolean(state.activeDrawer));

    const secs = getApplicableSections(c);
    const doneCount = secs.filter(s => (c.sectionStatus[s.id] || 'pending') === 'done').length;
    const pct = secs.length ? Math.round((doneCount / secs.length) * 100) : 0;

    el.innerHTML = `
      <div class="anchor-top">
        <span class="anchor-label">Sections</span>
        <button type="button" class="icon-ghost" id="anchor-collapse-btn" title="Collapse section strip">${ICONS.chevronLeft}</button>
      </div>

      <div class="anchor-prog">
        <div class="anchor-prog-txt"><span>Ready</span><b>${doneCount}/${secs.length}</b></div>
        <div class="anchor-bar"><i style="width:${pct}%"></i></div>
      </div>

      <div class="anchor-list">
        ${secs.map(s => {
          const st = c.sectionStatus[s.id] || 'pending';
          const isOn = state.activeSection === s.id;
          return `
            <button type="button" class="anchor-item ${isOn ? 'on' : ''}" data-anchor="${esc(s.id)}">
              <span class="anchor-dot" style="background:${s.color}"></span>
              <span class="lbl-txt">${esc(s.label)}</span>
              <span class="anchor-st ${st === 'done' ? 'done' : (st === 'review' ? 'review' : 'pending')}"></span>
            </button>
          `;
        }).join('')}
      </div>

      <div class="anchor-actions">
        <button type="button" id="anchor-add-head" class="add-head-btn">${ICONS.plus}<span>Add head</span></button>
        <button type="button" id="anchor-exc-btn" class="exc-toggle-btn ${state.filterExceptions ? 'on' : ''}">
          <span>Review only</span>
          <span>${state.filterExceptions ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <div class="anchor-foot">
        <div><b>${esc(c.preparer)}</b> · Prep</div>
        <div><b>${esc(c.manager)}</b> · CA</div>
      </div>
    `;

    document.getElementById('anchor-collapse-btn').addEventListener('click', () => {
      state.anchorCollapsed = true;
      renderAnchorRail();
      renderSheetTopHeader();
    });

    el.querySelectorAll('[data-anchor]').forEach(btn => {
      btn.addEventListener('click', () => scrollToSection(btn.getAttribute('data-anchor')));
    });

    document.getElementById('anchor-add-head').addEventListener('click', openAddHeadModal);
    document.getElementById('anchor-exc-btn').addEventListener('click', () => setFilterExceptions());
  }

  /* ==================== RENDER: CONTINUOUS LUXURY RETURN SHEET ==================== */
  function renderSheetTopHeader() {
    const c = getActiveClient();
    const hdr = document.getElementById('sheet-top-header');
    if (!hdr) return;
    hdr.innerHTML = `
      <div class="sheet-title-wrap">
        <h1>
          ${state.anchorCollapsed ? `<button type="button" class="btn sm" id="expand-anchor-btn" title="Show section anchor strip">Sections »</button>` : ''}
          <span>${esc(c.fullName)}</span>
          <span class="pill muted mono">${esc(c.itrForm)} · ${esc(c.assessmentYear)}</span>
        </h1>
        <p>${esc(c.filingType)} · ${esc(c.residentialStatus)} · Due ${esc(c.dueDate)}</p>
      </div>
      <div class="sheet-quick-actions">
        <button type="button" class="btn sm" id="sheet-accept-all-btn">Accept All AIS / F16 Matches</button>
        <button type="button" class="btn sm pri" id="sheet-ais-dock-btn">${state.activeDrawer === 'ais' ? 'Hide AIS Dock' : 'Split AIS / Docs'}</button>
      </div>
    `;
    const expBtn = document.getElementById('expand-anchor-btn');
    if (expBtn) expBtn.addEventListener('click', () => { state.anchorCollapsed = false; renderAnchorRail(); renderSheetTopHeader(); });
    document.getElementById('sheet-accept-all-btn').addEventListener('click', bulkTickMatches);
    document.getElementById('sheet-ais-dock-btn').addEventListener('click', () => {
      if (state.activeDrawer === 'ais') closeDrawer();
      else openDrawer('ais');
    });
  }

  function renderAssesseeSection(secEl) {
    const c = getActiveClient();
    const bv = c.bankVerification || {};
    secEl.innerHTML = `
      <div class="sec-card" data-head="assessee">
        <div class="sec-head">
          <div class="sec-head-left">
            ${statusIcon(c.sectionStatus.assessee || 'done')}
            <div>
              <h2>Assessee Master, Filing Basis &amp; Refund Bank</h2>
              <div class="sec-sub">Part A-General · ${c.framework === 'ACT_2025' ? 'Income-tax Act, 2025 (Track B)' : 'Income-tax Act, 1961 (Track A)'}</div>
            </div>
          </div>
          <div class="sec-head-right">
            <button type="button" class="btn sm" id="as-pan-toggle">${state.revealPanInHeader ? 'Mask PAN' : 'Reveal PAN'}</button>
            <button type="button" class="btn sm ${bv.validated ? 'ok' : 'pri'}" id="as-val-bank">${bv.validated ? 'Bank PFMS Validated ✓' : 'Validate Bank'}</button>
          </div>
        </div>
        <div class="assessee-grid">
          <div class="ag-cell">
            <label>Legal Name (per PAN)</label>
            <input class="sheet-in" data-field="assessee.fullName" value="${esc(c.fullName)}">
          </div>
          <div class="ag-cell">
            <label>PAN &amp; Aadhaar Link</label>
            <div class="ag-val mono" style="padding:5px 2px">${esc(state.revealPanInHeader ? c.pan : maskPan(c.pan))} <span class="muted">· Aadhaar ✓</span></div>
          </div>
          <div class="ag-cell">
            <label>Filing Section</label>
            <select class="sheet-in" data-field="assessee.filingType">
              <option value="Original u/s 139(1)" ${c.filingType.includes('139(1)') ? 'selected' : ''}>139(1) Original</option>
              <option value="Belated u/s 139(4)" ${c.filingType.includes('139(4)') ? 'selected' : ''}>139(4) Belated</option>
              <option value="Revised u/s 139(5)" ${c.filingType.includes('139(5)') ? 'selected' : ''}>139(5) Revised</option>
              <option value="Updated u/s 139(8A)" ${c.filingType.includes('139(8A)') ? 'selected' : ''}>139(8A) ITR-U</option>
            </select>
          </div>
          <div class="ag-cell">
            <label>Refund Bank Account (${esc(bv.ifsc || 'IFSC')})</label>
            <input class="sheet-in" data-field="bank.account" value="${esc(bv.account || '')}">
          </div>
        </div>
      </div>
    `;

    secEl.querySelector('[data-field="assessee.fullName"]').addEventListener('change', (e) => {
      c.fullName = e.target.value;
      invalidateApproval(c, 'Assessee legal name edited');
      addAuditEvent(c.id, c.preparer, 'Preparer', 'Assessee Updated', 'Legal name updated.');
      renderAll();
    });
    secEl.querySelector('[data-field="assessee.filingType"]').addEventListener('change', (e) => {
      c.filingType = e.target.value;
      invalidateApproval(c, 'Filing section updated');
      addAuditEvent(c.id, c.preparer, 'Preparer', 'Filing Section Updated', c.filingType);
      renderAll();
    });
    secEl.querySelector('[data-field="bank.account"]').addEventListener('change', (e) => {
      c.bankVerification.account = e.target.value;
      invalidateApproval(c, 'Refund bank account edited');
      addAuditEvent(c.id, c.preparer, 'Preparer', 'Bank Updated', 'Account updated to ' + e.target.value);
      renderAll();
    });
    document.getElementById('as-pan-toggle').addEventListener('click', () => {
      state.revealPanInHeader = !state.revealPanInHeader;
      renderAssesseeSection(secEl);
    });
    document.getElementById('as-val-bank').addEventListener('click', () => {
      c.bankVerification.validated = true;
      c.bankVerification.evcReady = true;
      if (c.schemaValidation && c.schemaValidation.errors) {
        c.schemaValidation.errors = c.schemaValidation.errors.filter(er => er.code !== 'ITR1-BANK-04' && er.code !== 'BANK-01');
      }
      c.sectionStatus.assessee = 'done';
      invalidateApproval(c, 'Refund bank pre-validated');
      addAuditEvent(c.id, c.preparer, 'Preparer', 'Bank Pre-Validated', 'Confirmed PFMS validation for ' + c.bankVerification.account);
      renderAll();
      toast('Refund bank account marked PFMS validated.');
    });
  }

  function renderSalarySection(secEl) {
    const c = getActiveClient();
    const comp = computeClient(c);
    const activeSal = comp.active.salary;
    const reg = c.selectedRegime;
    const empIdx = c.activeEmployerIndex || 0;
    const emp = (c.employers || [])[empIdx];

    if (!emp) {
      secEl.innerHTML = `
        <div class="sec-card" data-head="salary">
          <div class="sec-head">
            <div class="sec-head-left">
              ${statusIcon('pending')}
              <div><h2>Income from Salary (Sec 15–17)</h2><div class="sec-sub">No employer salary added yet</div></div>
            </div>
            <div class="sec-head-right"><button type="button" class="btn sm pri" id="add-first-emp-btn">+ Add Employer / Form 16</button></div>
          </div>
        </div>
      `;
      document.getElementById('add-first-emp-btn').addEventListener('click', addNewEmployer);
      return;
    }

    const empRes = activeSal.employerBreakdown[empIdx] || activeSal.employerBreakdown[0];
    const hraFacts = emp.hraFacts || { rentPaidAnnual: 0, monthlyRent: 0, city: 'Mumbai', cityClass: 'METRO', monthsCovered: 12, totalMonths: 12, landlordPan: '', ownsResidence: false };
    const maxBar = Math.max(empRes.hraRec, empRes.rentLess10Pct, empRes.cityLimit, 1);

    const rowsHtml = (emp.components || []).map((row, idx) => {
      if (state.filterExceptions && row.status !== 'review') return '';
      const isFlag = row.status === 'review';
      const isMute = row.muted && row.amount === 0;
      const treat = reg === 'old' ? row.treatmentOld : row.treatmentNew;
      const showHraWork = row.id === 'hra' && row.amount > 0;

      const rowHtml = `
        <div class="tr ${isFlag ? 'flag' : ''} ${isMute ? 'mute' : ''}">
          <button type="button" class="st-btn" data-toggle-comp="${idx}" title="Click to toggle Confirmed / Needs Review">
            ${statusIcon(row.status)}
          </button>
          <span class="lbl">
            ${esc(row.label)}
            ${isFlag ? '<span class="pill amb" style="margin-left:6px">Needs review</span>' : ''}
          </span>
          <span class="r">
            <input class="amt-in sheet-in num" type="number" min="0" step="500" data-comp-amt="${idx}" data-field="salary.${esc(row.id)}" value="${row.amount}" aria-label="${esc(row.label)} amount">
          </span>
          <span class="treat">${esc(treat)}</span>
          <span class="sect">${esc(row.section)}</span>
          <span class="src">${(row.sources || []).map(s => '<i>' + esc(s) + '</i>').join('')}</span>
        </div>
      `;

      if (!showHraWork) return rowHtml;

      const minVal = Math.min(empRes.hraRec, empRes.rentLess10Pct, empRes.cityLimit);
      const isLeast1 = empRes.hraRec === minVal;
      const isLeast2 = !isLeast1 && empRes.rentLess10Pct === minVal;
      const isLeast3 = !isLeast1 && !isLeast2;

      return rowHtml + `
        <div class="work ${reg === 'new' ? 'new-reg' : ''}">
          <div>
            <h4>${reg === 'old' ? 'Exempt amount is the least of three (Rule 2A)' : 'Rule 2A working preserved — Disallowed under New Regime (s.115BAC(2)(ii))'}</h4>
            <div class="lim ${reg === 'old' && isLeast1 ? 'least' : ''}">
              <span>Allowance received</span>
              <span class="t"><i style="width:${Math.round((empRes.hraRec / maxBar) * 100)}%"></i></span>
              <span class="r num">${fmtNum(empRes.hraRec)}</span>
            </div>
            <div class="lim ${reg === 'old' && isLeast2 ? 'least' : ''}">
              <span>Rent paid less 10% of salary</span>
              <span class="t"><i style="width:${Math.round((empRes.rentLess10Pct / maxBar) * 100)}%"></i></span>
              <span class="r num">${fmtNum(empRes.rentLess10Pct)}</span>
            </div>
            <div class="lim ${reg === 'old' && isLeast3 ? 'least' : ''}">
              <span>${hraFacts.cityClass === 'METRO' ? '50%' : '40%'} of salary (${esc(hraFacts.city)})</span>
              <span class="t"><i style="width:${Math.round((empRes.cityLimit / maxBar) * 100)}%"></i></span>
              <span class="r num">${fmtNum(empRes.cityLimit)}</span>
            </div>
            <div class="hra-controls">
              <label>Annual rent ₹
                <input id="hra-rent-input" class="mini-in sheet-in num" style="width:96px" type="number" min="0" step="1000" data-field="salary.hraRent" value="${hraFacts.rentPaidAnnual}">
              </label>
              <label>City class
                <select id="hra-city-select" class="mini-in sheet-in" data-field="salary.hraCity">
                  <option value="METRO" ${hraFacts.cityClass === 'METRO' ? 'selected' : ''}>Metro (50%)</option>
                  <option value="NON_METRO" ${hraFacts.cityClass === 'NON_METRO' ? 'selected' : ''}>Non-Metro (40%)</option>
                </select>
              </label>
              <label>Receipts
                <span class="pill ${hraFacts.monthsCovered >= hraFacts.totalMonths ? 'ok' : 'amb'}">${hraFacts.monthsCovered}/${hraFacts.totalMonths} mo</span>
              </label>
            </div>
          </div>
          <div class="wnote">
            <b>Salary for rule 2A</b> is basic plus DA, <b>${fmtINR(empRes.salaryForRule2A)}</b>. Rent ${fmtINR(hraFacts.rentPaidAnnual)}/yr (${esc(hraFacts.city)}).<br>
            ${row.flagReason ? '<b>Why review:</b> ' + esc(row.flagReason) + '<br>' : ''}
            <b>Regime effect:</b> ${reg === 'old' ? 'Exempt ' + fmtINR(empRes.hraExempt) + ' u/s 10(13A).' : 'Nil exemption under New Regime (s.115BAC).'}
            <div class="btn-row">
              <button type="button" class="btn sm" id="hra-request-btn">Request receipts</button>
              <button type="button" class="btn sm pri" id="hra-confirm-btn">${hraFacts.monthsCovered >= 12 ? '12/12 Confirmed ✓' : 'Mark 12/12 Confirmed'}</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    secEl.innerHTML = `
      <div class="sec-card" data-head="salary">
        <div class="sec-head">
          <div class="sec-head-left">
            ${statusIcon(c.sectionStatus.salary || 'pending')}
            <div>
              <h2>Income from Salary &amp; HRA Rule 2A</h2>
              <div class="sec-sub">Sections 15–17, s.10(13A) &amp; s.16 · Click any cell to edit inline</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${fmtINR(activeSal.netSalary)}</span>
            <button type="button" class="btn sm" id="sal-import-btn">${ICONS.download}<span>Form 16 OCR</span></button>
            <button type="button" class="btn sm pri" id="sal-done-btn">${c.sectionStatus.salary === 'done' ? 'Done ✓' : 'Mark Done'}</button>
          </div>
        </div>

        <div class="kp">
          <div><span>Gross Salary</span><b class="num">${fmtINR(activeSal.gross)}</b></div>
          <div><span>Exempt u/s 10 (HRA)</span><b class="num">${fmtINR(activeSal.hraExempt)}</b></div>
          <div><span>Deductions u/s 16</span><b class="num">${fmtINR(activeSal.sec16Total)}</b></div>
          <div><span>Net Salary Income</span><b class="num">${fmtINR(activeSal.netSalary)}</b></div>
        </div>

        <div class="etabs">
          ${c.employers.map((e, i) => `
            <button type="button" class="et ${i === empIdx ? 'on' : ''}" data-emp-tab="${i}">${esc(e.name)}</button>
          `).join('')}
          <button type="button" class="et add" id="add-emp-btn">+ Add employer</button>
          <span class="rbadge">Showing <b>${reg === 'old' ? 'Old Regime' : 'New Regime (115BAC)'}</b></span>
        </div>

        <div class="tbl">
          <div class="th"><span></span><span>Component</span><span class="r">Amount (₹)</span><span>Treatment</span><span>Section</span><span>Source</span></div>
          ${rowsHtml}
          <div class="tr tot"><span></span><span>Gross salary</span><span class="r num">${fmtNum(empRes.gross)}</span><span></span><span></span><span></span></div>
          <div class="tr ded">
            <span class="st-dot ok">${ICONS.check}</span>
            <span class="lbl">Standard deduction</span>
            <span class="r num">${fmtNum(activeSal.stdDeduction)}</span>
            <span class="treat">${reg === 'old' ? 'Old cap ₹50,000' : 'New cap ₹75,000'}</span>
            <span class="sect">16(ia)</span>
            <span class="src"><i>Rule</i></span>
          </div>
          <div class="tr ded ${reg === 'new' ? 'mute' : ''}">
            ${reg === 'old' ? '<span class="st-dot ok">' + ICONS.check + '</span>' : '<span class="st-dot wait"></span>'}
            <span class="lbl">Tax on employment (Prof. tax)</span>
            <span class="r">
              <input class="amt-in sheet-in num" type="number" min="0" step="100" data-field="salary.profTax" value="${reg === 'old' ? emp.professionalTax.amount : 0}" ${reg === 'new' ? 'disabled' : ''}>
            </span>
            <span class="treat">${reg === 'old' ? 'Deductible, old regime' : 'Disallowed u/s 115BAC'}</span>
            <span class="sect">16(iii)</span>
            <span class="src"><i>${esc(emp.professionalTax.source)}</i></span>
          </div>
        </div>
      </div>
    `;

    document.getElementById('sal-import-btn').addEventListener('click', openForm16Modal);
    document.getElementById('sal-done-btn').addEventListener('click', () => {
      c.sectionStatus.salary = c.sectionStatus.salary === 'done' ? 'review' : 'done';
      addAuditEvent(c.id, c.preparer, 'Preparer', 'Section Status', 'Marked Salary section as ' + c.sectionStatus.salary);
      renderAll();
      toast('Salary section marked ' + c.sectionStatus.salary + '.');
    });

    secEl.querySelectorAll('[data-emp-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        c.activeEmployerIndex = Number(btn.getAttribute('data-emp-tab'));
        renderAll();
      });
    });

    document.getElementById('add-emp-btn').addEventListener('click', addNewEmployer);

    secEl.querySelectorAll('[data-toggle-comp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-toggle-comp'));
        const item = emp.components[idx];
        item.status = item.status === 'ok' ? 'review' : 'ok';
        renderAll();
      });
    });

    secEl.querySelectorAll('[data-comp-amt]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-comp-amt'));
        const val = Math.max(0, Math.round(Number(inp.value) || 0));
        emp.components[idx].amount = val;
        emp.components[idx].muted = val === 0;
        invalidateApproval(c, 'Salary component ' + emp.components[idx].label + ' edited');
        addAuditEvent(c.id, c.preparer, 'Preparer', 'Salary Edited', emp.components[idx].label + ' updated to ' + fmtINR(val));
        renderAll();
      });
    });

    const ptIn = secEl.querySelector('[data-field="salary.profTax"]');
    if (ptIn) {
      ptIn.addEventListener('change', () => {
        emp.professionalTax.amount = Math.max(0, Math.round(Number(ptIn.value) || 0));
        invalidateApproval(c, 'Professional tax updated');
        addAuditEvent(c.id, c.preparer, 'Preparer', 'Prof Tax Updated', 'Prof tax set to ' + fmtINR(emp.professionalTax.amount));
        renderAll();
      });
    }

    const rentIn = document.getElementById('hra-rent-input');
    if (rentIn) {
      rentIn.addEventListener('change', () => {
        emp.hraFacts.rentPaidAnnual = Math.max(0, Math.round(Number(rentIn.value) || 0));
        emp.hraFacts.monthlyRent = Math.round(emp.hraFacts.rentPaidAnnual / 12);
        invalidateApproval(c, 'HRA annual rent updated');
        addAuditEvent(c.id, c.preparer, 'Preparer', 'HRA Rent Updated', 'Annual rent paid set to ' + fmtINR(emp.hraFacts.rentPaidAnnual));
        renderAll();
      });
    }

    const citySel = document.getElementById('hra-city-select');
    if (citySel) {
      citySel.addEventListener('change', () => {
        emp.hraFacts.cityClass = citySel.value;
        emp.hraFacts.city = citySel.value === 'METRO' ? 'Mumbai' : 'Pune';
        invalidateApproval(c, 'HRA city class updated');
        renderAll();
      });
    }

    const reqBtn = document.getElementById('hra-request-btn');
    if (reqBtn) {
      reqBtn.addEventListener('click', () => {
        addAuditEvent(c.id, c.preparer, 'Preparer', 'Client Request Sent', 'Sent portal request to ' + c.name + ' for Feb & Mar rent receipts.');
        toast('Portal reminder sent to ' + c.name + ' for Feb & Mar rent receipts.');
        renderNotesFooter();
      });
    }

    const confBtn = document.getElementById('hra-confirm-btn');
    if (confBtn) {
      confBtn.addEventListener('click', () => {
        emp.hraFacts.monthsCovered = 12;
        const hraComp = emp.components.find(x => x.id === 'hra');
        if (hraComp) { hraComp.status = 'ok'; hraComp.flagReason = ''; }
        const recEv = (c.salaryEvidence || []).find(x => x.id === 'ev-rec');
        if (recEv) {
          recEv.status = 'ok';
          recEv.statusLabel = 'Confirmed';
          recEv.meta = 'All 12 months rent receipts verified';
          recEv.ocrConfidence = '97.9%';
        }
        c.sectionStatus.salary = 'done';
        invalidateApproval(c, 'Confirmed 12/12 HRA receipts');
        addAuditEvent(c.id, c.preparer, 'Preparer', 'HRA Verified', 'Confirmed 12/12 monthly rent receipts for Rule 2A.');
        renderAll();
        toast('HRA Rule 2A confirmed (12/12 months). Salary section clean.');
      });
    }
  }

  function addNewEmployer() {
    const c = getActiveClient();
    const num = (c.employers || []).length + 1;
    c.employers = c.employers || [];
    c.employers.push({
      id: 'emp-' + num,
      name: 'Employer #' + num + ' (Previous)',
      tan: 'MUMX0000' + num + 'A',
      category: 'PRIVATE',
      period: '01 Apr 2025 – 30 Jun 2025',
      employerTdsRegime: 'new',
      employerReportedGross: 240000,
      employerReportedHraExempt: 0,
      employerReportedTaxable: 240000,
      employerTdsDeducted: 0,
      components: [
        { id: 'basic', label: 'Basic salary', amount: 180000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Manual'], status: 'review', flagReason: 'Verify overlap & Form 16 from previous employer', editable: true },
        { id: 'special', label: 'Special allowance', amount: 60000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Manual'], status: 'ok', editable: true }
      ],
      professionalTax: { amount: 0, section: '16(iii)', status: 'ok', source: 'Manual' },
      hraFacts: { rentPaidAnnual: 0, monthlyRent: 0, city: 'Mumbai', cityClass: 'METRO', monthsCovered: 0, totalMonths: 12, landlordPan: '', ownsResidence: true }
    });
    c.activeEmployerIndex = c.employers.length - 1;
    invalidateApproval(c, 'Added Employer #' + num);
    addAuditEvent(c.id, c.preparer, 'Preparer', 'Employer Added', 'Added Employer #' + num + '; standard deduction s.16(ia) remains capped once per taxpayer.');
    renderAll();
    toast('Added Employer #' + num + ' (Standard deduction capped once across employers).');
  }

  function renderNotesFooter() {
    const el = document.getElementById('sec-notes');
    if (!el) return;
    const c = getActiveClient();
    const notes = c.notes || [];
    const audits = c.auditTrail || [];

    el.innerHTML = `
      <div class="sec-card" data-head="assessee">
        <div class="sec-head">
          <div class="sec-head-left">
            <div>
              <h2>Reviewer Notes &amp; Deterministic Audit Trail</h2>
              <div class="sec-sub">R8 / R13 trace log for ${esc(c.name)}</div>
            </div>
          </div>
          <div class="sec-head-right">
            <button type="button" class="et ${state.notesTab === 'notes' ? 'on' : ''}" id="ntab-notes">Notes (${notes.length})</button>
            <button type="button" class="et ${state.notesTab === 'audit' ? 'on' : ''}" id="ntab-audit">Audit Trail (${audits.length})</button>
          </div>
        </div>
        <div class="notes-card-body">
          ${state.notesTab === 'notes' ? `
            <div class="note-add">
              <input id="new-note-input" type="text" placeholder="Add preparer or CA reviewer note for ${esc(c.name)}…">
              <button type="button" id="add-note-btn" class="btn sm pri">Add Note</button>
            </div>
            <div class="note-list">
              ${notes.map(n => `
                <div class="note-item">
                  <span class="av2">${esc(n.initials)}</span>
                  <div>
                    <b>${esc(n.author)}</b> <span class="muted">(${esc(n.role)}) · ${esc(n.time)}</span>
                    <div>${esc(n.text)}</div>
                  </div>
                </div>
              `).join('') || '<div class="muted">No reviewer notes yet.</div>'}
            </div>
          ` : `
            <table class="data-table">
              <thead><tr><th>Time</th><th>Actor</th><th>Event</th><th>Details</th></tr></thead>
              <tbody>
                ${audits.map(a => `
                  <tr>
                    <td class="mono muted">${esc(a.time)}</td>
                    <td><b>${esc(a.actor)}</b></td>
                    <td><span class="pill muted">${esc(a.action)}</span></td>
                    <td>${esc(a.detail)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>
      </div>
    `;

    document.getElementById('ntab-notes').addEventListener('click', () => { state.notesTab = 'notes'; renderNotesFooter(); });
    document.getElementById('ntab-audit').addEventListener('click', () => { state.notesTab = 'audit'; renderNotesFooter(); });
    const addBtn = document.getElementById('add-note-btn');
    const noteIn = document.getElementById('new-note-input');
    if (addBtn && noteIn) {
      addBtn.addEventListener('click', () => {
        const txt = noteIn.value.trim();
        if (!txt) return;
        c.notes.unshift({ id: 'n-' + Date.now(), initials: 'PR', author: c.preparer, role: 'Preparer', time: 'Just now', text: txt });
        addAuditEvent(c.id, c.preparer, 'Preparer', 'Note Added', txt);
        renderNotesFooter();
        toast('Reviewer note saved.');
      });
    }
  }

  function renderContinuousSheet() {
    const container = document.getElementById('sheet-content');
    const c = getActiveClient();
    const conditionalOrder = ['business', 'house-property', 'capital-gains', 'other-sources', 'exempt-clubbing', 'deductions', 'losses', 'taxes-credits'];
    const visibleConditional = conditionalOrder.filter(id => isHeadApplicable(c, id));

    container.innerHTML = `
      <div id="sheet-top-header" class="sheet-top-bar"></div>
      ${c.framework === 'ACT_2025' ? `
        <div class="callout amb">
          <b>R3 Track B Isolation Active (TY 2026-27 · Income-tax Act, 2025 &amp; Rules 2026):</b>
          Strictly separated from AY 2026-27 (Act 1961) filings; subject to s.536 savings. Official CBDT schema not yet notified — export gated (R10).
        </div>
      ` : ''}
      <section id="sec-assessee" class="sheet-sec" data-section="assessee"></section>
      ${isHeadApplicable(c, 'salary') ? '<section id="sec-salary" class="sheet-sec" data-section="salary"></section>' : ''}
      ${visibleConditional.map(id => `<section id="sec-${esc(id)}" class="sheet-sec" data-section="${esc(id)}"></section>`).join('')}
      <section id="sec-notes" class="sheet-sec" data-section="notes"></section>
    `;

    renderSheetTopHeader();
    renderAssesseeSection(document.getElementById('sec-assessee'));
    if (isHeadApplicable(c, 'salary')) {
      renderSalarySection(document.getElementById('sec-salary'));
    }

    visibleConditional.forEach(id => {
      const slot = document.getElementById('sec-' + id);
      const fn = TaxSuiteModules.sections[id];
      if (typeof fn === 'function') {
        fn(slot, TaxSuiteAPI);
      } else {
        slot.innerHTML = `<div class="sec-card" data-head="${esc(id)}"><div class="sec-head"><h2>${esc(id)}</h2><span class="muted">Loading section…</span></div></div>`;
      }
    });

    renderNotesFooter();

    // Flash any field updated via Quick-Entry
    if (state.flashField) {
      const fEl = container.querySelector('[data-field="' + CSS.escape(state.flashField) + '"]');
      if (fEl) {
        fEl.classList.remove('flash-updated');
        void fEl.offsetWidth;
        fEl.classList.add('flash-updated');
      }
      state.flashField = null;
    }

    // Restore Tab / Enter spreadsheet focus cleanly
    if (state.pendingFocusField) {
      const target = container.querySelector('[data-field="' + CSS.escape(state.pendingFocusField) + '"]');
      state.pendingFocusField = null;
      if (target) {
        target.focus();
        if (typeof target.select === 'function') target.select();
      }
    }
  }

  /* ==================== RENDER: DRAWERS (SPLIT-DOCK & WIDE SLIDE-OVER) ==================== */
  function renderDrawerHost() {
    const splitEl = document.getElementById('split-dock');
    const wideEl = document.getElementById('wide-drawer');
    const bdEl = document.getElementById('drawer-backdrop');
    const titleEl = document.getElementById('wide-drawer-title');
    const subEl = document.getElementById('wide-drawer-sub');
    const bodyEl = document.getElementById('wide-drawer-body');
    const c = getActiveClient();

    if (!state.activeDrawer) {
      splitEl.classList.add('hide');
      wideEl.classList.add('hide');
      bdEl.classList.add('hide');
      return;
    }

    const drawerMeta = {
      queue: ['Practice Queue · 214 Active Returns', '1-click client switch · Lane & exception filters · R15 masked PANs'],
      ais: ['AIS / TIS / 26AS & Form 16 Evidence Dock', 'Side-by-side live verification (R12)'],
      books: ['TallyPrime Trial Balance, P&L / BS & Form 3CB-3CD', esc(c.name) + ' · ' + esc(c.itrForm)],
      notices: ['Intimations u/s 143(1) & Statutory Notices', 'As Filed vs Per CPC diff & human-reviewed draft replies (R14)'],
      portal: ['Portal ITR JSON & Live AJV Schema Error Locator', 'Pinned Official Schema (R10) — Click Jump to focus exact cell on sheet'],
      review: ['Maker-Checker Sign-Off, SHA-256 Hash Lock & Manual Export', 'R7 / R11 / R13 / R14 Governance Controls'],
      ops: ['Practice Ops, Advance Tax, Billing & Client Portal Link', 'Statutory registers & zero-login client document upload link (R12)'],
      explain: ['"Explain Every Rupee" — Deterministic Tax & 234A/B/C Waterfall', 'Rule Pack ' + Data.RULE_PACK.id + ' · ' + (c.selectedRegime === 'old' ? 'Old Regime' : 'New Regime s.115BAC')]
    };

    const fn = TaxSuiteModules.drawers[state.activeDrawer];

    if (state.drawerMode === 'split') {
      wideEl.classList.add('hide');
      bdEl.classList.add('hide');
      splitEl.classList.remove('hide');
      const meta = drawerMeta[state.activeDrawer] || [state.activeDrawer, ''];
      splitEl.innerHTML = `
        <div class="sd-head">
          <div>
            <div class="sd-title">${esc(meta[0])}</div>
            <div class="muted" style="font-size:11px">${esc(meta[1])}</div>
          </div>
          <button type="button" class="icon-ghost" id="split-dock-close" title="Close split dock (Esc)">${ICONS.close}</button>
        </div>
        <div id="split-dock-body" class="sd-body"></div>
      `;
      document.getElementById('split-dock-close').addEventListener('click', closeDrawer);
      const sdBody = document.getElementById('split-dock-body');
      if (typeof fn === 'function') fn(sdBody, TaxSuiteAPI);
      else sdBody.innerHTML = '<div class="callout">Loading ' + esc(state.activeDrawer) + ' dock…</div>';
      return;
    }

    // Wide Slide-Over Mode
    splitEl.classList.add('hide');
    bdEl.classList.remove('hide');
    wideEl.classList.remove('hide');
    const meta = drawerMeta[state.activeDrawer] || [state.activeDrawer, ''];
    titleEl.textContent = meta[0];
    subEl.textContent = meta[1];
    if (typeof fn === 'function') fn(bodyEl, TaxSuiteAPI);
    else bodyEl.innerHTML = '<div class="callout">Loading ' + esc(state.activeDrawer) + ' drawer…</div>';
  }

  /* ==================== RENDER: 312px RIGHT CONSEQUENCE & GOVERNANCE RAIL ==================== */
  function renderRightRail() {
    const railEl = document.getElementById('right-rail');
    const c = getActiveClient();
    const comp = computeClient(c);
    const active = comp.active;
    const checks = computeReadiness(c);
    const reg = c.selectedRegime;
    const liveHash = getPayloadHash(c);
    const sig = c.signoff || {};
    const hashInvalidated = Boolean(sig.previousHash && !sig.reviewerSigned) || (sig.reviewerSigned && sig.approvedHash && sig.approvedHash !== liveHash);
    const isLocked = Boolean(sig.reviewerSigned && !hashInvalidated);

    const advantageText = comp.savings === 0
      ? 'Both regimes yield the exact same tax liability.'
      : (comp.recommendedRegime === 'old'
        ? `<b>Old saves ${fmtINR(comp.savings)}</b> (HRA ${fmtINR(comp.old.salary.hraExempt)} + VI-A ${fmtINR(comp.old.viaTotal)}).`
        : `<b>New saves ${fmtINR(comp.savings)}</b> (₹75k std ded &amp; s.115BAC(1A) slabs).`);

    railEl.innerHTML = `
      <div class="rail-card">
        <h3>${ICONS.bars}<span>Regime Comparison</span></h3>
        <div class="rg2">
          <button type="button" class="rgo ${reg === 'old' ? 'on' : ''}" data-pick-reg="old">
            <span>Old Regime</span>
            <b class="num">${fmtINR(comp.old.totalLiability)}</b>
          </button>
          <button type="button" class="rgo ${reg === 'new' ? 'on' : ''}" data-pick-reg="new">
            <span>New (115BAC)</span>
            <b class="num">${fmtINR(comp.new.totalLiability)}</b>
          </button>
        </div>
        <div class="win">
          <span class="st-dot ok" style="margin-top:2px">${ICONS.check}</span>
          <span>${advantageText}</span>
        </div>
      </div>

      <div class="rail-card">
        <h3>
          <span>Tax Waterfall (${reg === 'old' ? 'Old' : 'New'})</span>
          <button type="button" id="rail-explain-btn" class="btn sm ghost" style="margin-left:auto">Explain →</button>
        </h3>
        ${active.salary.netSalary > 0 ? `<div class="sl"><span>Salary (Net s.16)</span><span class="num">${fmtNum(active.salary.netSalary)}</span></div>` : ''}
        ${active.hpNet !== 0 ? `<div class="sl"><span>House Property</span><span class="num">${fmtNum(active.hpNet)}</span></div>` : ''}
        ${active.bizNet !== 0 ? `<div class="sl"><span>Business (PGBP)</span><span class="num">${fmtNum(active.bizNet)}</span></div>` : ''}
        ${active.cgTotal !== 0 ? `<div class="sl"><span>Capital Gains</span><span class="num">${fmtNum(active.cgTotal)}</span></div>` : ''}
        <div class="sl"><span>Other Sources</span><span class="num">${fmtNum(active.otherSources)}</span></div>
        <div class="sl"><span class="d">Less Chapter VI-A</span><span class="num d">−${fmtNum(active.viaTotal)}</span></div>
        <div class="sl b"><span>Total Income (288A)</span><span class="num">${fmtNum(active.totalIncome)}</span></div>
        <div class="sl"><span>Tax (Slab + CG)</span><span class="num">${fmtNum(active.slabTax + active.cgTax111A + active.cgTax112A)}</span></div>
        ${active.rebate87A > 0 ? `<div class="sl"><span class="d">Less Rebate u/s 87A</span><span class="num d">−${fmtNum(active.rebate87A)}</span></div>` : ''}
        ${active.surcharge > 0 ? `<div class="sl"><span>Surcharge</span><span class="num">${fmtNum(active.surcharge)}</span></div>` : ''}
        <div class="sl"><span>Health &amp; Ed. Cess (4%)</span><span class="num">${fmtNum(active.cess)}</span></div>
        ${active.interestTotal > 0 ? `<div class="sl"><span>Interest 234A/B/C</span><span class="num">${fmtNum(active.interestTotal)}</span></div>` : ''}
        <div class="sl b"><span>Total Tax Liability</span><span class="num">${fmtNum(active.totalLiability)}</span></div>
        <div class="sl"><span class="d">Less TDS / Adv Tax</span><span class="num d">−${fmtNum(active.totalCredits)}</span></div>
        <div class="refund ${active.isRefund ? '' : 'payable'}">
          <span>${active.isRefund ? 'Refund Due' : 'Balance Payable'}</span>
          <span class="num">${fmtINR(active.isRefund ? active.refundAmount : active.payableAmount)}</span>
        </div>
      </div>

      <div class="rail-card">
        <h3>Readiness Checklist</h3>
        ${checks.map((ck, i) => `
          <button type="button" class="ck" data-chk-idx="${i}">
            ${statusIcon(ck.status)}
            <span>${esc(ck.text)}</span>
          </button>
        `).join('')}
      </div>

      <div class="gov-strip">
        <div class="gov-row">
          <span>Rule Pack (R7/R9)</span>
          <span class="pill amb">Draft Preview</span>
        </div>
        <div class="gov-row">
          <span>Schema (R10)</span>
          <span class="mono" style="font-size:10.5px">${esc(c.itrForm)} · v1.2 pinned</span>
        </div>
        <div class="gov-row">
          <span>Payload Hash (R13)</span>
          <span class="pill ${isLocked ? 'ok' : (hashInvalidated ? 'bad' : 'muted')}">${isLocked ? 'Locked' : (hashInvalidated ? 'Invalidated' : 'Draft')}</span>
        </div>
        <div class="mono muted" style="font-size:10px;word-break:break-all">${esc(liveHash)}</div>
        <div style="font-size:10.5px;color:var(--bad)">ERI auto-submit disabled (R11/R14). Manual JSON only.</div>
        <button type="button" id="rail-signoff-btn" class="btn pri" style="width:100%;justify-content:center;margin-top:2px">Review &amp; Sign-Off / Export JSON</button>
      </div>
    `;

    railEl.querySelectorAll('[data-pick-reg]').forEach(btn => {
      btn.addEventListener('click', () => setRegime(btn.getAttribute('data-pick-reg')));
    });
    document.getElementById('rail-explain-btn').addEventListener('click', () => openDrawer('explain'));
    document.getElementById('rail-signoff-btn').addEventListener('click', () => openDrawer('review'));
    railEl.querySelectorAll('[data-chk-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ck = checks[Number(btn.getAttribute('data-chk-idx'))];
        if (ck && ck.action) ck.action();
      });
    });
  }

  /* ==================== GLOBAL EVENTS & RENDER ALL ==================== */
  function renderAll() {
    renderTopBar();
    renderAnchorRail();
    renderContinuousSheet();
    renderDrawerHost();
    renderRightRail();
  }

  function initGlobalEvents() {
    document.addEventListener('click', (e) => {
      if (state.clientMenuOpen && !e.target.closest('.client-switch-wrap')) {
        state.clientMenuOpen = false;
        renderTopBar();
      }
    });

    document.getElementById('wide-drawer-close').addEventListener('click', closeDrawer);
    document.getElementById('drawer-backdrop').addEventListener('click', closeDrawer);

    document.getElementById('modal-close').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });

    // Scroll-spy for Continuous Return Sheet -> Contextual Anchor Strip
    let scrollTicking = false;
    document.getElementById('sheet-scroll').addEventListener('scroll', (e) => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        const scroller = e.target;
        const topEdge = scroller.getBoundingClientRect().top + 80;
        const secs = Array.from(scroller.querySelectorAll('.sheet-sec[data-section]'))
          .filter(s => s.getAttribute('data-section') !== 'notes');
        let current = secs[0] ? secs[0].getAttribute('data-section') : state.activeSection;
        for (const s of secs) {
          if (s.getBoundingClientRect().top <= topEdge) current = s.getAttribute('data-section');
        }
        if (current && current !== state.activeSection) {
          state.activeSection = current;
          document.querySelectorAll('#anchor-rail [data-anchor]').forEach(btn => {
            btn.classList.toggle('on', btn.getAttribute('data-anchor') === current);
          });
        }
      });
    });

    // Spreadsheet-speed Tab / Enter focus propagation across the continuous sheet
    document.getElementById('sheet-scroll').addEventListener('keydown', (e) => {
      const tgt = e.target;
      if (!tgt || !tgt.matches('.sheet-in, .amt-in, .mini-in')) return;
      if (e.key !== 'Enter' && e.key !== 'Tab') return;

      const sheet = document.getElementById('sheet-content');
      const inputs = Array.from(sheet.querySelectorAll('.sheet-in, .amt-in, .mini-in'))
        .filter(el => !el.disabled && !el.readOnly && el.offsetParent !== null);
      const curIdx = inputs.indexOf(tgt);
      if (curIdx === -1) return;

      const nextIdx = (e.key === 'Tab' && e.shiftKey) ? curIdx - 1 : curIdx + 1;
      const nextEl = inputs[nextIdx] || inputs[curIdx];
      const nextField = nextEl ? nextEl.getAttribute('data-field') : null;

      if (e.key === 'Enter') {
        e.preventDefault();
        state.pendingFocusField = nextField;
        tgt.dispatchEvent(new Event('change', { bubbles: true }));
        // If change didn't trigger renderAll (e.g. value unchanged), manually move focus
        if (state.pendingFocusField) {
          const fallback = sheet.querySelector('[data-field="' + CSS.escape(state.pendingFocusField) + '"]');
          state.pendingFocusField = null;
          if (fallback) { fallback.focus(); if (fallback.select) fallback.select(); }
        }
      } else if (e.key === 'Tab') {
        state.pendingFocusField = nextField;
        setTimeout(() => { state.pendingFocusField = null; }, 120);
      }
    });

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const qIn = document.getElementById('quick-cmd-input');
        if (qIn) { qIn.focus(); qIn.select(); }
        return;
      }
      if (e.key === 'Escape') {
        closeModal();
        closeDrawer();
        if (state.clientMenuOpen) { state.clientMenuOpen = false; renderTopBar(); }
        return;
      }
      const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
      const editing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (!editing && e.key === '/') {
        e.preventDefault();
        const qIn = document.getElementById('quick-cmd-input');
        if (qIn) { qIn.focus(); qIn.select(); }
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'r') { e.preventDefault(); setRegime(); }
      else if (e.altKey && e.key.toLowerCase() === 'e') { e.preventDefault(); openDrawer('explain'); }
      else if (e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); setFilterExceptions(); }
      else if (e.altKey && e.key === '1') { e.preventDefault(); openDrawer('queue'); }
      else if (e.altKey && e.key === '2') { e.preventDefault(); openDrawer('ais'); }
      else if (e.altKey && e.key === '3') { e.preventDefault(); openDrawer('books'); }
      else if (e.altKey && e.key === '4') { e.preventDefault(); openDrawer('portal'); }
      else if (e.altKey && e.key === '5') { e.preventDefault(); openDrawer('review'); }
    });
  }

  /* ==================== PUBLIC API (TaxSuiteAPI & TaxSuiteApp) ==================== */
  const TaxSuiteAPI = {
    getState: () => ({
      clientId: state.clientId,
      activeSection: state.activeSection,
      activeDrawer: state.activeDrawer,
      drawerMode: state.drawerMode,
      regime: getActiveClient().selectedRegime,
      framework: getActiveClient().framework,
      filterExceptions: state.filterExceptions,
      activeDocId: state.activeEvidenceId,
      clients: Data.CLIENTS,
      activeClient: getActiveClient()
    }),
    getClients: () => Data.CLIENTS,
    getActiveClient,
    getPracticeData: () => Data.PRACTICE_DATA,
    getRulePack: () => Data.RULE_PACK,
    getPayloadHash,
    invalidateApproval,
    computeClientTax,
    computeClient,
    computeReadiness,
    isHeadApplicable,
    enableHead,
    openDrawer,
    closeDrawer,
    selectClient,
    scrollToSection,
    focusField,
    setSection: scrollToSection,
    setRegime,
    toggleRegime: setRegime,
    setFramework,
    setFilterExceptions,
    updateClient,
    bulkTickMatches,
    executeQuickCommand,
    addAuditEvent,
    openExplainModal,
    openModal,
    closeModal,
    toast,
    renderAll,
    fmtINR,
    fmtNum,
    maskPan,
    esc,
    icon,
    statusIcon
  };

  global.TaxSuiteAPI = TaxSuiteAPI;
  global.TaxSuiteApp = TaxSuiteAPI;

  document.addEventListener('DOMContentLoaded', () => {
    initGlobalEvents();
    renderAll();
  });
})(window);
