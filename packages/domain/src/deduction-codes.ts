/**
 * Controlled internal catalogue of Chapter VI-A deduction identifiers.
 *
 * The catalogue maps a stable internal identifier (stored on a claim) to the
 * label a preparer recognises and to the code the rule engine reads from a
 * release. It carries identifiers only: no cap, rate, eligibility condition or
 * legal citation. Presence in this list is never evidence that a deduction is
 * available for any person, regime or period; that is decided solely by an
 * approved rule release.
 */
export interface DeductionCodeEntry {
  /** Stable identifier stored on the claim. Never changes once issued. */
  readonly internalCode: string;
  /** Label shown to preparers. */
  readonly label: string;
  /** Code a rule release uses for this provision (letters and digits only). */
  readonly engineCode: string;
}

const entry = (internalCode: string, label: string, engineCode: string): DeductionCodeEntry =>
  Object.freeze({ internalCode, label, engineCode });

export const DEDUCTION_CODE_CATALOGUE: readonly DeductionCodeEntry[] = Object.freeze([
  entry('SEC_80C', '80C', '80C'),
  entry('SEC_80CCC', '80CCC', '80CCC'),
  entry('SEC_80CCD_1', '80CCD(1)', '80CCD1'),
  entry('SEC_80CCD_1B', '80CCD(1B)', '80CCD1B'),
  entry('SEC_80CCD_2', '80CCD(2)', '80CCD2'),
  entry('SEC_80D', '80D', '80D'),
  entry('SEC_80DD', '80DD', '80DD'),
  entry('SEC_80DDB', '80DDB', '80DDB'),
  entry('SEC_80E', '80E', '80E'),
  entry('SEC_80EE', '80EE', '80EE'),
  entry('SEC_80EEA', '80EEA', '80EEA'),
  entry('SEC_80EEB', '80EEB', '80EEB'),
  entry('SEC_80G', '80G', '80G'),
  entry('SEC_80GG', '80GG', '80GG'),
  entry('SEC_80GGA', '80GGA', '80GGA'),
  entry('SEC_80GGC', '80GGC', '80GGC'),
  entry('SEC_80TTA', '80TTA', '80TTA'),
  entry('SEC_80TTB', '80TTB', '80TTB'),
  entry('SEC_80U', '80U', '80U'),
  entry('SEC_89', 'Section 89 relief', 'SEC89'),
]);

const BY_INTERNAL = new Map(
  DEDUCTION_CODE_CATALOGUE.map((item) => [item.internalCode, item] as const),
);

export function findDeductionCode(internalCode: string): DeductionCodeEntry | undefined {
  return BY_INTERNAL.get(internalCode.trim().toUpperCase());
}

export function isCatalogueDeductionCode(internalCode: string): boolean {
  return findDeductionCode(internalCode) !== undefined;
}

/**
 * The code the engine matches against a release. A catalogue identifier maps to
 * its engine code; any other value keeps the previous normalisation (letters
 * and digits only, upper case) so already-stored claims behave as before.
 */
export function engineDeductionCode(provisionCode: string): string {
  const known = findDeductionCode(provisionCode);
  if (known) return known.engineCode;
  return provisionCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
}
