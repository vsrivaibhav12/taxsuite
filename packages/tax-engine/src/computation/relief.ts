import { engineDeductionCode, type DeductionClaim, type TaxCaseInput } from '@taxsuite/domain';
import { formatDecimal, parseMoney, type Decimal } from '../money';
import type { CalculationTraceBuilder } from '../trace';
import type { IssueCollector } from './blockers';
import { safeMoney } from './salary';

const SECTION_89_ENGINE_CODE = engineDeductionCode('SEC_89');

export interface Section89Relief {
  allowed: Decimal;
  sourceFactIds: string[];
}

/**
 * Transcribed section 89 relief only. The amount is read from the claim; the
 * engine does not yet compute the relief from Form 10E arrears. The relief is
 * allowed only when the evidence is supported and the claim does not exceed the
 * tax before relief.
 */
export function computeSection89Relief(args: {
  input: TaxCaseInput;
  taxBeforeRelief: Decimal;
  trace: CalculationTraceBuilder;
  issues: IssueCollector;
}): Section89Relief {
  const { input, taxBeforeRelief, trace, issues } = args;
  const claims = input.deductions.filter(
    (claim) => engineDeductionCode(claim.provisionCode) === SECTION_89_ENGINE_CODE,
  );

  let allowed = parseMoney('0');
  const sourceFactIds: string[] = [];

  for (const claim of claims) {
    sourceFactIds.push(claim.id);
    if (claim.evidenceStatus === 'UNSUPPORTED') {
      issues.warning(
        'SECTION_89_EVIDENCE_UNSUPPORTED',
        `section 89 relief ${claim.id} has unsupported evidence and was excluded`,
        `deductions[${claim.id}]`,
      );
      continue;
    }

    const claimedAmount = safeMoney(
      claim.claimedAmount,
      `deductions[${claim.id}].claimedAmount`,
      issues,
    );
    if (claim.approvedAmount !== undefined) {
      const approved = safeMoney(
        claim.approvedAmount,
        `deductions[${claim.id}].approvedAmount`,
        issues,
      );
      if (approved.greaterThan(claimedAmount)) {
        issues.blocker(
          'INVALID_DEDUCTION_APPROVAL',
          `section 89 relief ${claim.id} approves more than was claimed`,
          `deductions[${claim.id}]`,
        );
      }
      allowed = allowed.plus(approved);
    } else {
      allowed = allowed.plus(claimedAmount);
    }
  }

  if (allowed.greaterThan(taxBeforeRelief)) {
    issues.warning(
      'SECTION_89_EXCEEDS_TAX',
      `section 89 relief ${formatDecimal(allowed)} exceeds tax before relief ${formatDecimal(taxBeforeRelief)} and was capped`,
    );
    allowed = taxBeforeRelief;
  }

  trace.add({
    lineCode: 'RELIEF.SECTION_89',
    label: 'Relief under section 89',
    amount: formatDecimal(allowed),
    method: 'transcribed relief from recorded Form 10E / arrears claim',
    legalProvision: 'Income-tax Act, 1961 s.89',
    sourceFactIds,
    explanation:
      claims.length === 0
        ? 'No section 89 relief is recorded.'
        : `Section 89 relief of ${formatDecimal(allowed)} allowed against tax before relief of ${formatDecimal(taxBeforeRelief)}.`,
  });

  return { allowed, sourceFactIds };
}

export function isSection89Claim(claim: DeductionClaim): boolean {
  return engineDeductionCode(claim.provisionCode) === SECTION_89_ENGINE_CODE;
}
