'use client';

import { useMemo } from 'react';
import type { TaxCaseInput } from '@taxsuite/domain';
import {
  defaultStatementLine,
  scheduleIiiView,
  statementsFromInput,
  type ViewSection,
} from '@taxsuite/tax-engine';
import { formatInr } from '../../../../lib/format-inr';

interface Ledger {
  ledgerName: string;
  tallyGroup: string;
  primaryGroup: string;
  closing: { amount: string; side: 'DR' | 'CR' };
}

function Section({ section }: { section: ViewSection }) {
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" colSpan={2}>
          {section.heading}
        </th>
      </tr>
      {section.lines.map((line) => (
        <tr key={line.label}>
          <td>
            {line.label}
            {line.note ? <span className="canvas-faint canvas-small"> {line.note}</span> : null}
          </td>
          <td className="canvas-num">{formatInr(line.amount.toFixed(2), true)}</td>
        </tr>
      ))}
      <tr>
        <td>
          <b>Total {section.heading.toLowerCase()}</b>
        </td>
        <td className="canvas-num">
          <b>{formatInr(section.total.toFixed(2), true)}</b>
        </td>
      </tr>
    </tbody>
  );
}

/**
 * The confirmed trial balance under Schedule III heads (the form non-corporate entities follow), from
 * the same ledgers, mappings and confirmed stock the ITR-3 statements use. It is built in the browser
 * with the engine's own functions, so it cannot differ from what the server derives, and a ledger
 * still unmapped is named instead of being left out silently.
 */
export function CanvasBooksScheduleIii({
  ledgers,
  mapping,
  facts,
}: {
  ledgers: readonly Ledger[];
  /** Ledger name to the statement line the preparer chose (saved or about to be saved). */
  mapping: Readonly<Record<string, string>>;
  facts: ReadonlyArray<{ factCode: string; value: unknown; status: string; id: string }>;
}) {
  const built = useMemo(() => {
    const input = {
      facts: facts
        .filter((fact) => fact.status === 'CONFIRMED')
        .map((fact) => ({ ...fact, caseId: '', provenance: {}, version: 1 })),
      books: {
        ledgers: ledgers.map((ledger) => ({
          ledgerName: ledger.ledgerName,
          tallyGroup: ledger.tallyGroup,
          primaryGroup: ledger.primaryGroup,
          closingAmount: ledger.closing.amount,
          closingSide: ledger.closing.side,
          line:
            mapping[ledger.ledgerName] ??
            defaultStatementLine(ledger.tallyGroup, ledger.primaryGroup) ??
            null,
        })),
      },
    } as unknown as TaxCaseInput;
    const result = statementsFromInput(input);
    return result
      ? {
          view: scheduleIiiView(result.statements),
          issues: result.statements.issues,
          missingStock: result.missingStockFacts,
        }
      : null;
  }, [ledgers, mapping, facts]);

  if (!built) return null;
  const blockers = built.issues.filter((issue) => issue.severity === 'BLOCKER');
  const { view } = built;

  return (
    <details className="canvas-books-schedule-iii">
      <summary>Schedule III view (preview)</summary>
      {blockers.length > 0 || built.missingStock.length > 0 ? (
        <p className="canvas-small" role="status">
          This view is incomplete.{' '}
          {blockers.length > 0
            ? `${blockers.length} ledger issue(s) need a classification first (for example: ${blockers[0]?.message}).`
            : ''}{' '}
          {built.missingStock.length > 0
            ? `Confirm the stock figures the trial balance cannot give: ${built.missingStock.join(', ')}.`
            : ''}
        </p>
      ) : null}
      <table className="canvas-table" aria-label="Balance sheet, Schedule III heads">
        <caption>Balance sheet</caption>
        {view.balanceSheet.equityAndLiabilities.map((section) => (
          <Section key={section.heading} section={section} />
        ))}
        <tbody>
          <tr>
            <td>
              <b>Total equity and liabilities</b>
            </td>
            <td className="canvas-num">
              <b>{formatInr(view.balanceSheet.totalEquityAndLiabilities.toFixed(2), true)}</b>
            </td>
          </tr>
        </tbody>
        {view.balanceSheet.assets.map((section) => (
          <Section key={section.heading} section={section} />
        ))}
        <tbody>
          <tr>
            <td>
              <b>Total assets</b> {view.balanceSheet.balances ? '(balances)' : '(does not balance)'}
            </td>
            <td className="canvas-num">
              <b>{formatInr(view.balanceSheet.totalAssets.toFixed(2), true)}</b>
            </td>
          </tr>
        </tbody>
      </table>
      <table className="canvas-table" aria-label="Statement of profit and loss, Schedule III heads">
        <caption>Statement of profit and loss</caption>
        <tbody>
          <tr>
            <td>Revenue from operations</td>
            <td className="canvas-num">
              {formatInr(view.profitAndLoss.revenueFromOperations.toFixed(2), true)}
            </td>
          </tr>
          <tr>
            <td>Other income</td>
            <td className="canvas-num">
              {formatInr(view.profitAndLoss.otherIncome.toFixed(2), true)}
            </td>
          </tr>
          <tr>
            <td>
              <b>Total revenue</b>
            </td>
            <td className="canvas-num">
              <b>{formatInr(view.profitAndLoss.totalRevenue.toFixed(2), true)}</b>
            </td>
          </tr>
        </tbody>
        <Section section={view.profitAndLoss.expenses} />
        <tbody>
          <tr>
            <td>
              <b>Profit before tax</b>
            </td>
            <td className="canvas-num">
              <b>{formatInr(view.profitAndLoss.profitBeforeTax.toFixed(2), true)}</b>
            </td>
          </tr>
          <tr>
            <td>Current and deferred tax</td>
            <td className="canvas-num">
              {formatInr(
                view.profitAndLoss.currentTax.plus(view.profitAndLoss.deferredTax).toFixed(2),
                true,
              )}
            </td>
          </tr>
          <tr>
            <td>
              <b>Profit after tax</b>
            </td>
            <td className="canvas-num">
              <b>{formatInr(view.profitAndLoss.profitAfterTax.toFixed(2), true)}</b>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="canvas-faint canvas-small">
        A presentation of the same confirmed trial balance, not a separate set of books. Whether
        borrowings are current or non-current is not in a trial balance and is left for you to
        classify.
      </p>
    </details>
  );
}
