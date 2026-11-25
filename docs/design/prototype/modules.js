/* SVMD TaxSuite — Single-Canvas Conditional Sections & 1-Click Contextual Drawers
 * Owns ONLY docs/design/prototype/modules.js.
 * Registers onto window.TaxSuiteModules using window.TaxSuiteAPI:
 *   - registerSection: 'house-property', 'capital-gains', 'business', 'other-sources',
 *                      'exempt-clubbing', 'deductions', 'losses', 'taxes-credits'
 *   - registerDrawer:  'queue', 'ais' (split dock), 'books', 'notices', 'portal',
 *                      'review', 'ops', 'explain'
 */
(function (global) {
  'use strict';

  const Modules = global.TaxSuiteModules;
  if (!Modules || typeof Modules.registerSection !== 'function' || typeof Modules.registerDrawer !== 'function') {
    console.error('TaxSuiteModules registry not initialized before modules.js');
    return;
  }

  /* ==================== SCOPED LUXURY MODULE STYLES ==================== */
  function injectModuleStyles() {
    if (document.getElementById('ts-module-styles')) return;
    const st = document.createElement('style');
    st.id = 'ts-module-styles';
    st.textContent = `
      .mod-stack { display: flex; flex-direction: column; gap: 12px; }
      .sec-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }

      /* Responsive Inline Spreadsheet Rows inside Sheet Cards */
      .m-tbl-wrap { border: 1px solid var(--line); border-radius: 10px; overflow-x: auto; background: var(--paper); }
      .m-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; }
      .m-tbl th {
        text-align: left; font-size: 10.5px; font-weight: 600; text-transform: uppercase;
        letter-spacing: 0.04em; color: var(--muted); background: var(--soft);
        padding: 7px 11px; border-bottom: 1px solid var(--line); white-space: nowrap;
      }
      .m-tbl td {
        padding: 7px 11px; border-bottom: 1px solid var(--line); vertical-align: middle;
      }
      .workspace.has-split .m-tbl th,
      .workspace.has-split .m-tbl td { padding: 6px 7px; font-size: 12px; }
      .workspace.has-split .m-tbl .amt-in { width: 84px; }
      .m-tbl tr:last-child td { border-bottom: 0; }
      .m-tbl tbody tr:hover { background: #fafbfd; }
      .m-tbl tr.flag-row { background: #fffcf2; }
      .m-tbl tr.dim-row { opacity: 0.56; background: var(--soft); }
      .m-tbl tr.tot-row { background: var(--soft); font-weight: 700; }

      /* Property Sub-Cards */
      .hp-card {
        border: 1px solid var(--line); border-radius: 10px; background: var(--paper); overflow: hidden;
      }
      .hp-card-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding: 9px 12px; background: var(--soft); border-bottom: 1px solid var(--line);
      }
      .hp-meta-grid {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px;
        padding: 10px 12px; border-bottom: 1px solid var(--line);
      }

      /* Grandfathering Working Box */
      .gf-inline {
        background: var(--soft); border-top: 1px dashed var(--line2); border-bottom: 1px solid var(--line);
        padding: 10px 12px;
      }
      .gf-grid {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 6px;
      }
      .gf-cell {
        background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 7px 9px;
      }
      .gf-cell span { display: block; font-size: 10.5px; color: var(--muted); }
      .gf-cell b { display: block; font-size: 13px; margin-top: 2px; color: var(--ink); }

      /* Compact TB & 3CD Preview inside Sheet */
      .tb-mini-wrap {
        border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--paper);
      }
      .tb-mini-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        padding: 8px 12px; background: var(--soft); border-bottom: 1px solid var(--line);
        font-size: 12px; font-weight: 600;
      }

      /* Season Queue & Drawers */
      .season-band {
        background: var(--brand); color: #fff; border-radius: 11px; padding: 11px 14px;
        display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
      }
      .season-band .sb-kpi { display: flex; align-items: baseline; gap: 7px; }
      .season-band .sb-kpi b { font-size: 17px; font-weight: 700; }
      .season-band .sb-kpi span { color: var(--navtx); font-size: 11.5px; }
      .season-seg { flex: 1; min-width: 160px; height: 7px; border-radius: 99px; background: #262a5c; display: flex; overflow: hidden; gap: 2px; }
      .season-seg i { display: block; height: 100%; }

      .lane-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
      .lane-card {
        border: 1px solid var(--line); border-radius: 10px; background: var(--paper);
        padding: 9px 11px; text-align: left; transition: border-color 0.12s, background 0.12s;
      }
      .lane-card:hover { border-color: var(--ind); background: var(--soft); }
      .lane-card.on { border: 1.5px solid var(--ind); background: var(--ind50); }
      .lane-card span { display: block; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .lane-card b { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
      .lane-bar { height: 3px; border-radius: 9px; margin-top: 6px; background: var(--soft2); overflow: hidden; }
      .lane-bar i { display: block; height: 100%; border-radius: 9px; }

      .exc-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
      .exc-card {
        border: 1px solid var(--line); border-left: 3px solid #d97706; border-radius: 9px;
        background: var(--paper); padding: 8px 10px; text-align: left;
      }
      .exc-card:hover { background: var(--amb50); }
      .exc-card.on { border-color: var(--ind); background: var(--ind50); }
      .exc-card b { display: block; font-size: 12px; color: var(--ink); }
      .exc-card small { font-size: 11px; color: var(--muted); }

      .filter-bar {
        display: flex; align-items: center; gap: 7px; flex-wrap: wrap;
        padding: 9px 11px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper);
      }
      .filter-bar .input, .filter-bar .select { height: 29px; font-size: 12px; }

      .q-row-click { cursor: pointer; }
      .q-row-click:hover td { background: var(--ind50) !important; }

      /* Split-Canvas AIS / Evidence Dock (fits cleanly in 400px width) */
      .ais-dock-card {
        border: 1px solid var(--line); border-radius: 10px; background: var(--paper);
        padding: 10px 11px; display: flex; flex-direction: column; gap: 7px;
      }
      .ais-dock-card.mismatch {
        border-color: var(--ambl); background: #fffdf5;
      }
      .ais-dock-card.disputed {
        border-color: var(--badl); background: #fff8f9;
      }
      .ais-4col {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
        background: var(--soft); border-radius: 7px; padding: 6px 8px;
      }
      .ais-4col div span { display: block; font-size: 10px; color: var(--muted); }
      .ais-4col div b { display: block; font-size: 11.5px; color: var(--ink); }
      .ais-ov-box {
        border-top: 1px dashed var(--line2); padding-top: 8px; margin-top: 2px;
        display: flex; flex-direction: column; gap: 6px;
      }

      /* Code & Error Rows */
      .code-box {
        background: #0f172a; color: #e2e8f0; border-radius: 9px; padding: 11px 13px;
        font-family: var(--font-mono); font-size: 11.5px; line-height: 1.55;
        overflow-x: auto; max-height: 280px; overflow-y: auto; margin: 0;
      }
      .err-row {
        display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px;
        border-bottom: 1px solid var(--line);
      }
      .err-row:last-child { border-bottom: 0; }
      .err-row.sev-error { background: #fff7f8; }
      .err-row.sev-warn { background: #fffcf2; }

      /* Client Doc-Request Portal Card */
      .portal-shell {
        border: 1px solid var(--line2); border-radius: 12px;
        background: var(--paper); overflow: hidden; box-shadow: var(--sh-sm);
      }
      .portal-top {
        background: var(--brand); color: #fff; padding: 13px 16px;
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      }

      @media (max-width: 900px) {
        .hp-meta-grid, .gf-grid, .lane-grid, .exc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `;
    document.head.appendChild(st);
  }

  injectModuleStyles();

  /* ==================== LOCAL MODULE UI STATE ==================== */
  const modState = {
    expandedCgRows: { 'cg-1': true },
    queueLane: 'all',
    queueForm: 'all',
    queueManager: 'all',
    queueSearch: '',
    queueExcFilter: 'all',
    maskPan: true,
    selectedQueueIds: new Set(['a-kumar', 'm-deshmukh']),
    aisOverrideId: null,
    aisSelectedDocId: 'ev-f16',
    booksTab: 'tb',
    activeNoticeId: 'not-143-1',
    draftReplyText: '',
    portalSchedule: 'summary',
    opsTab: 'advtax',
    explainTab: 'waterfall',
    filingAckNo: '',
    filingDate: '2026-07-24',
    filingVerifyMode: 'Aadhaar OTP'
  };

  /* ==================== DOMAIN RECALCULATION HELPERS ==================== */
  function recalcHpRow(hp) {
    const gross = Math.max(0, Math.round(Number(hp.grossRent) || 0));
    const muni = Math.max(0, Math.round(Number(hp.municipalTax) || 0));
    const intr = Math.max(0, Math.round(Number(hp.interest24b) || 0));
    if (hp.type === 'SELF_OCCUPIED') {
      hp.netOld = -Math.min(200000, intr);
      hp.netNew = 0; // s.115BAC(2)(i) disallows self-occupied s.24(b) interest loss
    } else {
      const nav = Math.max(0, gross - muni);
      const std24a = Math.round(nav * 0.30);
      const net = nav - std24a - intr;
      hp.netOld = net;
      hp.netNew = net;
    }
  }

  function recalcCgTotals(client) {
    const cg = client.capitalGains || (client.capitalGains = { stcg111A: 0, ltcg112A: 0, stcgOther: 0, ltcgOther: 0, bfStclSetOff: 0, rows: [] });
    let stcg111A = 0;
    let ltcg112A = 0;
    (cg.rows || []).forEach(r => {
      const sale = Math.max(0, Math.round(Number(r.saleVal) || 0));
      const cost = Math.max(0, Math.round(Number(r.cost) || 0));
      let effCost = cost;
      if (r.section === '112A' && r.fmv31Jan18 != null && Number(r.fmv31Jan18) > 0) {
        const fmv = Math.round(Number(r.fmv31Jan18) || 0);
        // Sec 55(2)(ac): cost = max(actualCost, min(FMV_31Jan18, saleConsideration))
        effCost = Math.max(cost, Math.min(fmv, sale));
      }
      r.indexedOrGrandfatheredCost = effCost;
      r.gain = sale - effCost;
      if (r.section === '111A') stcg111A += r.gain;
      else ltcg112A += r.gain;
    });
    cg.stcg111A = stcg111A;
    cg.ltcg112A = ltcg112A;
    cg.ltcg112AExemption = Math.min(Math.max(0, ltcg112A), 125000);
  }

  function syncCreditsFromChallans(client) {
    const cr = client.credits || (client.credits = { tdsSalary: 0, tdsOther: 0, tcs: 0, advanceTax: 0, selfAssessment: 0, challans: [] });
    let tdsSal = 0, tdsOth = 0, tcs = 0, adv = 0, sa = 0;
    (cr.challans || []).forEach(ch => {
      const amt = Math.max(0, Math.round(Number(ch.amount) || 0));
      const t = String(ch.type || '').toUpperCase();
      if (t.includes('192')) tdsSal += amt;
      else if (t.includes('TCS')) tcs += amt;
      else if (t.includes('ADV')) adv += amt;
      else if (t.includes('SELF') || t.includes('140A') || t.includes('300')) sa += amt;
      else tdsOth += amt;
    });
    cr.tdsSalary = tdsSal;
    cr.tdsOther = tdsOth;
    cr.tcs = tcs;
    cr.advanceTax = adv;
    cr.selfAssessment = sa;
  }

  function formatPanDisplay(pan) {
    const s = String(pan || '');
    if (!modState.maskPan || s.length !== 10) return s;
    return s.slice(0, 5) + '••••' + s.slice(9);
  }

  function buildUnifiedQueue(app) {
    const clients = app.getClients();
    const extras = app.getPracticeData().queueExtras || [];
    const liveRows = clients.map(c => {
      const comp = app.computeClient(c);
      const act = comp.active;
      const aisWarn = (c.aisLines || []).filter(l => l.status !== 'matched').length;
      const errCount = (c.schemaValidation && c.schemaValidation.errors || []).length;
      return {
        id: c.id,
        isInteractive: true,
        name: c.name,
        pan: c.pan,
        itr: c.itrForm,
        year: c.assessmentYear,
        framework: c.framework,
        lane: c.lane || 'needs_preparer',
        manager: c.manager,
        preparer: c.preparer,
        ais: aisWarn > 0 ? aisWarn + ' Mismatch' : 'Matched',
        aisWarn: aisWarn > 0,
        schemaWarns: errCount,
        taxDelta: act.isRefund ? app.fmtINR(act.refundAmount) + ' Refund' : app.fmtINR(act.payableAmount) + ' Payable',
        dueDate: c.dueDate,
        excTag: c.framework === 'ACT_2025' ? 'track_b' : (aisWarn > 0 ? 'ais_diff' : (errCount > 0 ? 'schema' : 'clean'))
      };
    });
    const extraRows = extras.map(q => ({
      id: q.id,
      isInteractive: false,
      name: q.name,
      pan: q.pan,
      itr: q.itr,
      year: q.year,
      framework: 'ACT_1961',
      lane: q.lane,
      manager: q.manager,
      preparer: q.preparer,
      ais: q.ais,
      aisWarn: q.ais !== 'Matched',
      schemaWarns: q.ais !== 'Matched' ? 1 : 0,
      taxDelta: q.taxDelta,
      dueDate: (q.itr === 'ITR-3' || q.itr === 'ITR-5') ? '2026-10-31' : '2026-07-31',
      excTag: q.ais !== 'Matched' ? 'ais_diff' : 'clean'
    }));
    return liveRows.concat(extraRows);
  }

  function mapSchemaErrorToField(er, client) {
    if (er.jumpField) return er.jumpField;
    const code = String(er.code || '');
    if (code.includes('BANK')) return 'bank.account';
    if (code.includes('HRA')) return 'salary.hraRent';
    if (code.includes('CG') || code.includes('AIS')) {
      const rows = (client.capitalGains && client.capitalGains.rows) || [];
      const idx = rows.findIndex(r => r.status === 'review');
      if (idx >= 0) return 'cg.' + idx + '.saleVal';
      if (rows.length > 0) return 'cg.0.saleVal';
      return er.jumpSection || 'capital-gains';
    }
    if (code.includes('TRACK-B')) return 'assessee.filingType';
    return er.jumpSection || 'assessee';
  }

  function syncDeductionsSummaryFields(c) {
    if (!c.deductions || !Array.isArray(c.deductions.items)) return;
    const getClaim = code => {
      const it = c.deductions.items.find(x => x.code === code);
      return it ? Math.min(it.claimed || 0, it.cap || 0) : 0;
    };
    c.deductions.c80 = getClaim('80C');
    c.deductions.ccd1b = getClaim('80CCD(1B)');
    c.deductions.d80 = getClaim('80D');
    c.deductions.tta80 = getClaim('80TTA');
  }

  /* ==================== 1. CONDITIONAL CONTINUOUS SHEET SECTIONS ==================== */

  /* --- 1A. HOUSE PROPERTY (section:house-property) --- */
  Modules.registerSection('house-property', function renderHousePropertySection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const reg = c.selectedRegime;
    const props = c.houseProperties || [];
    const comp = app.computeClient(c);
    const filterExc = app.getState().filterExceptions;

    const visibleProps = props.map((hp, i) => ({ hp, i }))
      .filter(({ hp }) => !filterExc || hp.status === 'review');

    container.innerHTML = `
      <div class="sec-card" data-head="house-property">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus['house-property'] || (props.length ? 'done' : 'pending'))}
            <div>
              <h2>Income from House Property (Sec 22–24)</h2>
              <div class="sec-sub">Let-out s.24(a)/(b) &amp; Self-occupied · Inline editable with s.115BAC New-regime tracking</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(comp.active.hpNet)}</span>
            <button type="button" class="btn sm pri" id="hp-add-btn">+ Add Property</button>
          </div>
        </div>

        <div class="kp">
          <div><span>Properties</span><b class="num">${props.length}</b></div>
          <div><span>Old Regime Net HP</span><b class="num">${app.fmtINR(comp.old.hpNet)}</b></div>
          <div><span>New Regime Net HP</span><b class="num">${app.fmtINR(comp.new.hpNet)}</b></div>
          <div><span>Active (${reg === 'old' ? 'Old' : 'New'})</span><b class="num">${app.fmtINR(comp.active.hpNet)}</b></div>
        </div>

        <div class="sec-body">
          ${reg === 'new' ? `
            <div class="callout amb">
              <b>New Regime (s.115BAC(2)(i)):</b> Interest u/s 24(b) on <b>Self-Occupied</b> property is disallowed (₹0), and House Property loss cannot be set off against Salary or other heads. Let-out properties remain computable.
            </div>
          ` : ''}

          ${visibleProps.length ? visibleProps.map(({ hp, i }) => {
            const isSO = hp.type === 'SELF_OCCUPIED';
            const nav = isSO ? 0 : Math.max(0, (hp.grossRent || 0) - (hp.municipalTax || 0));
            const std24a = isSO ? 0 : Math.round(nav * 0.30);
            const dimmed = isSO && reg === 'new';
            return `
              <div class="hp-card">
                <div class="hp-card-head">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
                    <span style="width:7px;height:7px;border-radius:2px;background:var(--h-hp);flex:none"></span>
                    <input class="sheet-in" style="max-width:300px;font-weight:600" data-hp-label="${i}" data-field="hp.${i}.label" value="${esc(hp.label)}" aria-label="Property label">
                    <span class="pill ${isSO ? (reg === 'new' ? 'muted' : '') : 'ok'}">${isSO ? 'Self-Occupied' : 'Let-Out'}</span>
                  </div>
                  <div class="num" style="font-size:12.5px">
                    <span class="muted">Active Net:</span> <b>${app.fmtINR(reg === 'old' ? hp.netOld : hp.netNew)}</b>
                  </div>
                </div>
                <div class="hp-meta-grid">
                  <div class="ag-cell">
                    <label>Occupancy Type</label>
                    <select class="sheet-in" data-hp-type="${i}" data-field="hp.${i}.type">
                      <option value="LET_OUT" ${!isSO ? 'selected' : ''}>Let-Out (Rented)</option>
                      <option value="SELF_OCCUPIED" ${isSO ? 'selected' : ''}>Self-Occupied</option>
                    </select>
                  </div>
                  <div class="ag-cell">
                    <label>Gross Annual Rent (₹)</label>
                    <input class="sheet-in num" type="number" min="0" step="1000" data-hp-field="grossRent" data-hp-idx="${i}" data-field="hp.${i}.grossRent" value="${hp.grossRent || 0}" ${isSO ? 'disabled' : ''}>
                  </div>
                  <div class="ag-cell">
                    <label>Municipal Tax Paid (₹)</label>
                    <input class="sheet-in num" type="number" min="0" step="500" data-hp-field="municipalTax" data-hp-idx="${i}" data-field="hp.${i}.municipalTax" value="${hp.municipalTax || 0}" ${isSO ? 'disabled' : ''}>
                  </div>
                </div>
                <table class="m-tbl">
                  <tbody>
                    <tr>
                      <td>Net Annual Value (GAV − Municipal Tax)</td>
                      <td class="sect">s.23(1)</td>
                      <td class="treat">Computed</td>
                      <td class="r num">${app.fmtNum(nav)}</td>
                    </tr>
                    <tr class="${isSO ? 'dim-row' : ''}">
                      <td>Less: Standard Deduction (30% of NAV)</td>
                      <td class="sect">s.24(a)</td>
                      <td class="treat">${isSO ? 'Nil for Self-Occupied' : '30% flat'}</td>
                      <td class="r num">${app.fmtNum(std24a)}</td>
                    </tr>
                    <tr class="${dimmed ? 'dim-row' : ''}">
                      <td>Less: Home Loan Interest u/s 24(b)</td>
                      <td class="sect">s.24(b)</td>
                      <td class="treat">${dimmed ? 'Disallowed u/s 115BAC(2)(i)' : (isSO ? 'Capped at ₹2,00,000' : 'Full interest allowed')}</td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="1000" data-hp-field="interest24b" data-hp-idx="${i}" data-field="hp.${i}.interest24b" value="${hp.interest24b || 0}"></td>
                    </tr>
                    <tr class="tot-row">
                      <td colspan="3">Net Income / (Loss) — ${reg === 'old' ? 'Old Regime' : 'New Regime (115BAC)'}</td>
                      <td class="r num">${app.fmtINR(reg === 'old' ? hp.netOld : hp.netNew)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            `;
          }).join('') : `
            <div class="callout">${filterExc ? 'No House Property items flagged for review.' : 'No properties recorded yet. Click <b>+ Add Property</b> above to add a let-out or self-occupied property.'}</div>
          `}
        </div>
      </div>
    `;

    const addBtn = container.querySelector('#hp-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        c.houseProperties = c.houseProperties || [];
        c.houseProperties.push({
          id: 'hp-' + (c.houseProperties.length + 1),
          label: 'Property #' + (c.houseProperties.length + 1) + ' (Self-Occupied)',
          type: 'SELF_OCCUPIED',
          grossRent: 0,
          municipalTax: 0,
          interest24b: 120000,
          netOld: -120000,
          netNew: 0,
          status: 'ok'
        });
        c.hasHP = true;
        c.applicability = c.applicability || {};
        c.applicability.houseProperty = true;
        c.sectionStatus['house-property'] = 'done';
        app.invalidateApproval(c, 'House Property added');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'House Property Added', 'Added property under Sec 22–24.');
        app.renderAll();
        app.toast('Added House Property row to return sheet.');
      });
    }

    container.querySelectorAll('[data-hp-label]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-hp-label'));
        props[idx].label = inp.value.trim() || ('Property #' + (idx + 1));
        app.invalidateApproval(c, 'House Property label edited');
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-hp-type]').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = Number(sel.getAttribute('data-hp-type'));
        props[idx].type = sel.value;
        if (sel.value === 'SELF_OCCUPIED') {
          props[idx].grossRent = 0;
          props[idx].municipalTax = 0;
        }
        recalcHpRow(props[idx]);
        app.invalidateApproval(c, 'House Property occupancy changed');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'HP Occupancy Edited', props[idx].label + ' set to ' + props[idx].type);
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-hp-field]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-hp-idx'));
        const field = inp.getAttribute('data-hp-field');
        props[idx][field] = Math.max(0, Math.round(Number(inp.value) || 0));
        recalcHpRow(props[idx]);
        app.invalidateApproval(c, 'House Property ' + field + ' edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'HP Edited', props[idx].label + ' ' + field + ' → ' + app.fmtINR(props[idx][field]));
        app.renderAll();
      });
    });
  });

  /* --- 1B. CAPITAL GAINS (section:capital-gains) --- */
  Modules.registerSection('capital-gains', function renderCapitalGainsSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const cg = c.capitalGains || (c.capitalGains = { stcg111A: 0, ltcg112A: 0, ltcg112AExemption: 0, bfStclSetOff: 0, rows: [] });
    const rows = cg.rows || [];
    const comp = app.computeClient(c).active;
    const exUsed = comp.ltcg112AEx;
    const exPct = Math.min(100, Math.round((exUsed / 125000) * 100));
    const filterExc = app.getState().filterExceptions;
    const visibleRows = rows.map((r, idx) => ({ r, idx })).filter(({ r }) => !filterExc || r.status === 'review');

    container.innerHTML = `
      <div class="sec-card" data-head="capital-gains">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus['capital-gains'] || (rows.some(r => r.status === 'review') ? 'review' : 'done'))}
            <div>
              <h2>Capital Gains — Equity, MF &amp; Grandfathering (111A / 112A)</h2>
              <div class="sec-sub">Zerodha &amp; CAMS CAS ledger · Sec 55(2)(ac) 31-Jan-2018 grandfathering · ₹1,25,000 exemption</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(comp.cgTotal)}</span>
            <button type="button" class="btn sm" id="cg-add-btn">+ Add Trade</button>
            <button type="button" class="btn sm pri" id="cg-ais-btn">Open AIS Dock</button>
          </div>
        </div>

        <div class="kp">
          <div><span>Net STCG u/s 111A (@20%)</span><b class="num">${app.fmtINR(comp.netStcg111A)}</b></div>
          <div><span>Gross LTCG u/s 112A</span><b class="num">${app.fmtINR(cg.ltcg112A || 0)}</b></div>
          <div><span>112A Exemption (₹1.25L)</span><b class="num" style="color:var(--ok)">${app.fmtINR(exUsed)}</b></div>
          <div><span>CG Tax (111A + 112A)</span><b class="num">${app.fmtINR(comp.cgTax111A + comp.cgTax112A)}</b></div>
        </div>

        <div class="sec-body">
          <div style="border:1px solid var(--line);border-radius:9px;padding:9px 12px;background:var(--soft)">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">
              <b style="font-size:12px">Sec 112A Annual Exemption Meter (₹1,25,000 cap)</b>
              <span class="muted num" style="font-size:11.5px">${app.fmtINR(exUsed)} / ₹1,25,000 utilized · Taxable LTCG @12.5%: <b>${app.fmtINR(comp.netLtcg112A)}</b></span>
            </div>
            <div class="meter ok"><i style="width:${exPct}%"></i></div>
          </div>

          <div class="m-tbl-wrap">
            <table class="m-tbl">
              <thead>
                <tr>
                  <th>Security &amp; Broker Source</th>
                  <th>Sec</th>
                  <th class="r">Sale Value (₹)</th>
                  <th class="r">Cost / Base (₹)</th>
                  <th class="r">Gain / (Loss)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${visibleRows.map(({ r, idx }) => {
                  const hasGf = r.section === '112A' && r.fmv31Jan18 != null;
                  const gfOpen = Boolean(modState.expandedCgRows[r.id]);
                  return `
                    <tr class="${r.status === 'review' ? 'flag-row' : ''}">
                      <td>
                        <div>
                          <b>${esc(r.asset)}</b>
                          ${hasGf ? `<button type="button" class="btn sm ghost" style="height:20px;padding:0 6px;margin-left:4px;font-size:10.5px" data-cg-gf-toggle="${esc(r.id)}">${gfOpen ? 'Hide 55(2)(ac) ▴' : 's.55(2)(ac) ▾'}</button>` : ''}
                        </div>
                        <div class="muted" style="font-size:11px">${esc(r.source)} · ${esc(r.period)} (${esc(r.buyDate)} → ${esc(r.sellDate)})</div>
                        ${r.flag ? `<div style="font-size:11px;color:var(--amb);margin-top:2px">${esc(r.flag)}</div>` : ''}
                      </td>
                      <td><span class="src"><i>${esc(r.section)}</i></span></td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="500" data-cg-sale="${idx}" data-field="cg.${idx}.saleVal" value="${r.saleVal}"></td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="500" data-cg-cost="${idx}" data-field="cg.${idx}.cost" value="${r.cost}"></td>
                      <td class="r num"><b>${app.fmtNum(r.gain)}</b></td>
                      <td>${app.statusIcon(r.status)}</td>
                    </tr>
                    ${hasGf && gfOpen ? `
                      <tr>
                        <td colspan="6" style="padding:0">
                          <div class="gf-inline">
                            <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;flex-wrap:wrap;gap:6px">
                              <b>Sec 55(2)(ac) Grandfathering Working — Acquired ${esc(r.buyDate)} (pre-31 Jan 2018)</b>
                              <span class="muted">Deemed Cost = max(Actual Cost, min(FMV 31-Jan-2018, Sale Value))</span>
                            </div>
                            <div class="gf-grid">
                              <div class="gf-cell"><span>1. Actual Cost</span><b class="num">${app.fmtINR(r.cost)}</b></div>
                              <div class="gf-cell">
                                <span>2. FMV on 31-Jan-2018 (₹)</span>
                                <input class="mini-in sheet-in num" style="width:100%;margin-top:3px" type="number" min="0" step="500" data-cg-fmv="${idx}" data-field="cg.${idx}.fmv31Jan18" value="${r.fmv31Jan18}">
                              </div>
                              <div class="gf-cell"><span>3. Sale Consideration</span><b class="num">${app.fmtINR(r.saleVal)}</b></div>
                              <div class="gf-cell" style="border-color:var(--ind100);background:var(--ind50)">
                                <span>Deemed Cost Used</span>
                                <b class="num" style="color:var(--ind2)">${app.fmtINR(r.indexedOrGrandfatheredCost)}</b>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ` : ''}
                  `;
                }).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:14px">No capital gains trades match filter.</td></tr>'}
              </tbody>
            </table>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--line);border-radius:9px;background:var(--paper)">
            <div style="font-size:12px">
              <b>Sec 74 Set-Off (STCL → 111A / 112A):</b>
              <span class="muted">Gross STCG ${app.fmtINR(cg.stcg111A || 0)} − BF STCL ${app.fmtINR(cg.bfStclSetOff || 0)} = Net STCG <b>${app.fmtINR(comp.netStcg111A)}</b></span>
            </div>
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--muted)">
              BF STCL Set-off (₹)
              <input class="mini-in sheet-in num" style="width:94px" type="number" min="0" step="1000" id="cg-bf-stcl" data-field="cg.bfStclSetOff" value="${cg.bfStclSetOff || 0}">
            </label>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-cg-gf-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cg-gf-toggle');
        modState.expandedCgRows[id] = !modState.expandedCgRows[id];
        renderCapitalGainsSection(container, app);
      });
    });

    container.querySelectorAll('[data-cg-sale]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-cg-sale'));
        rows[idx].saleVal = Math.max(0, Math.round(Number(inp.value) || 0));
        recalcCgTotals(c);
        app.invalidateApproval(c, 'Capital Gains sale value edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'CG Sale Edited', rows[idx].asset + ' sale value → ' + app.fmtINR(rows[idx].saleVal));
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-cg-cost]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-cg-cost'));
        rows[idx].cost = Math.max(0, Math.round(Number(inp.value) || 0));
        recalcCgTotals(c);
        app.invalidateApproval(c, 'Capital Gains cost edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'CG Cost Edited', rows[idx].asset + ' cost → ' + app.fmtINR(rows[idx].cost));
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-cg-fmv]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-cg-fmv'));
        rows[idx].fmv31Jan18 = Math.max(0, Math.round(Number(inp.value) || 0));
        recalcCgTotals(c);
        app.invalidateApproval(c, 'Sec 55(2)(ac) FMV edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Grandfathering FMV Edited', rows[idx].asset + ' 31-Jan-18 FMV → ' + app.fmtINR(rows[idx].fmv31Jan18));
        app.renderAll();
      });
    });

    const bfIn = container.querySelector('#cg-bf-stcl');
    if (bfIn) {
      bfIn.addEventListener('change', () => {
        cg.bfStclSetOff = Math.max(0, Math.round(Number(bfIn.value) || 0));
        app.invalidateApproval(c, 'BF STCL set-off edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Loss Set-off Edited', 'BF STCL set-off updated to ' + app.fmtINR(cg.bfStclSetOff));
        app.renderAll();
      });
    }

    container.querySelector('#cg-ais-btn').addEventListener('click', () => app.openDrawer('ais'));
    container.querySelector('#cg-add-btn').addEventListener('click', () => {
      c.capitalGains.rows.push({
        id: 'cg-' + (c.capitalGains.rows.length + 1),
        asset: 'Infosys Ltd (50 sh)',
        source: 'Zerodha',
        period: 'Long Term (>12m)',
        buyDate: '2023-05-10',
        sellDate: '2026-01-14',
        saleVal: 95000,
        cost: 65000,
        fmv31Jan18: null,
        indexedOrGrandfatheredCost: 65000,
        gain: 30000,
        section: '112A',
        status: 'ok'
      });
      recalcCgTotals(c);
      app.invalidateApproval(c, 'Capital Gains trade added');
      app.addAuditEvent(c.id, c.preparer, 'Preparer', 'CG Trade Added', 'Added Infosys Ltd LTCG 112A trade.');
      app.renderAll();
      app.toast('Added Capital Gains transaction.');
    });
  });

  /* --- 1C. BUSINESS & PGBP / TALLY ITR LINK SUMMARY (section:business) --- */
  Modules.registerSection('business', function renderBusinessSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const b = c.business || { enabled: false };

    if (!b.enabled) {
      container.innerHTML = `
        <div class="sec-card" data-head="business">
          <div class="sec-head">
            <div class="sec-head-left">
              ${app.statusIcon('pending')}
              <div>
                <h2>Business &amp; Profession (PGBP / 44AD / 44ADA)</h2>
                <div class="sec-sub">Hidden by default for pure salaried returns · Enable only if client has business receipts</div>
              </div>
            </div>
            <div class="sec-head-right">
              <button type="button" class="btn sm pri" id="biz-enable-btn">Enable 44AD / 44ADA Schedule</button>
            </div>
          </div>
        </div>
      `;
      container.querySelector('#biz-enable-btn').addEventListener('click', () => {
        c.business = {
          enabled: true,
          businessName: c.name + ' Advisory',
          natureCode: '16004 — Technical Consultancy',
          presumptive: true,
          presumptiveType: '44ADA',
          section44AB: false,
          turnover: 1800000,
          grossProfit: 1800000,
          netProfitBooks: 900000,
          addBacks43B_40a: 0,
          depreciationDiff: 0,
          taxableProfit: 900000,
          bsAssetsTotal: 0,
          bsLiabTotal: 0,
          tbRows: [],
          clauses3CD: []
        };
        c.hasBusiness = true;
        c.itrForm = 'ITR-4';
        c.sectionStatus.business = 'done';
        app.invalidateApproval(c, 'Business schedule enabled');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Business Enabled', 'Enabled Sec 44ADA presumptive schedule (ITR-4).');
        app.renderAll();
      });
      return;
    }

    const tbRows = b.tbRows || [];
    const bsMatch = (b.bsAssetsTotal || 0) === (b.bsLiabTotal || 0);
    const pendingClauses = (b.clauses3CD || []).filter(x => x.status !== 'ok').length;

    container.innerHTML = `
      <div class="sec-card" data-head="business">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus.business || 'done')}
            <div>
              <h2>${esc(b.businessName || 'Business & Profession (Schedule BP)')}</h2>
              <div class="sec-sub">${esc(b.natureCode || 'PGBP')} · ${b.presumptive ? 'Presumptive u/s 44AD / 44ADA' : 'Regular Books & Tax Audit u/s 44AB'}</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(b.taxableProfit)}</span>
            <button type="button" class="btn sm" id="biz-toggle-pres">${b.presumptive ? 'Switch to Regular Books' : 'Toggle 44AD (8%) / 44ADA'}</button>
            <button type="button" class="btn sm pri" id="biz-open-drawer">Open Full Tally / 3CD Drawer →</button>
          </div>
        </div>

        <div class="kp">
          <div><span>Gross Turnover</span><b class="num">${app.fmtINR(b.turnover)}</b></div>
          <div><span>Net Profit (Books)</span><b class="num">${app.fmtINR(b.netProfitBooks || b.taxableProfit)}</b></div>
          <div><span>43B(h)/40(a) − Dep Diff</span><b class="num">${app.fmtINR((b.addBacks43B_40a || 0) - (b.depreciationDiff || 0))}</b></div>
          <div><span>Taxable PGBP (Sch BP)</span><b class="num">${app.fmtINR(b.taxableProfit)}</b></div>
        </div>

        <div class="sec-body">
          <div class="m-tbl-wrap">
            <table class="m-tbl">
              <thead>
                <tr>
                  <th>Schedule BP Computation Bridge</th>
                  <th>Section / Clause</th>
                  <th>Source</th>
                  <th class="r">Amount (₹)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Gross Turnover / Receipts (Tied to GSTR-1)</td>
                  <td class="sect">s.28 / Trading</td>
                  <td><span class="src"><i>Tally</i><i>GSTR-1</i></span></td>
                  <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="10000" data-biz-field="turnover" data-field="biz.turnover" value="${b.turnover || 0}"></td>
                </tr>
                <tr class="${b.presumptive ? 'dim-row' : ''}">
                  <td>Net Profit as per Books (Tally P&amp;L)</td>
                  <td class="sect">Part A-P&amp;L</td>
                  <td><span class="src"><i>Tally</i></span></td>
                  <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="5000" data-biz-field="netProfitBooks" data-field="biz.netProfitBooks" value="${b.netProfitBooks || 0}" ${b.presumptive ? 'disabled' : ''}></td>
                </tr>
                <tr class="${b.presumptive ? 'dim-row' : 'flag-row'}">
                  <td>Add: Disallowances u/s 40(a)(ia) &amp; MSME s.43B(h)</td>
                  <td class="sect">40(a) / 43B(h)</td>
                  <td><span class="src"><i>3CD Cl.21/22</i></span></td>
                  <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="1000" data-biz-field="addBacks43B_40a" data-field="biz.addBacks43B_40a" value="${b.addBacks43B_40a || 0}" ${b.presumptive ? 'disabled' : ''}></td>
                </tr>
                <tr class="${b.presumptive ? 'dim-row' : ''}">
                  <td>Less: Excess IT Act Depreciation (s.32 vs Books)</td>
                  <td class="sect">s.32 / DPM</td>
                  <td><span class="src"><i>3CD Cl.18</i></span></td>
                  <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="1000" data-biz-field="depreciationDiff" data-field="biz.depreciationDiff" value="${b.depreciationDiff || 0}" ${b.presumptive ? 'disabled' : ''}></td>
                </tr>
                <tr class="tot-row">
                  <td colspan="3">Net Taxable Business Income ${b.presumptive ? '(Presumptive 44AD / 44ADA)' : '(Schedule BP)'}</td>
                  <td class="r num">${app.fmtINR(b.taxableProfit)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          ${tbRows.length ? `
            <div class="tb-mini-wrap">
              <div class="tb-mini-head">
                <span>TallyPrime Trial Balance → ITR-3 Link Summary</span>
                <div style="display:flex;align-items:center;gap:6px">
                  <span class="pill ${bsMatch ? 'ok' : 'bad'}">BS Tie-Out: ${app.fmtINR(b.bsAssetsTotal)}</span>
                  ${pendingClauses > 0 ? `<span class="pill amb">${pendingClauses} 3CD Clause Review</span>` : '<span class="pill ok">3CD Clean</span>'}
                </div>
              </div>
              <table class="m-tbl">
                <thead>
                  <tr><th>Tally Ledger</th><th class="r">Dr / Cr (₹)</th><th>ITR Link</th><th>Status</th></tr>
                </thead>
                <tbody>
                  ${tbRows.slice(0, 4).map(r => `
                    <tr class="${r.status === 'review' ? 'flag-row' : ''}">
                      <td><b>${esc(r.ledger)}</b> <span class="muted" style="font-size:11px">(${esc(r.group)})</span></td>
                      <td class="r num">${r.dr ? 'Dr ' + app.fmtNum(r.dr) : 'Cr ' + app.fmtNum(r.cr)}</td>
                      <td><span class="pill muted">${esc(r.itrLink)}</span></td>
                      <td>${app.statusIcon(r.status)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    container.querySelector('#biz-open-drawer').addEventListener('click', () => app.openDrawer('books'));
    container.querySelector('#biz-toggle-pres').addEventListener('click', () => {
      b.presumptive = !b.presumptive;
      if (b.presumptive) {
        b.taxableProfit = Math.round((b.turnover || 0) * 0.08);
        app.toast('Applied Presumptive 44AD (8% of turnover). Verify eligibility vs s.44AB.');
      } else {
        b.taxableProfit = Math.max(0, (b.netProfitBooks || 0) + (b.addBacks43B_40a || 0) - (b.depreciationDiff || 0));
      }
      app.invalidateApproval(c, 'Business presumptive mode toggled');
      app.addAuditEvent(c.id, c.preparer, 'Preparer', 'PGBP Mode Switched', b.presumptive ? 'Switched to Presumptive 44AD' : 'Switched to Regular Books');
      app.renderAll();
    });

    container.querySelectorAll('[data-biz-field]').forEach(inp => {
      inp.addEventListener('change', () => {
        const key = inp.getAttribute('data-biz-field');
        b[key] = Math.max(0, Math.round(Number(inp.value) || 0));
        if (b.presumptive) {
          b.taxableProfit = Math.round((b.turnover || 0) * 0.08);
        } else {
          b.taxableProfit = Math.max(0, (b.netProfitBooks || 0) + (b.addBacks43B_40a || 0) - (b.depreciationDiff || 0));
        }
        app.invalidateApproval(c, 'Business ' + key + ' edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Business Edited', key + ' → ' + app.fmtINR(b[key]));
        app.renderAll();
      });
    });
  });

  /* --- 1D. OTHER SOURCES (section:other-sources) --- */
  Modules.registerSection('other-sources', function renderOtherSourcesSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const os = c.otherSources || (c.otherSources = { items: [] });
    const items = os.items || [];
    const total = items.reduce((s, x) => s + Math.round(Number(x.amount) || 0), 0);
    const filterExc = app.getState().filterExceptions;
    const visible = items.map((it, idx) => ({ it, idx })).filter(({ it }) => !filterExc || it.status === 'review');

    container.innerHTML = `
      <div class="sec-card" data-head="other-sources">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus['other-sources'] || 'done')}
            <div>
              <h2>Income from Other Sources (Sec 56–59)</h2>
              <div class="sec-sub">Savings &amp; FD interest, dividends · Inline editable cells</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(total)}</span>
            <button type="button" class="btn sm pri" id="os-add-btn">+ Add Item</button>
          </div>
        </div>

        <table class="m-tbl">
          <thead>
            <tr>
              <th style="width:28px"></th>
              <th>Particulars</th>
              <th>Section</th>
              <th>Source</th>
              <th class="r">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${visible.map(({ it, idx }) => `
              <tr class="${it.status === 'review' ? 'flag-row' : ''}">
                <td><button type="button" class="st-btn" data-os-tog="${idx}" title="Toggle Verified">${app.statusIcon(it.status)}</button></td>
                <td><b>${esc(it.label)}</b></td>
                <td class="sect">${esc(it.section)}</td>
                <td><span class="src"><i>${esc(it.source)}</i></span></td>
                <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="500" data-os-amt="${idx}" data-field="os.${idx}.amount" value="${it.amount}"></td>
              </tr>
            `).join('') || '<tr><td colspan="5" class="muted" style="text-align:center;padding:12px">No Other Sources items match filter.</td></tr>'}
            <tr class="tot-row">
              <td colspan="4">Total Income from Other Sources</td>
              <td class="r num">${app.fmtINR(total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('[data-os-amt]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-os-amt'));
        items[idx].amount = Math.max(0, Math.round(Number(inp.value) || 0));
        app.invalidateApproval(c, 'Other Sources amount edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Other Sources Edited', items[idx].label + ' → ' + app.fmtINR(items[idx].amount));
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-os-tog]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-os-tog'));
        items[idx].status = items[idx].status === 'ok' ? 'review' : 'ok';
        app.invalidateApproval(c, 'Other Sources status toggled');
        app.renderAll();
      });
    });

    container.querySelector('#os-add-btn').addEventListener('click', () => {
      items.push({ id: 'os-' + Date.now(), label: 'IT Refund Interest u/s 244A', amount: 2400, section: '56(2)', source: '26AS', status: 'ok' });
      app.invalidateApproval(c, 'Added Other Sources line');
      app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Other Sources Added', 'Added IT Refund Interest u/s 244A (₹2,400).');
      app.renderAll();
      app.toast('Added Other Sources row.');
    });
  });

  /* --- 1E. EXEMPT & CLUBBING (section:exempt-clubbing) --- */
  Modules.registerSection('exempt-clubbing', function renderExemptClubbingSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const ec = c.exemptClubbing || (c.exemptClubbing = { exemptItems: [], clubbingItems: [] });
    const exItems = ec.exemptItems || [];
    const clItems = ec.clubbingItems || [];
    const exTot = exItems.reduce((s, x) => s + Math.round(Number(x.amount) || 0), 0);
    const clTot = clItems.reduce((s, x) => s + Math.round(Number(x.amount) || 0), 0);

    container.innerHTML = `
      <div class="sec-card" data-head="exempt-clubbing">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus['exempt-clubbing'] || 'done')}
            <div>
              <h2>Exempt Income (Schedule EI) &amp; Clubbing (Schedule SPI)</h2>
              <div class="sec-sub">Disclosure-only exemptions (s.10(11) PPF, agriculture) &amp; Sec 64 clubbing</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(exTot)} EI</span>
            <button type="button" class="btn sm" id="ec-add-club">+ Add Clubbing</button>
            <button type="button" class="btn sm pri" id="ec-add-ex">+ Add Exempt</button>
          </div>
        </div>

        <div class="sec-body">
          <div class="grid-2">
            <div class="card">
              <div class="ch"><span>Schedule EI — Exempt Disclosures</span><small class="num">${app.fmtINR(exTot)}</small></div>
              <table class="m-tbl">
                <tbody>
                  ${exItems.map((x, idx) => `
                    <tr>
                      <td>${esc(x.label)} <span class="sect">(${esc(x.section)})</span></td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="500" data-ex-amt="${idx}" data-field="exempt.${idx}.amount" value="${x.amount}"></td>
                    </tr>
                  `).join('') || '<tr><td colspan="2" class="muted">No exempt income disclosed.</td></tr>'}
                </tbody>
              </table>
            </div>

            <div class="card">
              <div class="ch"><span>Schedule SPI — Clubbing u/s 64</span><small class="num">${app.fmtINR(clTot)}</small></div>
              <table class="m-tbl">
                <tbody>
                  ${clItems.map((x, idx) => `
                    <tr>
                      <td>${esc(x.label)} <span class="sect">(${esc(x.section)})</span></td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="500" data-cl-amt="${idx}" data-field="clubbing.${idx}.amount" value="${x.amount}"></td>
                    </tr>
                  `).join('') || '<tr><td colspan="2" class="muted">No minor child (s.64(1A)) or spouse clubbing entries.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-ex-amt]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-ex-amt'));
        exItems[idx].amount = Math.max(0, Math.round(Number(inp.value) || 0));
        app.invalidateApproval(c, 'Schedule EI exempt income edited');
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-cl-amt]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-cl-amt'));
        clItems[idx].amount = Math.max(0, Math.round(Number(inp.value) || 0));
        app.invalidateApproval(c, 'Schedule SPI clubbing edited');
        app.renderAll();
      });
    });

    container.querySelector('#ec-add-ex').addEventListener('click', () => {
      exItems.push({ id: 'ex-' + Date.now(), label: 'Agricultural Income (Net)', amount: 4500, section: '10(1)', disclosureOnly: true, status: 'ok' });
      app.invalidateApproval(c, 'Added Schedule EI exempt item');
      app.renderAll();
      app.toast('Added Schedule EI exempt entry.');
    });

    container.querySelector('#ec-add-club').addEventListener('click', () => {
      clItems.push({ id: 'cl-' + Date.now(), label: 'Minor Child Bank Interest (net of ₹1,500 u/s 10(32))', amount: 3500, section: '64(1A)', status: 'ok' });
      app.invalidateApproval(c, 'Added Schedule SPI clubbing item');
      app.renderAll();
      app.toast('Added Schedule SPI clubbing entry.');
    });
  });

  /* --- 1F. CHAPTER VI-A DEDUCTIONS (section:deductions) --- */
  Modules.registerSection('deductions', function renderDeductionsSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const reg = c.selectedRegime;
    const items = (c.deductions && c.deductions.items) || [];
    const comp = app.computeClient(c);
    const filterExc = app.getState().filterExceptions;
    const visible = items.map((d, idx) => ({ d, idx })).filter(({ d }) => !filterExc || d.status === 'review');

    container.innerHTML = `
      <div class="sec-card" data-head="deductions">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus.deductions || 'done')}
            <div>
              <h2>Chapter VI-A Deductions (Sec 80C to 80U)</h2>
              <div class="sec-sub">Inline editable rows with statutory limit meters · 80CCD(2) stays active under New Regime</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(comp.active.viaTotal)}</span>
            <button type="button" class="btn sm" id="ded-add-80ccd2">+ Add 80CCD(2) Employer NPS</button>
          </div>
        </div>

        <div class="kp">
          <div><span>Claimed (Capped Gross)</span><b class="num">${app.fmtINR(items.reduce((s, d) => s + Math.min(d.claimed || 0, d.cap || 0), 0))}</b></div>
          <div><span>Allowed (Old Regime)</span><b class="num">${app.fmtINR(comp.old.viaTotal)}</b></div>
          <div><span>Allowed (New 115BAC)</span><b class="num">${app.fmtINR(comp.new.viaTotal)}</b></div>
          <div><span>Active (${reg === 'old' ? 'Old' : 'New'})</span><b class="num">${app.fmtINR(comp.active.viaTotal)}</b></div>
        </div>

        <div class="sec-body">
          ${reg === 'new' ? `
            <div class="callout amb">
              <b>New Regime Active (s.115BAC(2)):</b> 80C, 80CCD(1B), 80D, and 80TTA are dimmed and excluded. <b>80CCD(2) Employer NPS</b> remains active and deductible in both regimes.
            </div>
          ` : ''}

          <div class="m-tbl-wrap">
            <table class="m-tbl">
              <thead>
                <tr>
                  <th>Section &amp; Description</th>
                  <th style="width:100px">Limit</th>
                  <th class="r">Claimed (₹)</th>
                  <th class="r">Cap</th>
                  <th>New Reg.</th>
                  <th>St</th>
                </tr>
              </thead>
              <tbody>
                ${visible.map(({ d, idx }) => {
                  const eff = Math.min(d.claimed || 0, d.cap || 1);
                  const pct = Math.min(100, Math.round((eff / (d.cap || 1)) * 100));
                  const dimmed = reg === 'new' && !d.newAllowed;
                  return `
                    <tr class="${dimmed ? 'dim-row' : ''}">
                      <td>
                        <div><b>${esc(d.code)}</b> · ${esc(d.label)}</div>
                        <div class="muted" style="font-size:11px">Source: ${esc(d.source)}</div>
                      </td>
                      <td>
                        <div class="meter ${pct >= 100 ? 'ok' : ''}"><i style="width:${pct}%"></i></div>
                        <div class="muted num" style="font-size:10.5px;margin-top:3px">${pct}% of ${app.fmtINR(d.cap)}</div>
                      </td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="1000" data-ded-amt="${idx}" data-field="via.${esc(d.code)}" value="${d.claimed}"></td>
                      <td class="r num muted">${app.fmtNum(d.cap)}</td>
                      <td><span class="pill ${d.newAllowed ? 'ok' : 'muted'}">${d.newAllowed ? 'Active' : 'Disallowed'}</span></td>
                      <td>${app.statusIcon(d.status)}</td>
                    </tr>
                  `;
                }).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:12px">No Chapter VI-A items match filter.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-ded-amt]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.getAttribute('data-ded-amt'));
        items[idx].claimed = Math.max(0, Math.round(Number(inp.value) || 0));
        items[idx].status = 'ok';
        syncDeductionsSummaryFields(c);
        app.invalidateApproval(c, items[idx].code + ' deduction updated');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Deduction Updated', items[idx].code + ' claimed → ' + app.fmtINR(items[idx].claimed));
        app.renderAll();
      });
    });

    container.querySelector('#ded-add-80ccd2').addEventListener('click', () => {
      if (items.some(x => x.code === '80CCD(2)')) {
        app.focusField('via.80CCD(2)');
        app.toast('80CCD(2) row already active — focused on sheet.');
        return;
      }
      items.push({
        code: '80CCD(2)',
        label: 'Employer NPS Contribution (up to 14%/10%)',
        claimed: 48000,
        cap: 117600,
        oldAllowed: true,
        newAllowed: true,
        source: 'Form 16',
        status: 'ok'
      });
      syncDeductionsSummaryFields(c);
      app.invalidateApproval(c, 'Added 80CCD(2) Employer NPS');
      app.addAuditEvent(c.id, c.preparer, 'Preparer', '80CCD(2) Added', 'Added Employer NPS ₹48,000 (active in Old & New regimes).');
      app.renderAll();
      app.toast('Added 80CCD(2) Employer NPS — eligible in both Old & New regimes.');
    });
  });

  /* --- 1G. LOSSES — CYLA / BFLA / CFL (section:losses) --- */
  Modules.registerSection('losses', function renderLossesSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const reg = c.selectedRegime;
    const losses = c.losses || (c.losses = { broughtForward: [], currentYearSetOff: [] });
    const bf = losses.broughtForward || [];
    const cy = losses.currentYearSetOff || [];

    container.innerHTML = `
      <div class="sec-card" data-head="losses">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus.losses || 'done')}
            <div>
              <h2>Losses — Schedule CYLA, BFLA &amp; Carry Forward (Sec 70–74)</h2>
              <div class="sec-sub">Current-year inter-head set-off &amp; 8-year carry-forward register</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="pill ${reg === 'new' ? 'amb' : 'ok'}">${reg === 'old' ? 'Old Regime Rules' : 'New Regime (s.115BAC)'}</span>
          </div>
        </div>

        <div class="sec-body">
          <div class="grid-2">
            <div class="card">
              <div class="ch"><span>Schedule CYLA — Current Year Set-Off</span><small>${reg.toUpperCase()}</small></div>
              <table class="m-tbl">
                <thead><tr><th>Source Head</th><th>Against</th><th class="r">Set-Off (₹)</th></tr></thead>
                <tbody>
                  ${cy.map((x, i) => {
                    const disallowed = reg === 'new' && x.sourceHead.includes('Old');
                    return `
                      <tr class="${disallowed ? 'dim-row' : ''}">
                        <td><b>${esc(x.sourceHead)}</b><div class="muted" style="font-size:11px">${esc(x.note)}</div></td>
                        <td>${esc(x.againstHead)} (${esc(x.section)})</td>
                        <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="1000" data-cy-idx="${i}" data-field="losses.cy.${i}" value="${disallowed ? 0 : x.amount}" ${disallowed ? 'disabled' : ''}></td>
                      </tr>
                    `;
                  }).join('') || '<tr><td colspan="3" class="muted">No current-year head losses.</td></tr>'}
                </tbody>
              </table>
            </div>

            <div class="card">
              <div class="ch"><span>Schedule BFLA / CFL — Brought Forward</span><small>${bf.length} origin(s)</small></div>
              <table class="m-tbl">
                <thead><tr><th>Origin &amp; Head</th><th class="r">Set-Off (₹)</th><th class="r">Carry Fwd</th><th>Expiry</th></tr></thead>
                <tbody>
                  ${bf.map((x, i) => `
                    <tr>
                      <td><b>${esc(x.ay)}</b><div class="muted" style="font-size:11px">${esc(x.head)}</div></td>
                      <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="1000" data-bf-idx="${i}" data-field="losses.bf.${i}" value="${x.setOff || 0}"></td>
                      <td class="r num">${app.fmtINR(x.carryForward || 0)}</td>
                      <td><span class="pill muted">${esc(x.expiryAy)}</span></td>
                    </tr>
                  `).join('') || '<tr><td colspan="4" class="muted">No brought-forward losses on record.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-cy-idx]').forEach(inp => {
      inp.addEventListener('change', () => {
        const i = Number(inp.getAttribute('data-cy-idx'));
        cy[i].amount = Math.max(0, Math.round(Number(inp.value) || 0));
        app.invalidateApproval(c, 'CYLA loss set-off edited');
        app.renderAll();
      });
    });

    container.querySelectorAll('[data-bf-idx]').forEach(inp => {
      inp.addEventListener('change', () => {
        const i = Number(inp.getAttribute('data-bf-idx'));
        const val = Math.max(0, Math.min(bf[i].original || 0, Math.round(Number(inp.value) || 0)));
        bf[i].setOff = val;
        bf[i].carryForward = Math.max(0, (bf[i].original || 0) - val);
        app.invalidateApproval(c, 'BFLA brought-forward loss set-off edited');
        app.renderAll();
      });
    });
  });

  /* --- 1H. TAXES PAID & CREDITS (section:taxes-credits) --- */
  Modules.registerSection('taxes-credits', function renderTaxesCreditsSection(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const cr = c.credits || (c.credits = { challans: [] });
    const comp = app.computeClient(c).active;

    container.innerHTML = `
      <div class="sec-card" data-head="taxes-credits">
        <div class="sec-head">
          <div class="sec-head-left">
            ${app.statusIcon(c.sectionStatus['taxes-credits'] || 'done')}
            <div>
              <h2>Taxes Paid — TDS 16/16A/26AS &amp; Challan 280 Credits</h2>
              <div class="sec-sub">Inline editable credits · Updates Balance Payable / Refund and SHA-256 hash live</div>
            </div>
          </div>
          <div class="sec-head-right">
            <span class="sec-total-chip num">${app.fmtINR(comp.totalCredits)}</span>
            <button type="button" class="btn sm" id="tc-explain-btn">Open Explain Waterfall</button>
            <button type="button" class="btn sm pri" id="tc-add-btn">+ Add Challan 280</button>
          </div>
        </div>

        <div class="kp">
          <div><span>TDS on Salary (192)</span><b class="num">${app.fmtINR(cr.tdsSalary || 0)}</b></div>
          <div><span>TDS Other (194/194A/C)</span><b class="num">${app.fmtINR(cr.tdsOther || 0)}</b></div>
          <div><span>Advance &amp; Self-Asmt Tax</span><b class="num">${app.fmtINR((cr.advanceTax || 0) + (cr.selfAssessment || 0))}</b></div>
          <div><span>Total Tax Credits</span><b class="num">${app.fmtINR(comp.totalCredits)}</b></div>
        </div>

        <table class="m-tbl">
          <thead>
            <tr>
              <th>Type</th>
              <th>Deductor / Bank</th>
              <th>BSR Code</th>
              <th>Date</th>
              <th class="r">Amount (₹)</th>
              <th>26AS</th>
            </tr>
          </thead>
          <tbody>
            ${(cr.challans || []).map((ch, i) => `
              <tr>
                <td><b>${esc(ch.type)}</b></td>
                <td>${esc(ch.deductor)}</td>
                <td class="mono muted">${esc(ch.bsr)}</td>
                <td class="muted">${esc(ch.date)}</td>
                <td class="r"><input class="amt-in sheet-in num" type="number" min="0" step="500" data-ch-amt="${i}" data-field="credits.${i}.amount" value="${ch.amount}"></td>
                <td>${app.statusIcon(ch.status)}</td>
              </tr>
            `).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:12px">No TDS or Challan 280 entries recorded.</td></tr>'}
            <tr class="tot-row">
              <td colspan="4">Total Tax Credits Claimed</td>
              <td class="r num">${app.fmtINR(comp.totalCredits)}</td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    container.querySelector('#tc-explain-btn').addEventListener('click', () => app.openDrawer('explain'));

    container.querySelectorAll('[data-ch-amt]').forEach(inp => {
      inp.addEventListener('change', () => {
        const i = Number(inp.getAttribute('data-ch-amt'));
        cr.challans[i].amount = Math.max(0, Math.round(Number(inp.value) || 0));
        syncCreditsFromChallans(c);
        app.invalidateApproval(c, 'Tax credit challan edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Tax Credit Edited', cr.challans[i].type + ' → ' + app.fmtINR(cr.challans[i].amount));
        app.renderAll();
      });
    });

    container.querySelector('#tc-add-btn').addEventListener('click', () => {
      const due = Math.max(0, comp.payableAmount || 5000);
      cr.challans = cr.challans || [];
      cr.challans.push({
        id: 'ch-' + Date.now(),
        type: 'Self-Asmt 300',
        deductor: 'HDFC Bank (Challan 280)',
        bsr: '0510002',
        date: '2026-07-24',
        amount: due,
        status: 'ok'
      });
      syncCreditsFromChallans(c);
      app.invalidateApproval(c, 'Added Challan 280');
      app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Challan 280 Added', 'Added Self-Assessment Challan 280 for ' + app.fmtINR(due));
      app.renderAll();
      app.toast('Added Self-Assessment Challan 280 (' + app.fmtINR(due) + ').');
    });
  });

  /* ==================== 2. 1-CLICK CONTEXTUAL DRAWERS ==================== */

  /* --- 2A. 214-CLIENT SEASON QUEUE DRAWER (drawer:queue) --- */
  Modules.registerDrawer('queue', function renderQueueDrawer(container, app) {
    const pd = app.getPracticeData();
    const esc = app.esc;
    const allRows = buildUnifiedQueue(app);

    const filtered = allRows.filter(r => {
      if (modState.queueLane !== 'all' && r.lane !== modState.queueLane) return false;
      if (modState.queueForm !== 'all' && r.itr !== modState.queueForm) return false;
      if (modState.queueManager !== 'all' && r.manager !== modState.queueManager) return false;
      if (modState.queueExcFilter !== 'all' && r.excTag !== modState.queueExcFilter) return false;
      if (modState.queueSearch.trim()) {
        const q = modState.queueSearch.trim().toLowerCase();
        const hay = (r.name + ' ' + r.pan + ' ' + r.itr + ' ' + r.preparer + ' ' + r.ais).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const laneLabels = {
      ready_to_review: 'Ready to Review',
      needs_preparer: 'Needs Preparer',
      waiting_client: 'Waiting on Client',
      with_reviewer: 'With Reviewer',
      filed: 'Filed & Verified'
    };
    const laneColors = { ind: 'var(--ind)', amb: '#d97706', muted: '#94a3b8', ok: 'var(--ok)' };
    const totalSeason = pd.lanes.reduce((s, l) => s + l.count, 0);

    container.innerHTML = `
      <div class="mod-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="muted" style="font-size:12px">${esc(pd.firmName)} · ${esc(pd.seasonLabel)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn sm" id="pq-mask-btn">${modState.maskPan ? 'Reveal PANs (R15)' : 'Mask PANs (R15)'}</button>
            <button type="button" class="btn sm" id="pq-new-client-btn">+ Quick Create Return</button>
            <button type="button" class="btn sm pri" id="pq-batch-pull-btn">Batch AIS / 26AS Pull</button>
          </div>
        </div>

        <div class="season-band">
          <div class="sb-kpi"><b>${pd.daysToDueDate}d</b><span>to 31 Jul due date</span></div>
          <div class="sb-kpi"><b>48 / ${totalSeason}</b><span>filed (22.4%)</span></div>
          <div class="season-seg">
            <i style="width:22.4%;background:#10b981" title="Filed: 48"></i>
            <i style="width:13.6%;background:#818cf8" title="With Reviewer: 29"></i>
            <i style="width:15.9%;background:#6366f1" title="Ready to Review: 34"></i>
            <i style="width:29.0%;background:#f59e0b" title="Needs Preparer: 62"></i>
            <i style="width:19.1%;background:#64748b" title="Waiting on Client: 41"></i>
          </div>
          <span class="pill" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.22)">ERI Auto-Fetch Off (R11)</span>
        </div>

        <div class="lane-grid">
          ${pd.lanes.map(l => {
            const pct = Math.round((l.count / totalSeason) * 100);
            const active = modState.queueLane === l.id;
            return `
              <button type="button" class="lane-card ${active ? 'on' : ''}" data-lane="${esc(l.id)}">
                <span>${esc(l.label)}</span>
                <b class="num">${l.count}</b>
                <div class="lane-bar"><i style="width:${pct}%;background:${laneColors[l.color] || 'var(--ind)'}"></i></div>
              </button>
            `;
          }).join('')}
        </div>

        <div class="exc-grid">
          <button type="button" class="exc-card ${modState.queueExcFilter === 'ais_diff' ? 'on' : ''}" data-exc="ais_diff">
            <b>AIS / SFT-17 Variances</b>
            <small>AIS vs Broker / 26AS diffs</small>
          </button>
          <button type="button" class="exc-card ${modState.queueExcFilter === 'schema' ? 'on' : ''}" data-exc="schema">
            <b>HRA / Schema Warnings</b>
            <small>Receipts or bank pending</small>
          </button>
          <button type="button" class="exc-card ${modState.queueExcFilter === 'track_b' ? 'on' : ''}" data-exc="track_b" style="border-left-color:var(--h-biz)">
            <b>Track B — Act 2025 (R3)</b>
            <small>Isolated TY 2026-27 drafts</small>
          </button>
          <button type="button" class="exc-card ${modState.queueExcFilter === 'all' && modState.queueLane === 'all' ? 'on' : ''}" data-exc="reset" style="border-left-color:var(--ind)">
            <b>Show All (${allRows.length} loaded)</b>
            <small>Reset lane &amp; filters</small>
          </button>
        </div>

        <div class="filter-bar">
          <input id="pq-search" class="input" style="flex:1;min-width:160px" type="text" placeholder="Filter client, PAN, preparer, AIS…" value="${esc(modState.queueSearch)}">
          <select id="pq-form" class="select" aria-label="Filter by ITR form">
            <option value="all" ${modState.queueForm === 'all' ? 'selected' : ''}>All ITRs</option>
            <option value="ITR-1" ${modState.queueForm === 'ITR-1' ? 'selected' : ''}>ITR-1</option>
            <option value="ITR-2" ${modState.queueForm === 'ITR-2' ? 'selected' : ''}>ITR-2</option>
            <option value="ITR-3" ${modState.queueForm === 'ITR-3' ? 'selected' : ''}>ITR-3</option>
            <option value="ITR-4" ${modState.queueForm === 'ITR-4' ? 'selected' : ''}>ITR-4</option>
            <option value="ITR-5" ${modState.queueForm === 'ITR-5' ? 'selected' : ''}>ITR-5</option>
          </select>
          <select id="pq-mgr" class="select" aria-label="Filter by Manager">
            <option value="all" ${modState.queueManager === 'all' ? 'selected' : ''}>All Managers</option>
            <option value="A. Kapoor" ${modState.queueManager === 'A. Kapoor' ? 'selected' : ''}>CA A. Kapoor</option>
            <option value="S. Kulkarni" ${modState.queueManager === 'S. Kulkarni' ? 'selected' : ''}>CA S. Kulkarni</option>
          </select>
          <button type="button" class="btn sm" id="pq-bulk-tick">Tick Matches (${modState.selectedQueueIds.size})</button>
        </div>

        <div class="card">
          <div class="ch">
            <span>Firm Return Register</span>
            <small>${filtered.length} shown · Click any live client to load Single Sheet in 1 click</small>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:28px"><input type="checkbox" id="pq-check-all" aria-label="Select all"></th>
                <th>Client &amp; PAN</th>
                <th>Form &amp; Statute</th>
                <th>Stage</th>
                <th>AIS / 26AS</th>
                <th class="r">Position</th>
                <th class="r">Open</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map(r => {
                const checked = modState.selectedQueueIds.has(r.id);
                const aisPill = r.aisWarn ? 'amb' : 'ok';
                const lanePill = r.lane === 'filed' ? 'ok' : (r.lane === 'needs_preparer' ? 'amb' : (r.lane === 'with_reviewer' ? '' : 'muted'));
                return `
                  <tr class="${r.isInteractive ? 'q-row-click' : ''}" ${r.isInteractive ? `data-open-client="${esc(r.id)}"` : ''}>
                    <td><input type="checkbox" class="pq-row-chk" data-qid="${esc(r.id)}" ${checked ? 'checked' : ''} aria-label="Select ${esc(r.name)}"></td>
                    <td>
                      <div><b>${esc(r.name)}</b> ${r.isInteractive ? '<span class="pill" style="font-size:10px">Live</span>' : ''}</div>
                      <div class="mono muted">${esc(formatPanDisplay(r.pan))}</div>
                    </td>
                    <td>
                      <div><b>${esc(r.itr)}</b> · ${esc(r.year)}</div>
                      <div class="muted" style="font-size:11px">${r.framework === 'ACT_2025' ? 'Act 2025 (Track B)' : 'Act 1961'}</div>
                    </td>
                    <td><span class="pill ${lanePill}">${esc(laneLabels[r.lane] || r.lane)}</span></td>
                    <td><span class="pill ${aisPill}">${esc(r.ais)}</span></td>
                    <td class="r num"><b>${esc(r.taxDelta)}</b></td>
                    <td class="r">
                      ${r.isInteractive
                        ? `<button type="button" class="btn sm pri" data-open-client="${esc(r.id)}">Load →</button>`
                        : `<button type="button" class="btn sm" data-preview-extra="${esc(r.name)}">Summary</button>`}
                    </td>
                  </tr>
                `;
              }).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:16px">No returns match active filters.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-lane]').forEach(b => {
      b.addEventListener('click', () => {
        const l = b.getAttribute('data-lane');
        modState.queueLane = modState.queueLane === l ? 'all' : l;
        renderQueueDrawer(container, app);
      });
    });

    container.querySelectorAll('[data-exc]').forEach(b => {
      b.addEventListener('click', () => {
        const ex = b.getAttribute('data-exc');
        if (ex === 'reset') {
          modState.queueExcFilter = 'all';
          modState.queueLane = 'all';
          modState.queueForm = 'all';
          modState.queueManager = 'all';
          modState.queueSearch = '';
        } else {
          modState.queueExcFilter = modState.queueExcFilter === ex ? 'all' : ex;
        }
        renderQueueDrawer(container, app);
      });
    });

    const srch = container.querySelector('#pq-search');
    srch.addEventListener('input', () => {
      modState.queueSearch = srch.value;
      renderQueueDrawer(container, app);
      const nextSrch = container.querySelector('#pq-search');
      if (nextSrch) { nextSrch.focus(); nextSrch.setSelectionRange(nextSrch.value.length, nextSrch.value.length); }
    });
    container.querySelector('#pq-form').addEventListener('change', e => { modState.queueForm = e.target.value; renderQueueDrawer(container, app); });
    container.querySelector('#pq-mgr').addEventListener('change', e => { modState.queueManager = e.target.value; renderQueueDrawer(container, app); });

    container.querySelector('#pq-mask-btn').addEventListener('click', () => {
      modState.maskPan = !modState.maskPan;
      renderQueueDrawer(container, app);
      app.toast(modState.maskPan ? 'PANs masked per R15 baseline privacy.' : 'Full PANs revealed for authorised session.');
    });

    container.querySelectorAll('.pq-row-chk').forEach(chk => {
      chk.addEventListener('click', e => e.stopPropagation());
      chk.addEventListener('change', () => {
        const id = chk.getAttribute('data-qid');
        if (chk.checked) modState.selectedQueueIds.add(id);
        else modState.selectedQueueIds.delete(id);
        renderQueueDrawer(container, app);
      });
    });

    container.querySelector('#pq-check-all').addEventListener('change', e => {
      if (e.target.checked) filtered.forEach(r => modState.selectedQueueIds.add(r.id));
      else modState.selectedQueueIds.clear();
      renderQueueDrawer(container, app);
    });

    container.querySelector('#pq-bulk-tick').addEventListener('click', () => {
      let ticked = 0;
      app.getClients().forEach(c => {
        if (!modState.selectedQueueIds.has(c.id)) return;
        (c.aisLines || []).forEach(l => {
          if (l.aisVal === l.docVal && l.status !== 'matched') { l.status = 'matched'; l.action = 'Accepted'; ticked++; }
        });
      });
      app.toast('Bulk-ticked exact AIS matches across selected returns (' + ticked + ' updated; variances preserved).');
      renderQueueDrawer(container, app);
    });

    container.querySelector('#pq-batch-pull-btn').addEventListener('click', () => {
      app.openModal('Batch AIS / 26AS JSON Import (R11 File-Based)', `
        <div class="callout amb" style="margin-bottom:10px">
          <b>R11 / R14 Filing Safety:</b> Direct portal ERI auto-pull is disabled until Type-2 authorisation is active. Upload downloaded AIS/26AS JSON files here.
        </div>
        <div class="card">
          <div class="cb">
            <b>Ready to reconcile ${modState.selectedQueueIds.size} selected return(s)</b>
            <p class="muted" style="margin:6px 0 10px">Matches TAN, section, amount, and date without overwriting entered schedules (R12).</p>
            <button type="button" class="btn pri" id="pq-sim-import">Run Batch AIS/26AS Reconciliation</button>
          </div>
        </div>
      `);
      document.getElementById('pq-sim-import').onclick = () => {
        app.closeModal();
        app.toast('Batch AIS/26AS comparison refreshed for ' + modState.selectedQueueIds.size + ' client(s).');
      };
    });

    container.querySelector('#pq-new-client-btn').addEventListener('click', () => {
      app.openModal('Quick Create Return (Single Screen)', `
        <div class="grid-2" style="margin-bottom:10px">
          <div class="field"><label>Assessee Full Name</label><input id="nc-name" class="input" value="Arjun Malhotra"></div>
          <div class="field"><label>PAN (10 chars)</label><input id="nc-pan" class="input mono" value="BLRPM6218K"></div>
          <div class="field"><label>Framework &amp; Period (R3)</label>
            <select id="nc-fw" class="select">
              <option value="ACT_1961">AY 2026-27 · Income-tax Act, 1961</option>
              <option value="ACT_2025">TY 2026-27 · Income-tax Act, 2025 (Track B)</option>
            </select>
          </div>
          <div class="field"><label>ITR Form &amp; Primary Head</label>
            <select id="nc-itr" class="select">
              <option value="ITR-1">ITR-1 (Salary + OS)</option>
              <option value="ITR-2">ITR-2 (Capital Gains / Dual HP)</option>
              <option value="ITR-3">ITR-3 (Business &amp; 44AB Audit)</option>
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn" id="nc-cancel">Cancel</button>
          <button type="button" class="btn pri" id="nc-create">Create &amp; Open Sheet</button>
        </div>
      `);
      document.getElementById('nc-cancel').onclick = app.closeModal;
      document.getElementById('nc-create').onclick = () => {
        const nm = (document.getElementById('nc-name').value || 'New Assessee').trim();
        const pan = (document.getElementById('nc-pan').value || 'ABCDE9999Z').trim().toUpperCase();
        const fw = document.getElementById('nc-fw').value;
        const itr = document.getElementById('nc-itr').value;
        const id = 'cl-' + Date.now();
        const initials = nm.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'NA';
        const isBiz = itr === 'ITR-3';
        const isCg = itr === 'ITR-2';
        app.getClients().push({
          id, initials, name: nm, fullName: nm, pan, dob: '1990-01-01', aadhaarLinked: true,
          residentialStatus: 'Resident & Ordinarily Resident (ROR)',
          filingType: 'Original u/s 139(1)',
          assessmentYear: fw === 'ACT_2025' ? 'TY 2026-27' : 'AY 2026-27',
          previousYear: fw === 'ACT_2025' ? 'FY 2026-27' : 'FY 2025-26',
          framework: fw, itrForm: itr, status: 'Preparing', lane: 'needs_preparer',
          selectedRegime: 'new', manager: 'A. Kapoor', preparer: 'Priya Raman', dueDate: '2026-07-31',
          hasSalary: !isBiz, hasHP: false, hasCG: isCg, hasBusiness: isBiz, hasOtherSources: true, hasExemptClubbing: false, hasDeductions: true, hasLosses: false,
          applicability: { salary: !isBiz, houseProperty: false, capitalGains: isCg, business: isBiz, otherSources: true, exemptClubbing: false, deductions: true, losses: false },
          enabledHeads: [isBiz ? 'business' : 'salary', 'other-sources', 'deductions'], activeEmployerIndex: 0,
          sectionStatus: { assessee: 'pending', filing: 'done', salary: isBiz ? 'na' : 'pending', 'house-property': 'na', 'capital-gains': isCg ? 'pending' : 'na', business: isBiz ? 'pending' : 'na', 'other-sources': 'pending', 'exempt-clubbing': 'na', deductions: 'pending', losses: 'na', 'taxes-credits': 'pending', 'tax-waterfall': 'pending', reconcile: 'pending', books: 'na', portal: 'pending', review: 'pending' },
          employers: isBiz ? [] : [{
            id: 'emp-new', name: 'Primary Employer', tan: 'MUMN00011A', category: 'PRIVATE', period: '01 Apr 2025 – 31 Mar 2026',
            employerTdsRegime: 'new', employerReportedGross: 1200000, employerReportedHraExempt: 0, employerReportedTaxable: 1125000, employerTdsDeducted: 65000,
            components: [{ id: 'basic', label: 'Basic salary', amount: 1200000, section: '17(1)', treatmentOld: 'Taxable', treatmentNew: 'Taxable', sources: ['Manual'], status: 'review', editable: true }],
            professionalTax: { amount: 2500, section: '16(iii)', status: 'ok', source: 'Manual' },
            hraFacts: { rentPaidAnnual: 0, monthlyRent: 0, city: 'Mumbai', cityClass: 'METRO', monthsCovered: 0, totalMonths: 12, landlordPan: '', ownsResidence: true }
          }],
          salaryEvidence: [], houseProperties: [], capitalGains: { stcg111A: 0, ltcg112A: 0, stcgOther: 0, ltcgOther: 0, rows: [] },
          business: { enabled: isBiz, businessName: nm + ' Enterprises', natureCode: '09004 — Trade', turnover: 0, netProfitBooks: 0, taxableProfit: 0, presumptive: false, section44AB: false, tbRows: [], clauses3CD: [] },
          otherSources: { items: [{ id: 'os-n1', label: 'Savings bank interest', amount: 12000, section: '56(2)', source: 'Manual', status: 'review' }] },
          exemptClubbing: { exemptItems: [], clubbingItems: [] },
          deductions: { items: [{ code: '80C', label: 'PPF / ELSS', claimed: 0, cap: 150000, oldAllowed: true, newAllowed: false, source: 'Manual', status: 'wait' }] },
          losses: { broughtForward: [], currentYearSetOff: [] },
          credits: { tdsSalary: isBiz ? 0 : 65000, tdsOther: 0, tcs: 0, advanceTax: 0, selfAssessment: 0, challans: isBiz ? [] : [{ id: 'ch-n1', type: 'TDS 192', deductor: 'Primary Employer', bsr: '—', date: '31 Mar 2026', amount: 65000, status: 'ok' }] },
          interest: { a234: 0, b234: 0, c234: 0, f234: 0 },
          aisLines: [], bankVerification: { account: 'Pending verification', ifsc: '', validated: false, evcReady: false },
          schemaValidation: { formVersion: itr + ' Schema v1.0', errors: [{ id: 'ne-1', severity: 'warn', code: 'BANK-01', field: 'Refund.BankAccountDtls', path: '$.ITR.Refund.BankAccountDtls', message: 'Add & validate refund bank account.', jumpSection: 'assessee', jumpField: 'bank.account' }] },
          signoff: { preparerSigned: false, reviewerSigned: false, approvedHash: null, payloadHash: 'sha256:new-draft', previousHash: null },
          notes: [], auditTrail: [{ time: 'Now', actor: 'Priya Raman', action: 'Client Created', detail: 'Created ' + nm + ' (' + formatPanDisplay(pan) + ') directly onto single sheet.' }]
        });
        app.closeModal();
        app.selectClient(id);
        app.toast('Created ' + nm + ' and loaded Single Sheet.');
      };
    });

    container.querySelectorAll('[data-open-client]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        app.selectClient(el.getAttribute('data-open-client'));
      });
    });

    container.querySelectorAll('[data-preview-extra]').forEach(b => {
      b.addEventListener('click', () => {
        app.toast('Summary queue item (' + b.getAttribute('data-preview-extra') + ') — click A. Kumar, Meera Deshmukh, Suresh Traders, or Rohan Iyer for full live sheet.');
      });
    });
  });

  /* --- 2B. SPLIT-CANVAS AIS / 26AS / FORM 16 EVIDENCE DOCK (drawer:ais) --- */
  Modules.registerDrawer('ais', function renderAisSplitDock(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const lines = c.aisLines || [];
    const matchedCnt = lines.filter(l => l.status === 'matched').length;
    const mismatchCnt = lines.filter(l => l.status !== 'matched').length;
    const docs = c.salaryEvidence || [];
    const activeDoc = docs.find(d => d.id === modState.aisSelectedDocId) || docs[0];
    const emp = (c.employers || [])[c.activeEmployerIndex || 0];

    container.innerHTML = `
      <div class="mod-stack">
        <div class="callout ${mismatchCnt ? 'amb' : 'ok'}" style="padding:8px 10px;font-size:11.5px">
          <b>4-Source AIS / TIS / 26AS Dock (R12):</b>
          ${mismatchCnt ? `${mismatchCnt} variance(s) open. Accept or Override beside the sheet — values update live.` : `All ${matchedCnt}/${lines.length} AIS lines match entered schedules.`}
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <button type="button" class="btn sm" disabled title="R11: Direct ERI auto-pull disabled">Auto-Pull (ERI Off)</button>
          <button type="button" class="btn sm pri" id="sd-accept-all">Accept All Matches</button>
        </div>

        ${lines.map(l => {
          const delta = (l.aisVal || 0) - (l.booksVal || 0);
          const isMismatch = l.status === 'mismatch';
          const isDisputed = l.status === 'disputed';
          const ovOpen = modState.aisOverrideId === l.id;
          const stPill = l.status === 'matched' ? 'ok' : (isDisputed ? 'bad' : 'amb');
          return `
            <div class="ais-dock-card ${isMismatch ? 'mismatch' : (isDisputed ? 'disputed' : '')}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
                <div style="min-width:0">
                  <b style="font-size:12px;display:block">${esc(l.category)}</b>
                  <span class="muted" style="font-size:11px">${esc(l.sourceName)}</span>
                </div>
                <span class="pill ${stPill}">${esc(l.action || l.status)}</span>
              </div>

              <div class="ais-4col">
                <div><span>AIS</span><b class="num">${app.fmtNum(l.aisVal)}</b></div>
                <div><span>TIS</span><b class="num">${app.fmtNum(l.tisVal)}</b></div>
                <div><span>26AS</span><b class="num">${l.f26asVal ? app.fmtNum(l.f26asVal) : '—'}</b></div>
                <div><span>Sheet</span><b class="num" style="color:${delta !== 0 ? 'var(--amb)' : 'var(--ok)'}">${app.fmtNum(l.booksVal)}</b></div>
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
                <span class="num" style="font-size:11px;color:${delta !== 0 ? 'var(--amb)' : 'var(--muted)'}">
                  Delta: <b>${delta === 0 ? '₹0' : (delta > 0 ? '+' : '') + app.fmtINR(delta)}</b>
                </span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="btn sm ${l.status === 'mismatch' ? 'pri' : ''}" data-ais-act="accept" data-ais-id="${esc(l.id)}">Accept</button>
                  <button type="button" class="btn sm" data-ais-act="override" data-ais-id="${esc(l.id)}">Override</button>
                  <button type="button" class="btn sm" data-ais-act="dispute" data-ais-id="${esc(l.id)}">Dispute</button>
                </div>
              </div>

              ${ovOpen ? `
                <div class="ais-ov-box">
                  <div class="field">
                    <label>Override Value (₹)</label>
                    <input id="sd-ov-val" class="input num" type="number" value="${l.booksVal}">
                  </div>
                  <div class="field">
                    <label>R12 Mandatory Audit Note (min 5 chars)</label>
                    <input id="sd-ov-note" class="input" type="text" value="Broker contract note confirms net consideration">
                  </div>
                  <div style="display:flex;justify-content:flex-end;gap:6px">
                    <button type="button" class="btn sm" id="sd-ov-cancel">Cancel</button>
                    <button type="button" class="btn sm pri" id="sd-ov-save" data-ov-id="${esc(l.id)}">Confirm Override</button>
                  </div>
                </div>
              ` : ''}
            </div>
          `;
        }).join('') || '<div class="callout">No AIS/26AS lines imported yet.</div>'}

        <div class="card">
          <div class="ch"><span>Source Evidence &amp; Form 16 OCR (R12)</span><small>${docs.length} file(s)</small></div>
          ${docs.map(d => `
            <button type="button" class="doc ${activeDoc && activeDoc.id === d.id ? 'active' : ''}" data-sd-doc="${esc(d.id)}">
              <span class="dic ${esc(d.badgeClass)}">${esc(d.type)}</span>
              <div style="min-width:0">
                <b style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.title)}</b>
                <small>${esc(d.meta)}</small>
              </div>
              <span class="s ${d.status === 'ok' ? '' : 'wt'}">${esc(d.statusLabel || d.status)}</span>
            </button>
          `).join('') || '<div class="cb muted">No uploaded documents for this client.</div>'}

          ${activeDoc ? `
            <div class="pv" style="border-top:1px solid var(--line)">
              <div class="page">
                <b>${esc(activeDoc.title.toUpperCase())}</b>
                ${emp ? `
                  <div>Employer: <span class="hl">${esc(emp.name.slice(0, 14))}</span></div>
                  <div>Gross: <span class="hl">${app.fmtINR(emp.employerReportedGross)}</span></div>
                  <div>TDS 192: <span class="hl">${app.fmtINR(emp.employerTdsDeducted)}</span></div>
                  <div>HRA: <span class="hl">${app.fmtINR(emp.employerReportedHraExempt)}</span></div>
                ` : `
                  <div>Client: <span class="hl">${esc(c.name)}</span></div>
                  <div>Status: <span class="hl">${esc(activeDoc.statusLabel || activeDoc.status)}</span></div>
                `}
              </div>
              <div class="ex">
                <div><span>OCR Confidence</span><b>${esc(activeDoc.ocrConfidence || '99.0%')}</b></div>
                <div><span>R12 State</span><b>${activeDoc.status === 'ok' ? 'Confirmed' : 'Proposal'}</b></div>
                ${emp ? `<div><span>TAN</span><span class="mono">${esc(emp.tan)}</span></div>` : ''}
                ${activeDoc.status !== 'ok' && String(activeDoc.statusLabel || '').includes('Uploaded') ? `
                  <div style="padding-top:6px;border-bottom:0">
                    <button type="button" class="btn sm pri" style="width:100%;justify-content:center" id="sd-confirm-doc" data-doc-id="${esc(activeDoc.id)}">Confirm R12 Proposal</button>
                  </div>
                ` : ''}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    container.querySelector('#sd-accept-all').addEventListener('click', () => app.bulkTickMatches());

    container.querySelectorAll('[data-sd-doc]').forEach(btn => {
      btn.addEventListener('click', () => {
        modState.aisSelectedDocId = btn.getAttribute('data-sd-doc');
        renderAisSplitDock(container, app);
      });
    });

    const confDocBtn = container.querySelector('#sd-confirm-doc');
    if (confDocBtn) {
      confDocBtn.addEventListener('click', () => {
        const doc = docs.find(d => d.id === confDocBtn.getAttribute('data-doc-id'));
        if (!doc) return;
        doc.status = 'ok';
        doc.statusLabel = 'Confirmed';
        doc.meta = 'Confirmed by preparer (' + c.preparer + ') under R12';
        if (doc.id === 'ev-rec' && emp) {
          emp.hraFacts.monthsCovered = 12;
          const hra = emp.components.find(x => x.id === 'hra');
          if (hra) { hra.status = 'ok'; hra.flagReason = ''; }
          c.sectionStatus.salary = 'done';
        }
        app.invalidateApproval(c, 'Confirmed R12 document proposal');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'R12 Proposal Confirmed', 'Confirmed ' + doc.title + ' in Evidence Dock.');
        app.renderAll();
        app.toast('Confirmed ' + doc.title + ' — sheet updated.');
      });
    }

    container.querySelectorAll('[data-ais-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-ais-id');
        const act = btn.getAttribute('data-ais-act');
        const line = lines.find(x => x.id === id);
        if (!line) return;

        if (act === 'accept') {
          line.booksVal = line.aisVal;
          line.docVal = line.aisVal;
          line.diffSinceLast = 0;
          line.status = 'matched';
          line.action = 'Accepted';
          if (c.capitalGains && (c.capitalGains.rows || []).length && line.category.includes('Securities')) {
            const cgRow = c.capitalGains.rows.find(r => r.status === 'review') || c.capitalGains.rows[c.capitalGains.rows.length - 1];
            if (cgRow) {
              cgRow.saleVal = line.aisVal;
              cgRow.status = 'ok';
              cgRow.flag = '';
              recalcCgTotals(c);
              c.sectionStatus['capital-gains'] = 'done';
            }
          }
          c.sectionStatus.reconcile = lines.every(x => x.status === 'matched') ? 'done' : 'review';
          app.invalidateApproval(c, 'Accepted AIS figure for ' + line.category);
          app.addAuditEvent(c.id, c.preparer, 'Preparer', 'AIS Line Accepted', 'Accepted AIS value ' + app.fmtINR(line.aisVal) + ' for ' + line.category);
          app.renderAll();
          app.toast('Accepted AIS ' + app.fmtINR(line.aisVal) + ' — Sheet & Right Rail updated.');
        } else if (act === 'override') {
          modState.aisOverrideId = modState.aisOverrideId === id ? null : id;
          renderAisSplitDock(container, app);
        } else if (act === 'dispute') {
          line.status = 'disputed';
          line.action = 'Disputed (AIS Feedback)';
          app.invalidateApproval(c, 'Disputed AIS line ' + line.category);
          app.addAuditEvent(c.id, c.preparer, 'Preparer', 'AIS Feedback Logged', 'Marked ' + line.category + ' as Disputed (sheet values preserved).');
          app.renderAll();
          app.toast('Logged AIS Dispute feedback (sheet values preserved).', 'warn');
        }
      });
    });

    const ovCancel = container.querySelector('#sd-ov-cancel');
    if (ovCancel) {
      ovCancel.addEventListener('click', () => {
        modState.aisOverrideId = null;
        renderAisSplitDock(container, app);
      });
    }
    const ovSave = container.querySelector('#sd-ov-save');
    if (ovSave) {
      ovSave.addEventListener('click', () => {
        const line = lines.find(x => x.id === ovSave.getAttribute('data-ov-id'));
        if (!line) return;
        const val = Math.max(0, Math.round(Number(container.querySelector('#sd-ov-val').value) || 0));
        const note = (container.querySelector('#sd-ov-note').value || '').trim();
        if (note.length < 5) {
          app.toast('Mandatory R12 justification note must be at least 5 characters.', 'warn');
          return;
        }
        line.booksVal = val;
        line.status = 'matched';
        line.action = 'Overridden';
        line.diffSinceLast = 0;
        modState.aisOverrideId = null;
        c.sectionStatus.reconcile = lines.every(x => x.status === 'matched') ? 'done' : 'review';
        app.invalidateApproval(c, 'Overridden AIS line ' + line.category);
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'AIS Overridden (R12)', line.category + ' → ' + app.fmtINR(val) + ' · Note: ' + note);
        app.renderAll();
        app.toast('Saved R12 override with justification note.');
      });
    }
  });

  /* --- 2C. TALLY TRIAL BALANCE, P&L / BS & FORM 3CD DRAWER (drawer:books) --- */
  Modules.registerDrawer('books', function renderBooksDrawer(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const b = c.business || { enabled: false };

    if (!b.enabled) {
      container.innerHTML = `
        <div class="mod-stack">
          <div class="callout">
            <b>Business &amp; Tax Audit (3CD) Not Applicable for ${esc(c.name)} (${esc(c.itrForm)}).</b><br>
            Tally Trial Balance and Form 3CB-3CD are hidden for pure salaried/investor clients.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn pri" id="bk-load-suresh">Load Suresh Traders (ITR-3 + 44AB Audit)</button>
            <button type="button" class="btn" id="bk-enable-cur">Enable Business on ${esc(c.name)}</button>
          </div>
        </div>
      `;
      container.querySelector('#bk-load-suresh').addEventListener('click', () => {
        app.selectClient('suresh-traders');
        app.openDrawer('books');
      });
      container.querySelector('#bk-enable-cur').addEventListener('click', () => {
        app.enableHead('business');
        app.closeDrawer();
      });
      return;
    }

    const tbRows = b.tbRows || [];
    const clauses = b.clauses3CD || [];
    const bsMatch = (b.bsAssetsTotal || 0) === (b.bsLiabTotal || 0);

    container.innerHTML = `
      <div class="mod-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="muted" style="font-size:12px">${esc(b.businessName || c.name)} · ${b.section44AB ? 'Tax Audit u/s 44AB' : 'Schedule BP'}</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn sm" id="bk-import-tb">Re-sync Tally XML</button>
            <button type="button" class="btn sm pri" id="bk-jump-bp">Jump to Schedule BP on Sheet</button>
          </div>
        </div>

        <div class="kp">
          <div><span>Turnover (Sales)</span><b class="num">${app.fmtINR(b.turnover)}</b></div>
          <div><span>Net Profit (Books)</span><b class="num">${app.fmtINR(b.netProfitBooks)}</b></div>
          <div><span>Balance Sheet Tie-Out</span><b class="num" style="color:${bsMatch ? 'var(--ok)' : 'var(--bad)'}">${app.fmtINR(b.bsAssetsTotal)}</b></div>
          <div><span>3CD Verified</span><b class="num">${clauses.filter(x => x.status === 'ok').length} / ${clauses.length}</b></div>
        </div>

        <div class="tabs">
          <button type="button" class="tab ${modState.booksTab === 'tb' ? 'on' : ''}" data-btab="tb">Tally Trial Balance → ITR-3 Link</button>
          <button type="button" class="tab ${modState.booksTab === 'plbs' ? 'on' : ''}" data-btab="plbs">Trading, P&amp;L &amp; Balance Sheet</button>
          <button type="button" class="tab ${modState.booksTab === '3cd' ? 'on' : ''}" data-btab="3cd">Form 3CB / 3CD Clauses (${clauses.length})</button>
        </div>

        ${modState.booksTab === 'tb' ? `
          <div class="card">
            <div class="ch"><span>TallyPrime Trial Balance Mapping</span><small>${tbRows.length} key groups</small></div>
            <table class="data-table">
              <thead><tr><th>Tally Ledger</th><th>Group</th><th class="r">Debit</th><th class="r">Credit</th><th>ITR-3 Link</th><th>St</th></tr></thead>
              <tbody>
                ${tbRows.map((r, i) => `
                  <tr class="${r.status === 'review' ? 'flag-row' : ''}">
                    <td><b>${esc(r.ledger)}</b></td>
                    <td class="muted">${esc(r.group)}</td>
                    <td class="r num">${r.dr ? app.fmtNum(r.dr) : '—'}</td>
                    <td class="r num">${r.cr ? app.fmtNum(r.cr) : '—'}</td>
                    <td><span class="pill muted">${esc(r.itrLink)}</span></td>
                    <td><button type="button" class="st-btn" data-tb-toggle="${i}">${app.statusIcon(r.status)}</button></td>
                  </tr>
                `).join('') || '<tr><td colspan="6" class="muted">No Trial Balance rows imported yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        ` : modState.booksTab === 'plbs' ? `
          <div class="grid-2">
            <div class="card">
              <div class="ch"><span>Trading &amp; P&amp;L Summary</span><small>FY 2025-26</small></div>
              <div class="cb" style="display:flex;flex-direction:column;gap:6px">
                <div class="sl"><span>Sales &amp; Operating Revenue</span><b class="num">${app.fmtINR(b.turnover)}</b></div>
                <div class="sl"><span>Gross Profit</span><span class="num">${app.fmtINR(b.grossProfit)}</span></div>
                <div class="sl"><span>Net Profit per Books</span><b class="num">${app.fmtINR(b.netProfitBooks)}</b></div>
                <div class="sl"><span>Add: 40(a)(ia) &amp; 43B(h) MSME</span><span class="num">+${app.fmtINR(b.addBacks43B_40a)}</span></div>
                <div class="sl"><span>Less: Excess Tax Dep s.32</span><span class="num">−${app.fmtINR(b.depreciationDiff)}</span></div>
                <div class="sl b"><span>Taxable PGBP (Sch BP)</span><span class="num">${app.fmtINR(b.taxableProfit)}</span></div>
              </div>
            </div>
            <div class="card">
              <div class="ch"><span>Balance Sheet Tie-Out Check</span><span class="pill ${bsMatch ? 'ok' : 'bad'}">${bsMatch ? 'Tied Out' : 'Mismatch'}</span></div>
              <div class="cb" style="display:flex;flex-direction:column;gap:6px">
                <div class="sl"><span>Sources of Funds (Capital + Liab)</span><b class="num">${app.fmtINR(b.bsLiabTotal)}</b></div>
                <div class="sl"><span>Application of Funds (Assets)</span><b class="num">${app.fmtINR(b.bsAssetsTotal)}</b></div>
                <div class="sl b"><span>Difference</span><span class="num" style="color:var(--ok)">${app.fmtINR((b.bsAssetsTotal || 0) - (b.bsLiabTotal || 0))}</span></div>
                <div class="callout ok" style="margin-top:6px">Assets = Liabilities = <b>${app.fmtINR(b.bsAssetsTotal)}</b>. Part A-BS balanced.</div>
              </div>
            </div>
          </div>
        ` : `
          <div class="card">
            <div class="ch"><span>Form 3CB / 3CD Clause Verification Tracker</span><small>${clauses.filter(x => x.status === 'ok').length} of ${clauses.length} verified</small></div>
            <table class="data-table">
              <thead><tr><th>Clause</th><th>Particulars &amp; Statutory Link</th><th>Status</th><th class="r">Action</th></tr></thead>
              <tbody>
                ${clauses.map((cl, i) => `
                  <tr class="${cl.status === 'review' ? 'flag-row' : ''}">
                    <td><b>${esc(cl.clause)}</b></td>
                    <td>${esc(cl.title)}</td>
                    <td><span class="pill ${cl.status === 'ok' ? 'ok' : 'amb'}">${cl.status === 'ok' ? 'Verified' : 'Needs Review'}</span></td>
                    <td class="r"><button type="button" class="btn sm" data-3cd-toggle="${i}">${cl.status === 'ok' ? 'Re-open' : 'Verify Clause'}</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    container.querySelectorAll('[data-btab]').forEach(t => {
      t.addEventListener('click', () => { modState.booksTab = t.getAttribute('data-btab'); renderBooksDrawer(container, app); });
    });
    container.querySelector('#bk-jump-bp').addEventListener('click', () => {
      app.closeDrawer();
      app.focusField('biz.turnover');
    });
    container.querySelector('#bk-import-tb').addEventListener('click', () => {
      app.toast('TallyPrime Trial Balance XML re-verified (0 unmapped ledgers).');
    });
    container.querySelectorAll('[data-tb-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.getAttribute('data-tb-toggle'));
        tbRows[i].status = tbRows[i].status === 'ok' ? 'review' : 'ok';
        app.invalidateApproval(c, 'Tally TB row status toggled');
        app.renderAll();
      });
    });
    container.querySelectorAll('[data-3cd-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.getAttribute('data-3cd-toggle'));
        clauses[i].status = clauses[i].status === 'ok' ? 'review' : 'ok';
        c.sectionStatus.books = clauses.every(x => x.status === 'ok') ? 'done' : 'review';
        app.invalidateApproval(c, '3CD clause verified');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', '3CD Clause Updated', clauses[i].clause + ' → ' + clauses[i].status);
        app.renderAll();
      });
    });
  });

  /* --- 2D. INTIMATIONS 143(1) & NOTICES DRAWER (drawer:notices) --- */
  Modules.registerDrawer('notices', function renderNoticesDrawer(container, app) {
    const pd = app.getPracticeData();
    const esc = app.esc;
    const notices = pd.notices || [];
    const active = notices.find(n => n.id === modState.activeNoticeId) || notices[0];
    if (!modState.draftReplyText && active) {
      modState.draftReplyText = active.section.includes('143(1)')
        ? `Subject: Rectification u/s 154 / Response to Intimation u/s 143(1)(a) — DIN ${active.din}\n\n1. Sec 112A Exemption: Finance (No. 2) Act, 2024 enhanced exemption u/s 112A to ₹1,25,000; CPC erroneously applied ₹1,00,000.\n2. TDS Credit u/s 194: Revised Q4 TDS statement reflects ₹1,85,000 in Form 26AS. Request reprocessing.`
        : `Response to ${active.section} (DIN ${active.din}): Attached revised Form 3CB-3CD UDIN link and reconciliation statement.`;
    }

    container.innerHTML = `
      <div class="mod-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="muted" style="font-size:12px">CPC / AO Demand Reconciliation · R14 Human-Reviewed Only</div>
          <button type="button" class="btn sm pri" id="nt-jump-client">Load ${esc(active.clientName)} Sheet →</button>
        </div>

        <div class="kp">
          <div><span>Active Firm Notices</span><b class="num">${notices.length}</b></div>
          <div><span>Demand Exposure</span><b class="num" style="color:var(--amb)">${app.fmtINR(notices.reduce((s, n) => s + n.demand, 0))}</b></div>
          <div><span>Nearest SLA Due</span><b>03 Dec 2026</b></div>
          <div><span>Selected DIN</span><b class="mono" style="font-size:11.5px">${esc(active.din)}</b></div>
        </div>

        <div class="split-2">
          <div class="card">
            <div class="ch"><span>Firm Notice Queue</span><small>Select to diff</small></div>
            ${notices.map(n => `
              <button type="button" class="doc ${n.id === active.id ? 'active' : ''}" data-pick-not="${esc(n.id)}">
                <span class="dic ${n.demand > 0 ? '' : 'img'}">${n.section.includes('143') ? '143' : (n.section.includes('139') ? '139' : '245')}</span>
                <div>
                  <b>${esc(n.clientName)} · ${esc(n.section)}</b>
                  <small>${esc(n.ay)} · Due ${esc(n.dueDate)} · ${esc(formatPanDisplay(n.pan))}</small>
                </div>
                <span class="s ${n.status === 'Resolved' ? '' : 'wt'}">${n.demand ? app.fmtINR(n.demand) : esc(n.status)}</span>
              </button>
            `).join('')}
          </div>

          <div class="card">
            <div class="ch"><span>${esc(active.section)} — As Filed vs Per CPC</span><span class="pill ${active.status === 'Resolved' ? 'ok' : 'amb'}">${esc(active.status)}</span></div>
            <table class="data-table">
              <thead><tr><th>Particulars</th><th class="r">As Filed</th><th class="r">Per CPC</th><th class="r">Variance</th></tr></thead>
              <tbody>
                ${(active.diffRows || []).map(d => `
                  <tr class="${d.variance !== 0 ? 'flag-row' : ''}">
                    <td><b>${esc(d.head)}</b><div class="muted" style="font-size:11px">${esc(d.note)}</div></td>
                    <td class="r num">${app.fmtNum(d.filed)}</td>
                    <td class="r num">${app.fmtNum(d.cpc)}</td>
                    <td class="r num" style="color:${d.variance !== 0 ? 'var(--amb)' : 'var(--ok)'}"><b>${d.variance === 0 ? '0' : app.fmtNum(d.variance)}</b></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="ch"><span>Human-Reviewed Draft Rectification / Response (R14)</span><small>No automated portal transmission</small></div>
          <div class="cb">
            <textarea id="nt-reply-box" class="input" style="width:100%;height:88px;padding:8px 10px;line-height:1.45">${esc(modState.draftReplyText)}</textarea>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px">
              <button type="button" class="btn sm" id="nt-mark-resolved">Mark Draft Ready / Resolved</button>
              <button type="button" class="btn sm pri" id="nt-copy-reply">Copy Draft Response</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-pick-not]').forEach(b => {
      b.addEventListener('click', () => {
        modState.activeNoticeId = b.getAttribute('data-pick-not');
        modState.draftReplyText = '';
        renderNoticesDrawer(container, app);
      });
    });

    container.querySelector('#nt-jump-client').addEventListener('click', () => {
      app.selectClient(active.clientId);
    });

    container.querySelector('#nt-copy-reply').addEventListener('click', () => {
      modState.draftReplyText = container.querySelector('#nt-reply-box').value;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(modState.draftReplyText).catch(() => {});
      app.toast('Copied human-reviewed notice response draft.');
    });

    container.querySelector('#nt-mark-resolved').addEventListener('click', () => {
      active.status = 'Resolved';
      app.toast('Notice ' + active.din + ' marked Resolved.');
      renderNoticesDrawer(container, app);
    });
  });

  /* --- 2E. PORTAL ITR JSON & LIVE AJV ERROR LOCATOR DRAWER (drawer:portal) --- */
  Modules.registerDrawer('portal', function renderPortalDrawer(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const rp = app.getRulePack();
    const sv = c.schemaValidation || { formVersion: c.itrForm + ' Schema', errors: [] };
    const comp = app.computeClient(c).active;
    const isTy25 = c.framework === 'ACT_2025';

    const jsonSample = modState.portalSchedule === 'parta' ? {
      FormName: c.itrForm,
      AssessmentYear: c.assessmentYear,
      Framework: c.framework,
      PinnedSchemaId: rp.schemaId,
      Assessee: { Name: c.fullName, PAN: c.pan, ResidentialStatus: c.residentialStatus, FilingSec: c.filingType }
    } : modState.portalSchedule === 'incomes' ? {
      ScheduleS: { GrossSalary: comp.salary.gross, ExemptSec10: comp.salary.hraExempt, DeductionSec16: comp.salary.sec16Total, NetSalary: comp.salary.netSalary },
      ScheduleHP: { NetHouseProperty: comp.hpNet },
      ScheduleBP: { NetProfitPGBP: comp.bizNet },
      ScheduleCG: { STCG111A: comp.netStcg111A, LTCG112ANet: comp.netLtcg112A },
      ScheduleOS: { NetOtherSources: comp.otherSources }
    } : {
      PartB_TI_TTI: {
        GrossTotalIncome: comp.gti,
        ChapterVIA: comp.viaTotal,
        TotalIncome288A: comp.totalIncome,
        TaxPayableOnTI: comp.slabTax + comp.cgTax111A + comp.cgTax112A,
        Rebate87A: comp.rebate87A,
        Surcharge: comp.surcharge,
        HealthEduCess: comp.cess,
        Interest234ABC: comp.interestTotal,
        TotalTaxLiability: comp.totalLiability,
        TaxesPaid: comp.totalCredits,
        RefundOrPayable: comp.isRefund ? { Refund: comp.refundAmount } : { BalPayable: comp.payableAmount }
      }
    };

    container.innerHTML = `
      <div class="mod-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="muted" style="font-size:12px">R5/R10 Pinned Schema Mapping — never uses <code>latest</code> at runtime</div>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn sm" id="pt-rerun-ajv">Re-run AJV Validation</button>
            <button type="button" class="btn sm pri" id="pt-go-review">Proceed to Sign-Off →</button>
          </div>
        </div>

        <div class="callout ${isTy25 ? 'bad' : ''}">
          <b>Pinned Official Schema (R10):</b> <span class="mono">${esc(sv.formVersion)}</span> ·
          ID: <span class="mono">${esc(rp.schemaId)}</span> ·
          Hash: <span class="mono">${esc(rp.schemaHash)}</span> ·
          Release: <span class="mono">${esc(rp.validationRelease)}</span>
        </div>

        ${isTy25 ? `
          <div class="callout amb">
            <b>Track B (Income-tax Act, 2025 &amp; Rules 2026) Gate (R3/R10):</b> TY 2026-27 official CBDT schemas have not been notified yet. JSON export remains strictly gated and isolated from AY 2026-27 (Act 1961).
          </div>
        ` : ''}

        <div class="card">
          <div class="ch">
            <span>Live AJV &amp; Cross-Schedule Error Locator</span>
            <span class="pill ${sv.errors.length ? 'amb' : 'ok'}">${sv.errors.length ? sv.errors.length + ' Open Item(s)' : '0 Errors — Schema Clean'}</span>
          </div>
          ${sv.errors.length ? sv.errors.map((er, idx) => {
            const targetField = mapSchemaErrorToField(er, c);
            return `
              <div class="err-row sev-${esc(er.severity)}">
                ${app.statusIcon(er.severity === 'error' ? 'error' : 'review')}
                <div style="min-width:0;flex:1">
                  <div><b>${esc(er.code)}</b> · <span class="mono muted">${esc(er.field)}</span></div>
                  <div style="font-size:12px;margin-top:2px">${esc(er.message)}</div>
                  <div class="mono faint" style="font-size:10.5px;margin-top:2px">${esc(er.path)}</div>
                </div>
                <button type="button" class="btn sm pri" data-jump-idx="${idx}" data-jump-field="${esc(targetField)}">Jump to field →</button>
              </div>
            `;
          }).join('') : `<div class="cb"><div class="callout ok">All schema &amp; business validation rules passed for ${esc(c.itrForm)}.</div></div>`}
        </div>

        <div class="card">
          <div class="ch">
            <span>Schedule-by-Schedule JSON Mirror</span>
            <div style="margin-left:auto;display:flex;gap:5px">
              <button type="button" class="et ${modState.portalSchedule === 'summary' ? 'on' : ''}" data-psched="summary">Part B-TTI</button>
              <button type="button" class="et ${modState.portalSchedule === 'incomes' ? 'on' : ''}" data-psched="incomes">Income Schedules</button>
              <button type="button" class="et ${modState.portalSchedule === 'parta' ? 'on' : ''}" data-psched="parta">Part A-Gen</button>
            </div>
          </div>
          <div class="cb">
            <pre class="code-box">${esc(JSON.stringify(jsonSample, null, 2))}</pre>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-jump-field]').forEach(btn => {
      btn.addEventListener('click', () => {
        const fk = btn.getAttribute('data-jump-field');
        app.focusField(fk);
      });
    });

    container.querySelectorAll('[data-psched]').forEach(btn => {
      btn.addEventListener('click', () => {
        modState.portalSchedule = btn.getAttribute('data-psched');
        renderPortalDrawer(container, app);
      });
    });

    container.querySelector('#pt-go-review').addEventListener('click', () => app.openDrawer('review'));

    container.querySelector('#pt-rerun-ajv').addEventListener('click', () => {
      const nextErrs = [];
      if (c.framework === 'ACT_2025') {
        nextErrs.push({
          id: 'r-err1',
          severity: 'error',
          code: 'R3-TRACK-B-GATE',
          field: 'Schema.OfficialNotification',
          path: '$.Framework.Act2025',
          message: 'Track B (Income-tax Act, 2025): official ITR schema not yet notified; filing gated (R3/R10).',
          jumpSection: 'assessee',
          jumpField: 'assessee.filingType'
        });
      }
      if (!c.bankVerification || !c.bankVerification.validated) {
        nextErrs.push({
          id: 'err-bank',
          severity: 'warn',
          code: 'ITR1-BANK-04',
          field: 'Refund.BankAccountDtls.AccountStatus',
          path: '$.ITR.Refund.BankAccountDtls[0]',
          message: 'Primary refund bank account pre-validation pending PFMS check.',
          jumpSection: 'assessee',
          jumpField: 'bank.account'
        });
      }
      if ((c.aisLines || []).some(l => l.status !== 'matched')) {
        const cgRows = (c.capitalGains && c.capitalGains.rows) || [];
        const revIdx = cgRows.findIndex(r => r.status === 'review');
        nextErrs.push({
          id: 'err-ais',
          severity: 'error',
          code: 'RECON-AIS-DIFF',
          field: 'ScheduleCG.FullConsideration',
          path: '$.ITR.ScheduleCG[0]',
          message: 'Unresolved AIS/26AS reconciliation variance.',
          jumpSection: 'capital-gains',
          jumpField: revIdx >= 0 ? 'cg.' + revIdx + '.saleVal' : 'capital-gains'
        });
      }
      c.schemaValidation.errors = nextErrs;
      c.sectionStatus.portal = nextErrs.length === 0 ? 'done' : 'review';
      app.renderAll();
      app.toast(nextErrs.length ? 'AJV check found ' + nextErrs.length + ' open item(s).' : 'AJV validation passed: 0 errors.');
    });
  });

  /* --- 2F. MAKER-CHECKER REVIEW, HASH LOCK & MANUAL JSON EXPORT (drawer:review) --- */
  Modules.registerDrawer('review', function renderReviewDrawer(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const comp = app.computeClient(c);
    const act = comp.active;
    const rp = app.getRulePack();
    const liveHash = app.getPayloadHash(c);
    const sig = c.signoff || (c.signoff = { preparerSigned: false, reviewerSigned: false, approvedHash: null, payloadHash: liveHash, previousHash: null });
    const hashInvalidated = Boolean(sig.previousHash && !sig.reviewerSigned) || (sig.reviewerSigned && sig.approvedHash && sig.approvedHash !== liveHash);
    const isLocked = Boolean(sig.reviewerSigned && !hashInvalidated);
    const isTy25 = c.framework === 'ACT_2025';
    const aisDiffs = (c.aisLines || []).filter(l => l.status !== 'matched');
    const schemaErrs = (c.schemaValidation && c.schemaValidation.errors) || [];
    const blockingErrs = schemaErrs.filter(e => e.severity === 'error');

    container.innerHTML = `
      <div class="mod-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="muted" style="font-size:12px">R7/R11/R13/R14 · Manual JSON Export &amp; Payload-Hash Sign-Off</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn sm" disabled title="R11/R14: ERI auto-submission disabled until Type-2 authorisation">Direct ERI Submit (Disabled · R11)</button>
            <button type="button" class="btn sm pri" id="rv-export-json" ${isTy25 || blockingErrs.length ? 'disabled' : ''}>Export Manual Portal JSON</button>
          </div>
        </div>

        <div class="callout amb">
          <b>R7 / R9 Rule Release Gate:</b> Rule Pack <span class="mono">${esc(rp.id)}</span> is in <b>PREVIEW_AWAITING_CA_SIGNOFF</b>. Exports are labeled Preview until CA rule approval &amp; golden fixtures are locked.
        </div>

        ${hashInvalidated ? `
          <div class="callout bad">
            <b>R13 Approval Hash Invalidated:</b> Payload changed after prior approval (<span class="mono">${esc(sig.previousHash || sig.approvedHash || '')}</span> → <span class="mono">${esc(liveHash)}</span>). CA Reviewer re-approval is required.
          </div>
        ` : ''}

        <div class="grid-2">
          <div class="card">
            <div class="ch"><span>Diff-Only Reviewer Exception Queue</span><small>${aisDiffs.length + schemaErrs.length} item(s)</small></div>
            <div class="cb" style="display:flex;flex-direction:column;gap:7px">
              <div class="sl"><span>AIS / 26AS Variances</span><span class="pill ${aisDiffs.length ? 'amb' : 'ok'}">${aisDiffs.length ? aisDiffs.length + ' Open' : '0 Variances'}</span></div>
              <div class="sl"><span>Schema Validation Items</span><span class="pill ${schemaErrs.length ? 'amb' : 'ok'}">${schemaErrs.length ? schemaErrs.length + ' Check(s)' : 'Clean'}</span></div>
              <div class="sl"><span>Regime Recommendation</span><b>${comp.recommendedRegime.toUpperCase()} saves ${app.fmtINR(comp.savings)}</b></div>
              <div class="sl"><span>Selected Regime Position</span><b>${act.isRefund ? 'Refund ' + app.fmtINR(act.refundAmount) : 'Payable ' + app.fmtINR(act.payableAmount)}</b></div>
            </div>
          </div>

          <div class="card">
            <div class="ch"><span>Maker-Checker Sign-Off (R13)</span><span class="pill ${isLocked ? 'ok' : (hashInvalidated ? 'bad' : 'amb')}">${isLocked ? 'Hash Locked' : (hashInvalidated ? 'Invalidated' : 'Pending Sign-off')}</span></div>
            <div class="cb" style="display:flex;flex-direction:column;gap:8px">
              <div class="sl"><span>Preparer (Maker)</span><b>${esc(c.preparer)} ${sig.preparerSigned ? '✓ Signed' : '— Pending'}</b></div>
              <div class="sl"><span>CA Reviewer (Checker ≠ Maker)</span><b>${esc(c.manager)} ${isLocked ? '✓ Approved' : '— Pending'}</b></div>
              <div class="sl"><span>Live SHA-256 Hash</span><span class="mono" style="font-size:11px">${esc(liveHash)}</span></div>
              <div style="display:flex;gap:7px;margin-top:4px;flex-wrap:wrap">
                <button type="button" class="btn sm" id="rv-maker-sign">${sig.preparerSigned ? 'Preparer Signed ✓' : 'Sign as Preparer (' + esc(c.preparer) + ')'}</button>
                <button type="button" class="btn sm pri" id="rv-checker-sign" ${isTy25 ? 'disabled' : ''}>${isLocked ? 'Hash Locked ✓' : 'Approve & Lock Hash (' + esc(c.manager) + ')'}</button>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="ch"><span>Manual Portal Filing &amp; Ack / e-Verify Tracker (R11)</span><small>Record after manual JSON upload</small></div>
          <div class="cb">
            <div class="grid-3">
              <div class="field"><label>e-Filing Acknowledgement No.</label><input id="rv-ack" class="input mono" placeholder="e.g. 482910482710926" value="${esc(modState.filingAckNo)}"></div>
              <div class="field"><label>Date of Manual Upload</label><input id="rv-fdate" class="input" type="date" value="${esc(modState.filingDate)}"></div>
              <div class="field"><label>e-Verification Method</label>
                <select id="rv-ever" class="select">
                  <option ${modState.filingVerifyMode === 'Aadhaar OTP' ? 'selected' : ''}>Aadhaar OTP</option>
                  <option ${modState.filingVerifyMode === 'EVC (Pre-validated Bank)' ? 'selected' : ''}>EVC (Pre-validated Bank)</option>
                  <option ${modState.filingVerifyMode === 'DSC (Class 3)' ? 'selected' : ''}>DSC (Class 3)</option>
                </select>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:10px">
              <button type="button" class="btn sm ok" id="rv-record-ack">Record Manual Filing Ack</button>
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#rv-maker-sign').addEventListener('click', () => {
      sig.preparerSigned = true;
      app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Maker Sign-Off', 'Preparer signed package for CA review.');
      app.renderAll();
      app.toast('Preparer sign-off recorded.');
    });

    container.querySelector('#rv-checker-sign').addEventListener('click', () => {
      sig.preparerSigned = true;
      sig.reviewerSigned = true;
      sig.approvedHash = liveHash;
      sig.payloadHash = liveHash;
      sig.previousHash = null;
      c.sectionStatus.review = 'done';
      c.lane = 'with_reviewer';
      c.status = 'CA Approved (Preview)';
      app.addAuditEvent(c.id, c.manager, 'Reviewer', 'CA Hash Sign-Off (R13)', 'Locked CA approval to ' + liveHash);
      app.renderAll();
      app.toast('CA Reviewer approved & locked payload hash ' + liveHash);
    });

    container.querySelector('#rv-export-json').addEventListener('click', () => {
      const payload = {
        _governance: {
          warning: 'PREVIEW EXPORT — Statutory rule pack awaiting final CA release',
          rulePack: rp.id,
          schemaId: rp.schemaId,
          payloadHash: liveHash,
          eriEnabled: false
        },
        ITR: {
          [c.itrForm]: {
            FormName: c.itrForm,
            AssessmentYear: c.assessmentYear,
            Framework: c.framework,
            Assessee: { PAN: c.pan, Name: c.fullName },
            Computation: { TotalIncome: act.totalIncome, TotalTaxLiability: act.totalLiability, Credits: act.totalCredits }
          }
        }
      };
      app.openModal('Official ITR JSON Export Preview (' + c.itrForm + ')', `
        <div class="callout amb" style="margin-bottom:10px">
          <b>Manual Upload Required (R11):</b> Upload this validated JSON manually on the official Income Tax e-Filing portal. Direct ERI submission is disabled.
        </div>
        <pre class="code-box">${esc(JSON.stringify(payload, null, 2))}</pre>
      `);
    });

    container.querySelector('#rv-record-ack').addEventListener('click', () => {
      modState.filingAckNo = (container.querySelector('#rv-ack').value || '482910482710926').trim();
      modState.filingDate = container.querySelector('#rv-fdate').value;
      modState.filingVerifyMode = container.querySelector('#rv-ever').value;
      c.lane = 'filed';
      c.status = 'Filed & Verified';
      app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Manual Filing Recorded', 'Ack #' + modState.filingAckNo + ' via ' + modState.filingVerifyMode);
      app.renderAll();
      app.toast('Recorded manual filing Ack #' + modState.filingAckNo);
    });
  });

  /* --- 2G. PRACTICE OPS, ADVANCE TAX, BILLING & CLIENT DOC-REQUEST PORTAL LINK (drawer:ops) --- */
  Modules.registerDrawer('ops', function renderOpsDrawer(container, app) {
    const c = app.getActiveClient();
    const ops = app.getPracticeData().ops;
    const esc = app.esc;
    const comp = app.computeClient(c).active;
    const ev = c.salaryEvidence || [];
    const pendingEv = ev.filter(x => x.status !== 'ok');
    const billingTotal = ops.billing.reduce((s, b) => s + b.fee, 0);

    container.innerHTML = `
      <div class="mod-stack">
        <div class="tabs">
          <button type="button" class="tab ${modState.opsTab === 'advtax' ? 'on' : ''}" data-otab="advtax">Advance Tax Q1–Q4</button>
          <button type="button" class="tab ${modState.opsTab === 'billing' ? 'on' : ''}" data-otab="billing">Billing &amp; Fees</button>
          <button type="button" class="tab ${modState.opsTab === 'registers' ? 'on' : ''}" data-otab="registers">Registers</button>
          <button type="button" class="tab ${modState.opsTab === 'client-portal' ? 'on' : ''}" data-otab="client-portal">Client Doc-Request Link (R12)</button>
        </div>

        ${modState.opsTab === 'advtax' ? `
          <div class="card">
            <div class="ch"><span>FY 2026-27 Advance Tax Installment Register</span><small>Sec 211 / 234C Schedule</small></div>
            <table class="data-table">
              <thead><tr><th>Installment</th><th>Min %</th><th class="r">Applicable</th><th class="r">Paid</th><th class="r">Shortfalls</th><th class="r">Collected</th></tr></thead>
              <tbody>
                ${ops.advanceTaxCalendar.map(q => `
                  <tr>
                    <td><b>${esc(q.installment)}</b></td>
                    <td><span class="pill">${esc(q.minPct)}</span></td>
                    <td class="r num">${q.applicableClients}</td>
                    <td class="r num">${q.paidCount}</td>
                    <td class="r"><span class="pill ${q.shortfallAlerts ? 'amb' : 'ok'}">${q.shortfallAlerts}</span></td>
                    <td class="r num"><b>${esc(q.totalCollected)}</b></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : modState.opsTab === 'billing' ? `
          <div class="card">
            <div class="ch"><span>Engagement Fee &amp; Invoice Tracker</span><small>Total WIP / Billed: ${app.fmtINR(billingTotal)}</small></div>
            <table class="data-table">
              <thead><tr><th>Client</th><th>Engagement Scope</th><th>Invoice</th><th class="r">Fee</th><th>Status</th><th class="r">Action</th></tr></thead>
              <tbody>
                ${ops.billing.map((b, i) => `
                  <tr>
                    <td><b>${esc(b.client)}</b></td>
                    <td class="muted">${esc(b.service)}</td>
                    <td class="mono">${esc(b.invoice)}</td>
                    <td class="r num"><b>${app.fmtINR(b.fee)}</b></td>
                    <td><span class="pill ${b.status === 'Paid' ? 'ok' : (b.status === 'Billed' ? '' : 'amb')}">${esc(b.status)}</span></td>
                    <td class="r"><button type="button" class="btn sm" data-bill-cyc="${i}">Advance Status</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : modState.opsTab === 'registers' ? `
          <div class="card">
            <div class="ch"><span>Statutory Compliance Registers</span><small>Audit-ready logs</small></div>
            <table class="data-table">
              <thead><tr><th>Register</th><th class="r">Total</th><th class="r">Pending</th><th>Owner</th><th>Updated</th></tr></thead>
              <tbody>
                ${ops.registers.map(rg => `
                  <tr>
                    <td><b>${esc(rg.register)}</b></td>
                    <td class="r num">${rg.records}</td>
                    <td class="r"><span class="pill ${rg.pending ? 'amb' : 'ok'}">${rg.pending}</span></td>
                    <td>${esc(rg.owner)}</td>
                    <td class="muted">${esc(rg.lastUpdated)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `
          <div class="portal-shell">
            <div class="portal-top">
              <div>
                <div style="font-weight:700;font-size:14px">SVMD &amp; Associates — Zero-Login Client Upload Link</div>
                <div style="color:var(--navtx);font-size:11.5px">Client: ${esc(c.name)} · PAN ${esc(app.maskPan(c.pan))} · ${esc(c.assessmentYear)} (R15 Masked, No Credentials)</div>
              </div>
              <div style="display:flex;gap:6px;align-items:center">
                <button type="button" class="btn sm" id="cp-copy-link">Copy Scoped Link</button>
                <span class="pill" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.28)">Expires 72h</span>
              </div>
            </div>
            <div class="cb" style="display:flex;flex-direction:column;gap:12px">
              <div class="callout ${pendingEv.length ? 'amb' : 'ok'}">
                ${pendingEv.length
                  ? `<b>${pendingEv.length} document(s) pending from client:</b> Client uploads enter strictly as <b>R12 proposals</b> — never auto-confirmed into tax schedules.`
                  : '<b>All requested documents received &amp; confirmed.</b>'}
              </div>

              <div class="card">
                <div class="ch"><span>Requested Document Checklist</span><small>${ev.filter(x => x.status === 'ok').length} of ${ev.length} confirmed</small></div>
                ${ev.map((d, idx) => {
                  const uploadedProposal = d.status !== 'ok' && String(d.statusLabel || '').includes('Uploaded');
                  return `
                    <div class="doc">
                      <span class="dic ${esc(d.badgeClass)}">${esc(d.type)}</span>
                      <div><b>${esc(d.title)}</b><small>${esc(d.meta)}</small></div>
                      <span class="s ${d.status === 'ok' ? '' : 'wt'}">
                        ${d.status === 'ok'
                          ? app.statusIcon('ok') + '<span>Confirmed</span>'
                          : (uploadedProposal
                            ? '<span class="pill amb">Uploaded · Confirm R12</span>'
                            : `<button type="button" class="btn sm pri" data-cp-upload="${idx}">Simulate Client Upload</button>`)}
                      </span>
                    </div>
                  `;
                }).join('') || '<div class="cb muted">No document requests active for this client.</div>'}
              </div>

              <div class="card">
                <div class="ch"><span>Read-Only Draft Summary</span><small>${c.selectedRegime.toUpperCase()} Regime</small></div>
                <div class="cb">
                  <div class="sl"><span>Total Income (288A)</span><b class="num">${app.fmtINR(comp.totalIncome)}</b></div>
                  <div class="sl"><span>Tax Liability</span><b class="num">${app.fmtINR(comp.totalLiability)}</b></div>
                  <div class="sl"><span>Credits (TDS / Adv Tax)</span><span class="num">${app.fmtINR(comp.totalCredits)}</span></div>
                </div>
              </div>
            </div>
          </div>
        `}
      </div>
    `;

    container.querySelectorAll('[data-otab]').forEach(t => {
      t.addEventListener('click', () => { modState.opsTab = t.getAttribute('data-otab'); renderOpsDrawer(container, app); });
    });

    container.querySelectorAll('[data-bill-cyc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.getAttribute('data-bill-cyc'));
        const cur = ops.billing[i];
        cur.status = cur.status === 'Unbilled' ? 'Billed' : (cur.status === 'Billed' ? 'Paid' : 'Unbilled');
        if (cur.status === 'Billed' && cur.invoice === 'Draft') cur.invoice = 'INV-26-135';
        app.toast(cur.client + ' invoice status → ' + cur.status);
        renderOpsDrawer(container, app);
      });
    });

    const copyLinkBtn = container.querySelector('#cp-copy-link');
    if (copyLinkBtn) {
      copyLinkBtn.addEventListener('click', () => {
        const url = 'https://portal.svmdtaxsuite.local/req/' + c.id + '?scope=docs-only';
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).catch(() => {});
        app.toast('Copied scoped client upload link (R15 PAN-masked).');
      });
    }

    container.querySelectorAll('[data-cp-upload]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-cp-upload'));
        const doc = ev[idx];
        doc.type = 'IMG';
        doc.badgeClass = 'img';
        doc.status = 'review';
        doc.statusLabel = 'Uploaded · Confirm R12';
        doc.meta = 'Uploaded via client portal link — awaiting preparer confirmation (R12)';
        doc.ocrConfidence = '97.4%';
        if (doc.id === 'ev-rec' && c.employers && c.employers[0]) {
          const hra = c.employers[0].components.find(x => x.id === 'hra');
          if (hra) {
            hra.status = 'review';
            hra.flagReason = 'Feb–Mar rent receipts uploaded by client — confirm R12 proposal in AIS/Docs or Salary';
          }
          c.sectionStatus.salary = 'review';
        }
        app.invalidateApproval(c, 'Client uploaded document proposal (R12)');
        app.addAuditEvent(c.id, c.name + ' (Client Portal)', 'Client', 'Document Uploaded (R12 Proposal)', 'Uploaded ' + doc.title + ' via secure link; awaiting preparer confirmation.');
        app.renderAll();
        app.toast('Uploaded ' + doc.title + ' as R12 proposal — awaiting preparer confirmation.');
      });
    });
  });

  /* --- 2H. "EXPLAIN EVERY RUPEE" WATERFALL & 234A/B/C/F DRAWER (drawer:explain) --- */
  Modules.registerDrawer('explain', function renderExplainDrawer(container, app) {
    const c = app.getActiveClient();
    const esc = app.esc;
    const comp = app.computeClient(c);
    const act = comp.active;
    const intr = c.interest || (c.interest = { a234: 0, b234: 0, c234: 0, f234: 0 });
    const rp = app.getRulePack();

    container.innerHTML = `
      <div class="mod-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="muted" style="font-size:12px">Rule Release <span class="mono">${esc(rp.id)}</span> · Statutory citations &amp; Rule 119A interest</div>
          <button type="button" class="btn sm pri" id="wf-toggle-reg">Switch to ${c.selectedRegime === 'old' ? 'New (115BAC)' : 'Old'} Regime</button>
        </div>

        <div class="kp">
          <div><span>Total Income (288A)</span><b class="num">${app.fmtINR(act.totalIncome)}</b></div>
          <div><span>Tax + Sur + 4% Cess</span><b class="num">${app.fmtINR(act.totalLiability - act.interestTotal)}</b></div>
          <div><span>Interest 234A/B/C/F</span><b class="num">${app.fmtINR(act.interestTotal)}</b></div>
          <div><span>${act.isRefund ? 'Refund Due' : 'Balance Payable'}</span><b class="num">${app.fmtINR(act.isRefund ? act.refundAmount : act.payableAmount)}</b></div>
        </div>

        <div class="split-2">
          <div class="card">
            <div class="ch"><span>Deterministic Tax Waterfall (${c.selectedRegime === 'old' ? 'Old Regime' : 'New Regime s.115BAC'})</span><small>${act.trace.length} steps</small></div>
            <table class="data-table">
              <thead><tr><th>#</th><th>Component &amp; Legal Citation</th><th>Section</th><th class="r">Amount</th></tr></thead>
              <tbody>
                ${act.trace.map(t => `
                  <tr class="${t.bold ? 'tot-row' : ''}">
                    <td class="muted">${esc(t.step)}</td>
                    <td>
                      <div>${esc(t.label)}</div>
                      ${t.note ? `<div class="muted" style="font-size:11px">${esc(t.note)}</div>` : ''}
                    </td>
                    <td><span class="src"><i>${esc(t.sec)}</i></span></td>
                    <td class="r num">${t.val < 0 ? '−' + app.fmtINR(Math.abs(t.val)) : app.fmtINR(t.val)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div class="mod-stack">
            <div class="card">
              <div class="ch"><span>Slab Breakdown (${c.selectedRegime === 'old' ? 'Old Regime' : 'New 115BAC'})</span><small class="num">${app.fmtINR(act.slabTax)}</small></div>
              <table class="m-tbl">
                <thead><tr><th>Income Band</th><th>Rate</th><th class="r">Base</th><th class="r">Tax</th></tr></thead>
                <tbody>
                  ${(act.slabRows || []).map(sr => `
                    <tr>
                      <td>${esc(sr.band)}</td>
                      <td>${esc(sr.rate)}</td>
                      <td class="r num">${app.fmtNum(sr.base)}</td>
                      <td class="r num"><b>${app.fmtNum(sr.tax)}</b></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            <div class="card">
              <div class="ch"><span>Interest &amp; Fee u/s 234A / B / C / F</span><small>Rule 119A (Editable)</small></div>
              <div class="cb" style="display:flex;flex-direction:column;gap:7px">
                <div class="sl"><span>234A (Return Filing Delay)</span><input class="amt-in num" type="number" min="0" step="100" data-intr="a234" value="${intr.a234 || 0}"></div>
                <div class="sl"><span>234B (Advance Tax &lt; 90%)</span><input class="amt-in num" type="number" min="0" step="100" data-intr="b234" value="${intr.b234 || 0}"></div>
                <div class="sl"><span>234C (Quarterly Deferment)</span><input class="amt-in num" type="number" min="0" step="100" data-intr="c234" value="${intr.c234 || 0}"></div>
                <div class="sl"><span>234F (Late Filing Fee)</span><input class="amt-in num" type="number" min="0" step="500" data-intr="f234" value="${intr.f234 || 0}"></div>
                <div class="sl b"><span>Total Interest &amp; Fee</span><span class="num">${app.fmtINR(act.interestTotal)}</span></div>
              </div>
            </div>

            <div class="callout ok">
              <b>Regime Delta:</b> Old ${app.fmtINR(comp.old.totalLiability)} vs New ${app.fmtINR(comp.new.totalLiability)} —
              <b>${comp.recommendedRegime === 'old' ? 'Old Regime' : 'New Regime'}</b> saves <b>${app.fmtINR(comp.savings)}</b>.
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#wf-toggle-reg').addEventListener('click', () => app.setRegime());

    container.querySelectorAll('[data-intr]').forEach(inp => {
      inp.addEventListener('change', () => {
        const k = inp.getAttribute('data-intr');
        c.interest[k] = Math.max(0, Math.round(Number(inp.value) || 0));
        app.invalidateApproval(c, 'Interest ' + k + ' edited');
        app.addAuditEvent(c.id, c.preparer, 'Preparer', 'Interest Updated', k + ' → ' + app.fmtINR(c.interest[k]));
        app.renderAll();
      });
    });
  });

})(window);
