'use client';

import { CanvasDeltaBar } from './canvas-delta-bar';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { CreditSchedule } from '../../../../components/credit-schedule';
import { InlineCredits, InlineDeductions, InlineOtherSources } from './rows/inline-tables';
import { DeductionSchedule } from '../../../../components/deduction-schedule';
import { ElectionsEditor } from '../../../../components/election-editor';
import { OtherSourcesSchedule } from '../../../../components/other-sources-schedule';
import { SalarySchedule } from '../../../../components/salary-schedule';
import { TaxpayerProfileForm } from '../../../../components/taxpayer-profile-form';
import { sectionTone, type AnchorSection } from '../../../../lib/canvas';
import { latestRunWithOutput, traceAmount, type CanvasData } from '../../../../lib/canvas-data';
import { formatInr } from '../../../../lib/format-inr';
import { caseLabel } from '../../../../lib/workbench';

// Schedules that apply to only some returns load on demand instead of with the canvas.
const CapitalGainsSchedule = dynamic(() =>
  import('../../../../components/capital-gains-schedule').then((m) => m.CapitalGainsSchedule),
);
const BusinessSchedule = dynamic(() =>
  import('../../../../components/business-schedule').then((m) => m.BusinessSchedule),
);
const HousePropertySchedule = dynamic(() =>
  import('../../../../components/house-property-schedule').then((m) => m.HousePropertySchedule),
);
const LossBalancesSchedule = dynamic(() =>
  import('../../../../components/loss-balances-schedule').then((m) => m.LossBalancesSchedule),
);

