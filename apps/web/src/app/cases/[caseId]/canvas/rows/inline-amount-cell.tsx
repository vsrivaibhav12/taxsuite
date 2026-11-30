'use client';

import { useEffect, useRef, useState } from 'react';
import { resolveAmountInput } from '../../../../../lib/amount-expression';
import { DECIMAL_TWO_PLACES } from '../../../../../lib/decimal-amount';
import { useItemAutosave } from '../../../../../lib/use-item-autosave';

interface CellValues {
  amount: string;
}

const STATE_TEXT: Record<string, string> = {
  pending: 'Editing…',
  saving: 'Saving…',
  saved: 'Saved',
  invalid: 'Not a valid amount',
  error: 'Not saved',
  conflict: 'Changed elsewhere',
};

/**
 * One inline-editable amount on the sheet. It saves through the same
 * AutosaveController as the schedule forms (debounce, If-Match, 412 stop,
 * serialised requests), so a stale cell never overwrites a newer record.
 * Enter and the arrow keys are handled once, for the whole sheet, by the sheet's traversal.
 * The amount stays a decimal string end to end (R6). The `data-field` key is the
 * address the canvas uses to scroll to and focus the cell.
 */
export function InlineAmountCell({
  collectionUrl,
  itemId,
  version,
  amount,
  patchKey,
  fieldKey,
  label,
  locked,
  onSaved,
}: {
  collectionUrl: string;
  itemId: string;
  version: number;
  amount: string;
  /** Request-body property the amount is sent as, for example `claimedAmount`. */
  patchKey: string;
  fieldKey: string;
  label: string;
  locked: boolean;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(amount);
  const valueRef = useRef(amount);
  const listeners = useRef(new Set<() => void>());

  // A reload brings the server's normalised value (for example 25000 -> 25000.00).
  useEffect(() => {
    setValue(amount);
    valueRef.current = amount;
  }, [amount, version]);

  const { saveState, saveMessage } = useItemAutosave<CellValues>({
    collectionUrl,
    itemId,
    initialVersion: version,
    initialValues: { amount },
    getValues: () => ({ amount: valueRef.current }),
    parse: (values) => {
      // Plain amounts, shorthand (85k) and =expressions all resolve to an exact two-decimal amount.
      const resolved = resolveAmountInput(values.amount);
      return resolved && DECIMAL_TWO_PLACES.test(resolved.amount)
        ? { success: true, data: { amount: resolved.amount } }
        : { success: false };
    },
    patchFor: (previous, next) =>
      previous.amount === next.amount ? null : { [patchKey]: next.amount },
    subscribe: (listener) => {
      listeners.current.add(listener);
      return () => listeners.current.delete(listener);
    },
    onAutosaved: onSaved,
    conflictMessage: 'This record changed in another session, so the change was not saved.',
    lockedMessage: 'This case is locked; the change was not saved.',
  });

  // The controller's invalid message is form-wide; a single cell names its own problem.
  const status =
    saveState === 'invalid' ? STATE_TEXT.invalid : (saveMessage ?? STATE_TEXT[saveState] ?? '');
  const resolved = resolveAmountInput(value);
  const typedExpression = value.trim().startsWith('=');
  const failed = ['invalid', 'error', 'conflict'].includes(saveState);

  return (
    <span className="sheet-cell">
      <input
        className="sheet-in num"
        type="text"
        inputMode="decimal"
        data-field={fieldKey}
        aria-label={label}
        value={value}
        disabled={locked}
        aria-invalid={failed || undefined}
        onChange={(event) => {
          setValue(event.target.value);
          valueRef.current = event.target.value;
          listeners.current.forEach((listener) => listener());
        }}
      />
      {typedExpression && resolved ? (
        <small className="sheet-state" role="note">
          = {resolved.amount}
        </small>
      ) : null}
      {status ? (
        <small className={failed ? 'sheet-state sheet-state-bad' : 'sheet-state'} role="status">
          {status}
        </small>
      ) : null}
    </span>
  );
}
