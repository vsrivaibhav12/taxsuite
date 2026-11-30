'use client';

import { useEffect, useRef, useState } from 'react';
import { resolveAmountInput } from '../../../../../lib/amount-expression';
import { DECIMAL_TWO_PLACES } from '../../../../../lib/decimal-amount';
import { useItemAutosave } from '../../../../../lib/use-item-autosave';

interface CellValues {
  amount: string;
  /** The raw `=expression` behind the amount, kept as an audited working note; null for a plain amount. */
  expression: string | null;
}

const EXPRESSION_KEY = 'amountExpression';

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
  details,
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
  /**
   * The record's current `details`. The server replaces details as a whole, so the cell sends
   * the full object back with only its own working-note key changed. Omit to disable the note.
   */
  details?: Record<string, unknown>;
  fieldKey: string;
  label: string;
  locked: boolean;
  onSaved: () => void;
}) {
  const storedExpression =
    typeof details?.[EXPRESSION_KEY] === 'string' ? (details[EXPRESSION_KEY] as string) : null;
  const [value, setValue] = useState(amount);
  const valueRef = useRef(amount);
  // Latest saved amount and note, readable from the parse callback the controller holds on to.
  const savedRef = useRef({ amount, expression: storedExpression });
  savedRef.current = { amount, expression: storedExpression };
  const listeners = useRef(new Set<() => void>());

  // Undo and redo are ordinary saves: stepping back puts the earlier saved amount in the cell and
  // the autosave controller writes it as a new, version-checked change, so history only grows.
  // `settled` is the amount the cell is committed to, including a step whose save is still in flight.
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);
  const settled = useRef(amount);

  // A reload brings the server's normalised value (for example 25000 -> 25000.00).
  useEffect(() => {
    setValue(amount);
    valueRef.current = amount;
    if (amount !== settled.current) {
      // A normal save or a change from elsewhere: it becomes the newest step and clears redo.
      undoStack.current.push(settled.current);
      redoStack.current = [];
      settled.current = amount;
    }
  }, [amount, version]);

  function step(direction: 'undo' | 'redo'): boolean {
    // Mid-edit, Ctrl+Z belongs to the text box; stepping applies only to a committed, untouched cell.
    if (valueRef.current !== settled.current || locked) return false;
    const from = direction === 'undo' ? undoStack.current : redoStack.current;
    const to = direction === 'undo' ? redoStack.current : undoStack.current;
    const target = from.pop();
    if (target === undefined) return false;
    to.push(settled.current);
    settled.current = target;
    setValue(target);
    valueRef.current = target;
    listeners.current.forEach((listener) => listener());
    return true;
  }

  const { saveState, saveMessage } = useItemAutosave<CellValues>({
    collectionUrl,
    itemId,
    initialVersion: version,
    initialValues: { amount, expression: storedExpression },
    getValues: () => ({ amount: valueRef.current, expression: null }),
    parse: (values) => {
      // Plain amounts, shorthand (85k) and =expressions all resolve to an exact two-decimal amount.
      const resolved = resolveAmountInput(values.amount);
      const isExpression = values.amount.trim().startsWith('=');
      return resolved && DECIMAL_TWO_PLACES.test(resolved.amount)
        ? {
            success: true,
            data: {
              amount: resolved.amount,
              // The note is kept while the text still shows the expression; a plain value clears it.
              expression: isExpression
                ? resolved.raw
                : values.amount.trim() === savedRef.current.amount
                  ? savedRef.current.expression
                  : null,
            },
          }
        : { success: false };
    },
    patchFor: (previous, next) => {
      if (previous.amount === next.amount && previous.expression === next.expression) return null;
      const patch: Record<string, unknown> = { [patchKey]: next.amount };
      if (details) {
        // The server replaces `details` as a whole, so send it back whole with only the note changed.
        const rest = { ...details };
        delete rest[EXPRESSION_KEY];
        patch['details'] = next.expression ? { ...rest, [EXPRESSION_KEY]: next.expression } : rest;
      }
      return patch;
    },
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
        onKeyDown={(event) => {
          if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
          const key = event.key.toLowerCase();
          const direction =
            key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' ? 'redo' : null;
          if (direction && step(direction)) event.preventDefault();
        }}
        onChange={(event) => {
          setValue(event.target.value);
          valueRef.current = event.target.value;
          listeners.current.forEach((listener) => listener());
        }}
      />
      {!typedExpression && storedExpression ? (
        <small className="sheet-state" role="note" title="Working note saved with this amount">
          {storedExpression}
        </small>
      ) : null}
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
