'use client';

import { useState } from 'react';
import type { components } from '@taxsuite/api-client';
import { DEDUCTION_CODE_CATALOGUE } from '@taxsuite/domain';
import { apiFetch } from '../../../../../lib/api';
import {
  buildCreditSchedulePayload,
  creditKind,
  creditScheduleSchema,
  CREDIT_KINDS,
} from '../../../../../lib/credit-schedule-schemas';
import {
  buildDeductionSchedulePayload,
  deductionScheduleSchema,
  provisionLabel,
} from '../../../../../lib/deduction-schedule-schemas';
import { resolveAmountInput } from '../../../../../lib/amount-expression';
import { formatInr } from '../../../../../lib/format-inr';
import {
  categoryForItem,
  categoryOf,
  formatPaise,
  sumGrossPaise,
} from '../../../../../lib/other-sources-schemas';
import { problemText } from '../../../../../lib/workbench';
import { InlineAmountCell } from './inline-amount-cell';
import { ProvenanceTag } from './provenance-tag';

type DocumentRef = ReadonlyArray<{ id: string; filename?: string | null }>;

type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxCredit = components['schemas']['TaxCredit'];
type IncomeItem = components['schemas']['IncomeItem'];

const API = '/api/v1';

function Total({ label, paise }: { label: string; paise: bigint }) {
  return (
    <tfoot>
      <tr>
        <th scope="row" colSpan={2}>
          {label}
        </th>
        <td className="num">{formatInr(formatPaise(paise), true)}</td>
      </tr>
    </tfoot>
  );
}

/** POST one new record through the schedule schema; resolves to an error message or null. */
async function create(url: string, body: unknown): Promise<string | null> {
  const response = await apiFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.ok ? null : problemText(response);
}

export function InlineDeductions({
  caseId,
  items,
  framework,
  locked,
  onChanged,
  documents = [],
}: {
  caseId: string;
  items: DeductionClaim[];
  framework: string | null | undefined;
  locked: boolean;
  onChanged: () => void;
  /** Source documents, for the source tag beside each amount. */
  documents?: DocumentRef;
}) {
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${API}/tax-cases/${caseId}/deductions`;
  const claimed = new Set(items.map((item) => item.provisionCode));
  const available = DEDUCTION_CODE_CATALOGUE.filter((entry) => !claimed.has(entry.internalCode));
  // The catalogue is the Income-tax Act, 1961 Chapter VI-A list (R3).
  const addBlocked = locked || framework === 'ACT_2025';

  async function add() {
    if (busy) return;
    const checked = deductionScheduleSchema.safeParse({
      provisionCode: code,
      claimedAmount: resolveAmountInput(amount)?.amount ?? amount.trim(),
      evidenceStatus: 'NOT_REVIEWED',
      sourceDocumentId: '',
      sourceReference: '',
    });
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Value not accepted.');
      return;
    }
    setBusy(true);
    const failure = await create(url, buildDeductionSchedulePayload(checked.data));
    setBusy(false);
    setError(failure);
    // Keep what was typed when the save failed, so nothing has to be entered again.
    if (failure !== null) return;
    setCode('');
    setAmount('');
    onChanged();
  }

  return (
    <table className="sheet-table">
      <thead>
        <tr>
          <th>Provision</th>
          <th>Evidence</th>
          <th className="r">Claimed (₹)</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id}>
            <td>{provisionLabel(item.provisionCode)}</td>
            <td className="canvas-faint">
              {item.evidenceStatus.replaceAll('_', ' ').toLowerCase()}
            </td>
            <td className="r">
              <InlineAmountCell
                collectionUrl={url}
                itemId={item.id}
                version={item.version}
                amount={item.claimedAmount}
                patchKey="claimedAmount"
                details={item.details}
                fieldKey={`deduction.${item.provisionCode}.claimedAmount`}
                label={`${provisionLabel(item.provisionCode)} claimed amount`}
                locked={locked}
                onSaved={onChanged}
              />
              <ProvenanceTag item={item} documents={documents} />
            </td>
          </tr>
        ))}
        {items.length === 0 ? (
          <tr>
            <td colSpan={3} className="canvas-faint">
              No deduction claims recorded.
            </td>
          </tr>
        ) : null}
        <tr className="sheet-add">
          <td>
            <select
              aria-label="Provision to claim"
              value={code}
              disabled={addBlocked}
              onChange={(event) => setCode(event.target.value)}
            >
              <option value="">
                {framework === 'ACT_2025' ? 'Not available for Act 2025' : 'Add a provision…'}
              </option>
              {available.map((entry) => (
                <option key={entry.internalCode} value={entry.internalCode}>
                  {entry.label}
                </option>
              ))}
            </select>
          </td>
          <td />
          <td className="r">
            <input
              className="sheet-in num"
              aria-label="New claim amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              disabled={addBlocked}
              onChange={(event) => setAmount(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.stopPropagation();
                  void add();
                }
              }}
            />
            <button
              type="button"
              className="sheet-add-btn"
              disabled={addBlocked || busy || !code}
              onClick={() => void add()}
            >
              Add
            </button>
          </td>
        </tr>
        {error ? (
          <tr>
            <td colSpan={3} className="sheet-state sheet-state-bad" role="alert">
              {error}
            </td>
          </tr>
        ) : null}
      </tbody>
      <Total
        label="Claimed as recorded (limits are applied by the released rules)"
        paise={sumGrossPaise(items.map((item) => ({ grossAmount: item.claimedAmount })))}
      />
    </table>
  );
}

export function InlineCredits({
  caseId,
  items,
  locked,
  onChanged,
  documents = [],
}: {
  caseId: string;
  items: TaxCredit[];
  locked: boolean;
  onChanged: () => void;
  /** Source documents, for the source tag beside each amount. */
  documents?: DocumentRef;
}) {
  const [kind, setKind] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${API}/tax-cases/${caseId}/tax-credits`;

  async function add() {
    if (busy) return;
    const checked = creditScheduleSchema.safeParse({
      creditType: kind,
      amountClaimed: resolveAmountInput(amount)?.amount ?? amount.trim(),
      deductorOrBank: '',
      challanOrReference: '',
      paymentDate: '',
      sourceDocumentId: '',
      sourceReference: '',
    });
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Value not accepted.');
      return;
    }
    setBusy(true);
    const failure = await create(url, buildCreditSchedulePayload(checked.data));
    setBusy(false);
    setError(failure);
    if (failure !== null) return;
    setKind('');
    setAmount('');
    onChanged();
  }

  return (
    <table className="sheet-table">
      <thead>
        <tr>
          <th>Credit</th>
          <th>Payer / reference</th>
          <th className="r">Claimed (₹)</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item, index) => (
          <tr key={item.id}>
            <td>{creditKind(item.creditType)?.label ?? item.creditType}</td>
            <td className="canvas-faint">
              {[item.deductorOrBank, item.challanOrReference].filter(Boolean).join(' · ') || '—'}
            </td>
            <td className="r">
              <InlineAmountCell
                collectionUrl={url}
                itemId={item.id}
                version={item.version}
                amount={item.amountClaimed}
                patchKey="amountClaimed"
                details={item.details}
                fieldKey={`credit.${item.id}.amountClaimed`}
                label={`${creditKind(item.creditType)?.label ?? item.creditType} credit ${index + 1} claimed amount`}
                locked={locked}
                onSaved={onChanged}
              />
              <ProvenanceTag item={item} documents={documents} />
            </td>
          </tr>
        ))}
        {items.length === 0 ? (
          <tr>
            <td colSpan={3} className="canvas-faint">
              No tax credits recorded.
            </td>
          </tr>
        ) : null}
        <tr className="sheet-add">
          <td>
            <select
              aria-label="Kind of credit"
              value={kind}
              disabled={locked}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="">Add a credit…</option>
              {CREDIT_KINDS.map((entry) => (
                <option key={entry.code} value={entry.code}>
                  {entry.label}
                </option>
              ))}
            </select>
          </td>
          <td className="canvas-faint canvas-small">
            Deductor and challan details: full schedule below
          </td>
          <td className="r">
            <input
              className="sheet-in num"
              aria-label="New credit amount"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              disabled={locked}
              onChange={(event) => setAmount(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.stopPropagation();
                  void add();
                }
              }}
            />
            <button
              type="button"
              className="sheet-add-btn"
              disabled={locked || busy || !kind}
              onClick={() => void add()}
            >
              Add
            </button>
          </td>
        </tr>
        {error ? (
          <tr>
            <td colSpan={3} className="sheet-state sheet-state-bad" role="alert">
              {error}
            </td>
          </tr>
        ) : null}
      </tbody>
      <Total
        label="Claimed as recorded (a claim is not a confirmed credit)"
        paise={sumGrossPaise(items.map((item) => ({ grossAmount: item.amountClaimed })))}
      />
    </table>
  );
}

