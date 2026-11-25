import type { components } from '@taxsuite/api-client';
import { apiFetch } from './api';
import { creditScheduleSchema, buildCreditSchedulePayload } from './credit-schedule-schemas';
import {
  deductionScheduleSchema,
  buildDeductionSchedulePayload,
} from './deduction-schedule-schemas';
import { parseEntry } from './quick-entry';
import { problemText } from './workbench';

type DeductionClaim = components['schemas']['DeductionClaim'];
type TaxCredit = components['schemas']['TaxCredit'];

export interface EntryContext {
  caseId: string;
  /** Track decides the statutory catalogue; Act 1961 codes are never applied to an Act 2025 case (R3). */
  framework: string | null | undefined;
  locked: boolean;
  deductions: DeductionClaim[];
  credits: TaxCredit[];
}

export type EntryResult =
  | {
      ok: true;
      message: string;
      /** Sheet address to focus after the reload, when known. */ fieldKey?: string;
    }
  | { ok: false; message: string };

const API = '/api/v1';
const JSON_HEADERS = { 'content-type': 'application/json' };

async function send(
  url: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  version?: number,
): Promise<string | null> {
  const response = await apiFetch(url, {
    method,
    headers: version === undefined ? JSON_HEADERS : { ...JSON_HEADERS, 'if-match': `"${version}"` },
    body: JSON.stringify(body),
  });
  if (response.ok) return null;
  if (response.status === 412) {
    return 'This record changed in another session, so nothing was saved. The sheet will reload.';
  }
  return problemText(response);
}

function invalid(error: { issues: Array<{ message: string }> }): EntryResult {
  return {
    ok: false,
    message: `${error.issues[0]?.message ?? 'Value not accepted.'} Nothing was saved.`,
  };
}

/**
 * Executes one Quick-Entry command through the same schemas and versioned
 * endpoints the schedules use: values are validated with the schedule schema,
 * then PATCH with If-Match for an existing record or POST for a new one. It never
 * overwrites on a conflict, never touches a locked case, and never applies the
 * Act 1961 deduction catalogue to an Act 2025 case. A claim is recorded as the
 * preparer states it, with evidence NOT_REVIEWED; recording it is not a confirmation.
 */
export async function applyQuickEntry(raw: string, context: EntryContext): Promise<EntryResult> {
  const parsed = parseEntry(raw);
  if (!parsed.ok) return { ok: false, message: parsed.reason };
  if (context.locked) {
    return { ok: false, message: 'This case is locked; the entry was not saved.' };
  }
  const { target, amount } = parsed;

  if (target.kind === 'deduction') {
    if (context.framework === 'ACT_2025') {
      return {
        ok: false,
        message:
          'Deduction codes for the Income-tax Act, 2025 are not available yet, and Act 1961 section codes are not applied to a 2025 case. Nothing was changed.',
      };
    }
    const existing = context.deductions.filter(
      (item) => item.provisionCode === target.provisionCode,
    );
    if (existing.length > 1) {
      return {
        ok: false,
        message: `More than one ${target.label} claim exists; edit it in the sheet.`,
      };
    }
    const [current] = existing;
    let failure: string | null;
    if (current) {
      const checked = deductionScheduleSchema.shape.claimedAmount.safeParse(amount);
      if (!checked.success) return invalid(checked.error);
      failure = await send(
        `${API}/tax-cases/${context.caseId}/deductions/${current.id}`,
        'PATCH',
        { claimedAmount: checked.data },
        current.version,
      );
    } else {
      const checked = deductionScheduleSchema.safeParse({
        provisionCode: target.provisionCode,
        claimedAmount: amount,
        evidenceStatus: 'NOT_REVIEWED',
        sourceDocumentId: '',
        sourceReference: '',
      });
      if (!checked.success) return invalid(checked.error);
      failure = await send(
        `${API}/tax-cases/${context.caseId}/deductions`,
        'POST',
        buildDeductionSchedulePayload(checked.data),
      );
    }
    return failure
      ? { ok: false, message: failure }
      : {
          ok: true,
          message: `${target.label} claimed amount set to ${amount}.`,
          fieldKey: `deduction.${target.provisionCode}.claimedAmount`,
        };
  }

  const existing = context.credits.filter((item) => item.creditType === target.creditType);
  if (existing.length > 1) {
    return {
      ok: false,
      message: `More than one ${target.label} credit exists; edit it in the sheet.`,
    };
  }
  const [current] = existing;
  let failure: string | null;
  if (current) {
    const checked = creditScheduleSchema.shape.amountClaimed.safeParse(amount);
    if (!checked.success) return invalid(checked.error);
    failure = await send(
      `${API}/tax-cases/${context.caseId}/tax-credits/${current.id}`,
      'PATCH',
      { amountClaimed: checked.data },
      current.version,
    );
  } else {
    const checked = creditScheduleSchema.safeParse({
      creditType: target.creditType,
      amountClaimed: amount,
      deductorOrBank: '',
      challanOrReference: '',
      paymentDate: '',
      sourceDocumentId: '',
      sourceReference: '',
    });
    if (!checked.success) return invalid(checked.error);
    failure = await send(
      `${API}/tax-cases/${context.caseId}/tax-credits`,
      'POST',
      buildCreditSchedulePayload(checked.data),
    );
  }
  return failure
    ? { ok: false, message: failure }
    : { ok: true, message: `${target.label} credit claimed set to ${amount}.` };
}
