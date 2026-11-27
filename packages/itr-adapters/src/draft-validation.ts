import type { ValidationIssue } from '@taxsuite/tax-engine';
import type { MappingEntry, MappingStatus } from './itr1-ay2026-27';

/**
 * INCOMPLETE_MAPPING: the schema wants a value the draft does not carry yet (identity, bank,
 * verification, unmapped schedules). Expected while the mapping is a candidate.
 * SCHEMA_DEFECT: a value the adapter did emit is the wrong type, format or shape. Not expected.
 */
export type DraftIssueCategory = 'INCOMPLETE_MAPPING' | 'SCHEMA_DEFECT';

export interface ClassifiedDraftIssue {
  code: string;
  /** RFC 6901 pointer to the instance the schema rule applies to. */
  path: string;
  /** RFC 6901 pointer to the exact location at fault; for a missing property, the property. */
  pointer: string;
  message: string;
  category: DraftIssueCategory;
  /** Mapping status of the field at `pointer`, when the adapter tracks that field. */
  mappingStatus?: MappingStatus;
}

function escapePointerToken(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

/**
 * Reporting only. Nothing is fixed or filled in, and no tax value reads a JSON property name
 * (R5): this looks at validation output, never at computation input.
 */
export function classifyDraftIssues(
  issues: readonly ValidationIssue[],
  mapping: readonly MappingEntry[],
): ClassifiedDraftIssue[] {
  const byPath = new Map(mapping.map((entry) => [entry.path, entry.status] as const));
  return issues.map((issue) => {
    const path = issue.path && issue.path !== '' ? issue.path : '/';
    const missing = issue.keyword === 'required' ? issue.missingProperty : undefined;
    const base = path === '/' ? '' : path;
    const pointer = missing !== undefined ? `${base}/${escapePointerToken(missing)}` : path;
    const mappingStatus = byPath.get(pointer);
    return {
      code: issue.code,
      path,
      pointer,
      message: issue.message,
      category: issue.keyword === 'required' ? 'INCOMPLETE_MAPPING' : 'SCHEMA_DEFECT',
      ...(mappingStatus ? { mappingStatus } : {}),
    };
  });
}
