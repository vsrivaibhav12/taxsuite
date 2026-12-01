export * from './itr1-ay2026-27';
export { buildItr2Ay2026_27Draft } from './itr2-ay2026-27';

export * from './draft-validation';
export { checkPortalRules } from './portal-rules';
export type { PortalRuleViolation } from './portal-rules';
export { PORTAL_BUSINESS_RULES, PORTAL_ARITHMETIC_BUSINESS_RULE } from './portal-rules-business';
export type { PortalValidationRelease } from './portal-rules-business';
export {
  ITR1_IMPLEMENTED_SERIALS,
  ITR1_SERIAL_BUSINESS_RULES,
  ITR4_IMPLEMENTED_SERIALS,
  ITR4_SERIAL_BUSINESS_RULES,
  ITR1_VALIDATION_CATALOGUE,
  ITR4_VALIDATION_CATALOGUE,
  catalogueCoverage,
  catalogueFor,
} from './validation-catalogue';
export type {
  CatalogueCoverage,
  ValidationCatalogue,
  ValidationCatalogueEntry,
  ValidationCategory,
} from './validation-catalogue';
export { checkCategoryBD, ITR1_CATEGORY_BD_BUSINESS_RULES } from './portal-rules-warnings';
export { checkCategoryBDItr4, ITR4_CATEGORY_BD_BUSINESS_RULES } from './portal-rules-warnings-itr4';
export type { CategoryFinding } from './portal-rules-warnings';
export {
  buildFilingPack,
  buildPresumptiveSummary,
  buildRegimeComparison,
  payloadSha256,
} from './filing-pack';
export type {
  FilingPack,
  FilingPackInput,
  PresumptiveSummaryRow,
  RegimeComparisonReport,
  RegimeComparisonRow,
} from './filing-pack';
export { buildItr3Ay2026_27Draft } from './itr3-ay2026-27';
export * from './round-trip';
export { buildItr5Ay2026_27Draft } from './itr5-ay2026-27';
export type {
  Itr5AuditInfo,
  Itr5BankAccount,
  Itr5DraftInput,
  Itr5DraftResult,
  Itr5FirmIdentity,
  Itr5Partner,
  Itr5Verification,
} from './itr5-ay2026-27';