function Card({
  section,
  title,
  subtitle,
  tone,
  hidden,
  actions,
  children,
}: {
  section: AnchorSection | { id: string; head?: AnchorSection['head'] };
  title: string;
  subtitle?: string;
  tone: ReturnType<typeof sectionTone>;
  /** Review-only mode hides sections the server reports nothing pending for. */
  hidden?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  if (hidden) return null;
  return (
    <section
      id={`sheet-${section.id}`}
      aria-labelledby={`sheet-${section.id}-title`}
      className={`canvas-card${section.head ? ` canvas-head-${section.head}` : ''}`}
    >
      <header className="canvas-card-head">
        <i className="canvas-status" data-tone={tone ?? 'none'} aria-hidden="true" />
        <div>
          <h2 id={`sheet-${section.id}-title`}>{title}</h2>
          {subtitle ? <p className="canvas-faint canvas-small">{subtitle}</p> : null}
        </div>
        {actions ? <div className="canvas-card-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

function Stat({ label, value, note }: { label: string; value: string | undefined; note?: string }) {
  return (
    <div className="canvas-stat">
      <span className="canvas-faint canvas-small">{label}</span>
      <strong className="canvas-num">{formatInr(value, true)}</strong>
      {note ? <span className="canvas-faint canvas-small">{note}</span> : null}
    </div>
  );
}

function Gated({ children }: { children: ReactNode }) {
  return <p className="canvas-gated">{children}</p>;
}

const TRAVERSABLE_SELECTOR =
  'input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=button]):not([type=submit])';

/**
 * Spreadsheet-style traversal: Enter or ArrowDown moves to the next cell input,
 * ArrowUp (or Shift+Enter) to the previous one, in sheet order. Only plain
 * text/number inputs take part; selects, textareas, radio groups and modified
 * keystrokes keep their native behaviour. Blur-driven autosave in the
 * schedules means a move is also a save, like a real sheet. F2 toggles select-all and caret-at-end;
 * Tab keeps its native order, which follows the sheet.
 */
function traverseSheet(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.key === 'F2' && (event.target as HTMLElement).tagName === 'INPUT') {
    // Spreadsheet F2: toggle between "replace" (whole value selected) and "edit" (caret at the end).
    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const whole = input.selectionStart === 0 && input.selectionEnd === input.value.length;
    if (whole && input.value.length > 0)
      input.setSelectionRange(input.value.length, input.value.length);
    else input.select();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const forward = event.key === 'Enter' ? !event.shiftKey : event.key === 'ArrowDown';
  const backward = event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey);
  if (!forward && !backward) return;
  const target = event.target as HTMLElement;
  if (target.tagName !== 'INPUT') return;
  const root = event.currentTarget;
  const cells = Array.from(root.querySelectorAll<HTMLInputElement>(TRAVERSABLE_SELECTOR)).filter(
    (cell) => !cell.disabled && cell.getClientRects().length > 0,
  );
  const index = cells.indexOf(target as HTMLInputElement);
  if (index < 0) return;
  const next = cells[forward ? index + 1 : index - 1];
  if (!next) return;
  event.preventDefault();
  next.focus();
  next.select?.();
  next.scrollIntoView({ block: 'nearest' });
}

/**
 * The continuous return sheet. Entry reuses the existing autosaving schedules,
 * so every save keeps its own version, If-Match and 412 handling. Figures in the
 * stat strips are read from the latest stored run, never derived here (R6).
 */
export function CanvasSheet({
  data,
  stale,
  altRegime = false,
  sections,
  locked,
  onChanged,
  onProfileSaved,
  onOpenDock,
  onOpenExplain,
  hint,
  exceptionsOnly,
}: {
  data: CanvasData;
  /** True after an edit, until the run is recomputed. */
  stale: boolean;
  /** Alt+R: show the other regime's live figures without changing the election. */
  altRegime?: boolean;
  sections: AnchorSection[];
  locked: boolean;
  onChanged: () => void;
  onProfileSaved: (profile: CanvasData['profile'], etag: string | null) => void;
  onOpenDock: () => void;
  onOpenExplain: () => void;
  hint: string | null;
  exceptionsOnly: boolean;
}) {
  const { taxCase, client, readiness } = data;
  const run = latestRunWithOutput(data.runs);
  // A section with no readiness signal (tone null) is never hidden; only confirmed-clear ones are.
  const visible = (id: string) => !(exceptionsOnly && tone(id) === 'ok');
  const tone = (id: string) => sectionTone(id, readiness?.items);
  const trackB = taxCase.framework === 'ACT_2025';
  const shown = new Set(sections.map((section) => section.id));
  const find = (id: string) => sections.find((section) => section.id === id) ?? { id };

  return (
    <main
      id="main-content"
      className="canvas-sheet"
      aria-label="Return sheet"
      onKeyDown={traverseSheet}
    >
      <CanvasDeltaBar data={data} stale={stale} altRegime={altRegime} />
      <div className="canvas-title">
        <div>
          <h1>
            {client?.displayName ?? 'Client'}{' '}
            <span className="canvas-chip">
              {taxCase.itrFormCode ?? 'ITR —'} · {taxCase.periodCode}
            </span>
          </h1>
          <p className="canvas-faint">
            <span data-testid="case-reference">{caseLabel(taxCase.caseReference, taxCase.id)}</span>{' '}
            · {taxCase.purpose} · {trackB ? 'Income-tax Act, 2025' : 'Income-tax Act, 1961'}
            {taxCase.dueDate ? ` · Due ${taxCase.dueDate}` : ''}
          </p>
        </div>
        <div className="canvas-title-actions">
          <button type="button" className="canvas-drawer-btn" onClick={onOpenExplain}>
            Explain
          </button>
          <button type="button" className="canvas-drawer-btn canvas-primary" onClick={onOpenDock}>
            Split AIS / Docs
          </button>
        </div>
      </div>

      <p className="canvas-faint canvas-small">
        Recording a value is not a confirmation: only facts are confirmed, and only in their own
        audited screen. Saves go through the versioned APIs and a stale page is rejected rather than
        overwritten. Nothing here computes tax, approves a run or files.
      </p>
      {data.failed.length > 0 ? (
        <p className="canvas-banner canvas-banner-bad" role="alert">
          Could not load: {data.failed.join(', ')}. Those sections may be incomplete; they are not
          empty.
        </p>
      ) : null}
      {hint ? (
        <p className="canvas-hint" role="status">
          {hint}
        </p>
      ) : null}
      {trackB ? (
        <p className="canvas-banner canvas-banner-bad" role="note">
          Track B · Income-tax Act, 2025 (TY 2026-27). Kept separate from Act 1961 workflows.
          Statutory JSON export stays blocked until notified schemas are verified.
        </p>
      ) : null}
      {locked ? (
        <p className="canvas-banner" role="note">
          This case is locked by its status; schedules are read only.
        </p>
      ) : null}

      <Card
        section={find('assessee')}
        title="Assessee and filing basis"
        subtitle={trackB ? 'Income-tax Act, 2025' : 'Part A-General · Income-tax Act, 1961'}
        tone={tone('assessee')}
        hidden={!visible('assessee')}
      >
        <dl className="canvas-fields">
          <div>
            <dt>Legal name</dt>
            <dd>{client?.legalName ?? client?.displayName ?? '—'}</dd>
          </div>
          <div>
            <dt>PAN</dt>
            <dd className="canvas-mono">{client?.panMasked ?? '—'}</dd>
          </div>
          <div>
            <dt>Filing</dt>
            <dd>{taxCase.purpose}</dd>
          </div>
          <div>
            <dt>Regime election</dt>
            <dd>{taxCase.selectedRegimeCode ?? 'not recorded'}</dd>
          </div>
          <div>
            <dt>Taxpayer profile</dt>
            <dd>{data.profile?.recorded ? 'Profile recorded' : 'Profile not recorded yet'}</dd>
          </div>
        </dl>
        <details className="canvas-details">
          <summary>Edit taxpayer profile</summary>
          <TaxpayerProfileForm
            key={`${taxCase.clientId}:${data.profileEtag ?? data.profile?.updatedAt ?? 'none'}`}
            clientId={taxCase.clientId}
            profile={data.profile}
            etag={data.profileEtag}
            showMeta
            onSaved={onProfileSaved}
            onReload={onChanged}
          />
        </details>
        <p className="canvas-faint canvas-small">
          Refund bank account and identity documents are managed on the{' '}
          <a href={`/clients/${taxCase.clientId}/taxpayer-identity`}>taxpayer identity</a> page,
          where the full PAN is never shown here.
        </p>
        {data.client && ['FIRM', 'LLP', 'AOP_BOI'].includes(data.client.clientKind) ? (
          <p className="canvas-small">
            <a href={`/cases/${taxCase.id}/partners`}>Firm partners</a>: propose each partner's
            remuneration, interest and exempt profit share to their own case. Nothing is written to
            a partner's case until a preparer accepts it.
          </p>
        ) : null}
      </Card>

      <Card
        section={find('salary')}
        title="Income from salary and HRA"
        subtitle={trackB ? undefined : 'Sections 15–17, s.10(13A) and s.16'}
        tone={tone('salary')}
        hidden={!visible('salary')}
      >
        <div className="canvas-stats">
          <Stat label="Gross salary" value={traceAmount(run, 'SALARY.GROSS')} />
          <Stat label="Standard deduction" value={traceAmount(run, 'SALARY.STANDARD_DEDUCTION')} />
          <Stat label="Professional tax" value={traceAmount(run, 'SALARY.PROFESSIONAL_TAX')} />
          <Stat label="Income from salary" value={traceAmount(run, 'SALARY.INCOME')} />
        </div>
        <p className="canvas-faint canvas-small">
          {run
            ? `Figures above are from stored run #${run.runSequence}.`
            : 'Figures appear after a preview run.'}
        </p>
        <SalarySchedule
          caseId={taxCase.id}
          items={data.income}
          documents={data.documents}
          locked={locked}
          onChanged={onChanged}
        />
        <Gated>
          HRA Rule 2A working (least of three) is not shown. The salary specification is awaiting CA
          review, so an exemption entered above is recorded only and is not computed.
        </Gated>
      </Card>

      {shown.has('house-property') ? (
        <Card section={find('house-property')} title="House property" tone={null}>
          <HousePropertySchedule
            caseId={taxCase.id}
            items={data.income}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
          />
          <Gated>
            Computed by release ACT1961.AY2026-27.R1 (owner-unverified, A-025 and A-026). Tenant,
            address and loan details feed the return; a loss to carry forward needs ITR-2.
          </Gated>
        </Card>
      ) : null}
      {shown.has('capital-gains') ? (
        <Card section={find('capital-gains')} title="Capital gains" tone={null}>
          <CapitalGainsSchedule
            caseId={taxCase.id}
            items={data.capitalTransactions}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
            yearStart={Number(/^FY(\d{4})/.exec(taxCase.periodCode)?.[1] ?? 2025)}
          />
          <Gated>
            Gains are computed for FY 2025-26 transfers from an owner-unverified release (A-060 to
            A-079). Reinvestment exemptions under ss.54, 54B, 54D, 54EC, 54F and 54G are applied
            when the entry carries their details; other exemptions are not computed.
          </Gated>
        </Card>
      ) : null}
      {shown.has('losses') ? (
        <Card section={find('losses')} title="Losses and set-off" tone={null}>
          <LossBalancesSchedule
            caseId={taxCase.id}
            items={data.losses}
            locked={locked}
            onChanged={onChanged}
          />
          <Gated>
            Balances are recorded only. Set-off and carry-forward need an approved loss rule, so a
            computation run is blocked (LOSSES_UNSUPPORTED) while a balance exists.
          </Gated>
        </Card>
      ) : null}
      {shown.has('business') ? (
        <Card section={find('business')} title="Business and profession" tone={null}>
          <BusinessSchedule
            caseId={taxCase.id}
            items={data.income}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
          />
          <Gated>
            Presumptive income (ss.44AD, 44ADA, 44AE) and business income on regular books are
            computed. Import and confirm a Tally trial balance in the Books drawer and answer the
            business questions there; the manufacturing account and Form 3CD are not built yet.
          </Gated>
        </Card>
      ) : null}

      <Card
        section={find('other-sources')}
        title="Income from other sources"
        subtitle={trackB ? undefined : 'Sections 56–59'}
        tone={tone('other-sources')}
        hidden={!visible('other-sources')}
      >
        <InlineOtherSources
          caseId={taxCase.id}
          items={data.income}
          locked={locked}
          onChanged={onChanged}
          documents={data.documents}
        />
        <details className="canvas-details">
          <summary>Full schedule (add, evidence, history, remove)</summary>
          <OtherSourcesSchedule
            caseId={taxCase.id}
            items={data.income}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
          />
        </details>
      </Card>

      <Card
        section={find('elections')}
        title="Regime and elections"
        subtitle="Recorded as declared; never chosen for the lower tax"
        tone={tone('elections')}
        hidden={!visible('elections')}
      >
        <p className="canvas-faint canvas-small">
          Case-declared regime (display only): {taxCase.selectedRegimeCode ?? 'not recorded'}
        </p>
        <ElectionsEditor
          caseId={taxCase.id}
          framework={taxCase.framework ?? ''}
          items={data.elections}
          locked={locked}
          onChanged={onChanged}
        />
      </Card>

      <Card
        section={find('deductions')}
        title={trackB ? 'Deductions' : 'Chapter VI-A deductions'}
        subtitle="Claims as recorded; limits are applied by the released rules"
        tone={tone('deductions')}
        hidden={!visible('deductions')}
      >
        <InlineDeductions
          caseId={taxCase.id}
          items={data.deductions}
          framework={taxCase.framework}
          locked={locked}
          onChanged={onChanged}
          documents={data.documents}
        />
        <details className="canvas-details">
          <summary>Full schedule (evidence, history, remove)</summary>
          <DeductionSchedule
            caseId={taxCase.id}
            items={data.deductions}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
          />
        </details>
      </Card>

      <Card
        section={find('taxes-credits')}
        title="Taxes paid, TDS and challans"
        subtitle="A claimed credit is not a confirmed fact"
        tone={tone('taxes-credits')}
        hidden={!visible('taxes-credits')}
      >
        <InlineCredits
          caseId={taxCase.id}
          items={data.credits}
          locked={locked}
          onChanged={onChanged}
          documents={data.documents}
        />
        <details className="canvas-details">
          <summary>Full schedule (deductor, challan, evidence, history, remove)</summary>
          <CreditSchedule
            caseId={taxCase.id}
            items={data.credits}
            documents={data.documents}
            locked={locked}
            onChanged={onChanged}
          />
        </details>
      </Card>
    </main>
  );
}
