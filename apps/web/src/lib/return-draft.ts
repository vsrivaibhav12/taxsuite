import type { components } from '@taxsuite/api-client';

export type ReturnDraft = components['schemas']['ReturnDraft'];
type MappingEntry = ReturnDraft['mapping'][number];
type Issue = ReturnDraft['validation']['issues'][number];

/** `/ITR/ITR1/` through `/ITR/ITR4/`: the form root every draft pointer starts with. */
const ROOT_PATTERN = /^\/ITR\/ITR[1-4]\//;

/** A draft pointer without its form root, for compact display. */
export function stripFormRoot(pointer: string): string {
  return pointer.replace(ROOT_PATTERN, '');
}

/** Plain-language meaning of each mapping status, shown beside the coverage table. */
export const MAPPING_STATUS_LABEL: Record<MappingEntry['status'], string> = {
  MAPPED_DIRECT: 'Filled from one computed value',
  MAPPED_DERIVED: 'Filled from arithmetic on computed values',
  ROUNDING_POLICY_REQUIRED: 'Left empty — has paise and no rounding policy is approved',
  SOURCE_NOT_ASSERTED: 'Left empty — the computation did not assert it',
  NO_SOURCE: 'Left empty — nothing in the case holds this yet',
};

export function isFilled(entry: MappingEntry): boolean {
  return entry.status === 'MAPPED_DIRECT' || entry.status === 'MAPPED_DERIVED';
}

/** The form section a JSON pointer belongs to, for example `ITR1_IncomeDeductions` or `ScheduleS`. */
export function sectionOf(pointer: string): string {
  if (!ROOT_PATTERN.test(pointer)) return 'Document';
  const [section] = stripFormRoot(pointer).split('/');
  return section || 'Document';
}

export interface SectionSummary {
  section: string;
  filled: number;
  empty: number;
  /** Schema errors reported inside this section. */
  schemaIssues: number;
}

/** One row per form section so a reviewer sees where the draft is thin. */
export function summariseSections(draft: ReturnDraft): SectionSummary[] {
  const rows = new Map<string, SectionSummary>();
  const row = (section: string): SectionSummary => {
    let found = rows.get(section);
    if (!found) {
      found = { section, filled: 0, empty: 0, schemaIssues: 0 };
      rows.set(section, found);
    }
    return found;
  };
  for (const entry of draft.mapping) {
    const target = row(sectionOf(entry.path));
    if (isFilled(entry)) target.filled += 1;
    else target.empty += 1;
  }
  for (const issue of draft.validation.issues) row(sectionOf(issue.path)).schemaIssues += 1;
  return [...rows.values()].sort((a, b) => a.section.localeCompare(b.section));
}

export function groupIssuesBySection(issues: readonly Issue[]): Array<[string, Issue[]]> {
  const groups = new Map<string, Issue[]>();
  for (const issue of issues) {
    const section = sectionOf(issue.path);
    groups.set(section, [...(groups.get(section) ?? []), issue]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

/** Reasons export is unavailable, taken from the gates that are still open. */
export function openGateLabels(draft: ReturnDraft): string[] {
  return draft.gates.filter((gate) => gate.status === 'OPEN').map((gate) => gate.label);
}
