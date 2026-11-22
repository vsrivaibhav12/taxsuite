import type { LawFramework } from '@taxsuite/domain';
import type { TaxPeriodRecord } from './tax-cases';

export interface TaxPeriodListQuery {
  framework?: LawFramework;
  openForNewCases?: boolean;
}

/** Read-only directory of statutory periods. Reference data is not firm-scoped. */
export interface TaxPeriodDirectory {
  list(query: TaxPeriodListQuery): Promise<TaxPeriodRecord[]>;
}

export class TaxPeriodService {
  constructor(private readonly directory: TaxPeriodDirectory) {}

  async list(query: TaxPeriodListQuery): Promise<{ items: TaxPeriodRecord[] }> {
    return { items: await this.directory.list(query) };
  }
}