export function InlineOtherSources({
  caseId,
  items,
  locked,
  onChanged,
  documents = [],
}: {
  caseId: string;
  items: IncomeItem[];
  locked: boolean;
  onChanged: () => void;
  /** Source documents, for the source tag beside each amount. */
  documents?: DocumentRef;
}) {
  const url = `${API}/tax-cases/${caseId}/income-items`;
  const rows = items.filter((item) => item.headCode === 'OTHER_SOURCES');
  return (
    <table className="sheet-table">
      <thead>
        <tr>
          <th>Source</th>
          <th>Category</th>
          <th className="r">Gross (₹)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((item, index) => {
          const category = categoryForItem(item);
          const converted = Boolean(item.foreignCurrency);
          return (
            <tr key={item.id}>
              <td>{item.sourceName ?? '—'}</td>
              <td className="canvas-faint">
                {category ? (categoryOf(category)?.label ?? category) : 'Uncategorised'}
              </td>
              <td className="r">
                {converted ? (
                  <span
                    className="num"
                    title="Foreign-currency items are edited in the full schedule"
                  >
                    {formatInr(item.grossAmount, true)}
                  </span>
                ) : (
                  <InlineAmountCell
                    collectionUrl={url}
                    itemId={item.id}
                    version={item.version}
                    amount={item.grossAmount}
                    patchKey="grossAmount"
                    details={item.details}
                    fieldKey={`income.${item.id}.grossAmount`}
                    label={`Other source ${index + 1} gross amount`}
                    locked={locked}
                    onSaved={onChanged}
                  />
                )}
                <ProvenanceTag item={item} documents={documents} />
              </td>
            </tr>
          );
        })}
        {rows.length === 0 ? (
          <tr>
            <td colSpan={3} className="canvas-faint">
              No other-source entries recorded. Add one in the full schedule below.
            </td>
          </tr>
        ) : null}
      </tbody>
      <Total label="Gross as recorded" paise={sumGrossPaise(rows)} />
    </table>
  );
}
