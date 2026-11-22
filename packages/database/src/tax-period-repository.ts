import type { LawFramework, PeriodKind } from '@taxsuite/domain';
import type { TaxPeriodDirectory, TaxPeriodListQuery, TaxPeriodRecord } from '@taxsuite/application';
import type { Pool } from 'pg';

interface TaxPeriodRow {
  id: string;
  framework: LawFramework;
  period_kind: PeriodKind;
  period_code: string;
  period_start: string;
  period_end: string;
  assessment_year_label: string | null;
  tax_year_label: string | null;
  is_open_for_new_cases: boolean;
}

function toIsoDate(value: string): string {
  return value.slice(0, 10);
}

export class PgTaxPeriodRepository implements TaxPeriodDirectory {
  constructor(private readonly pool: Pool) {}

  async list(query: TaxPeriodListQuery): Promise<TaxPeriodRecord[]> {
    const { rows } = await this.pool.query<TaxPeriodRow>(
      `SELECT id, framework, period_kind, period_code, period_start::text AS period_start,
              period_end::text AS period_end,
              assessment_year_label, tax_year_label, is_open_for_new_cases
         FROM tax_periods
        WHERE ($1::law_framework IS NULL OR framework = $1)
          AND ($2::boolean IS NULL OR is_open_for_new_cases = $2)
        ORDER BY period_start DESC, period_code`,
      [query.framework ?? null, query.openForNewCases ?? null],
    );
    return rows.map((row) => ({
      id: row.id,
      framework: row.framework,
      periodKind: row.period_kind,
      periodCode: row.period_code,
      periodStart: toIsoDate(row.period_start),
      periodEnd: toIsoDate(row.period_end),
      assessmentYearLabel: row.assessment_year_label,
      taxYearLabel: row.tax_year_label,
      isOpenForNewCases: row.is_open_for_new_cases,
    }));
  }
}
