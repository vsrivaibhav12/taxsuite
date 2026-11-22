import { Controller, Get, Query } from '@nestjs/common';
// Nest injects TaxPeriodService through constructor metadata, which requires the value import.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { TaxPeriodService } from '@taxsuite/application';
import { z } from 'zod';
import { RequirePermission } from '../auth/decorators.js';
import { parse } from '../common/validation.js';

const TaxPeriodListSchema = z.object({
  framework: z.enum(['ACT_1961', 'ACT_2025']).optional(),
  openForNewCases: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

@Controller('tax-periods')
export class TaxPeriodsController {
  constructor(private readonly periods: TaxPeriodService) {}

  @Get()
  @RequirePermission('case:read')
  async list(@Query() query: unknown) {
    const input = parse(TaxPeriodListSchema, query);
    return this.periods.list({
      ...(input.framework !== undefined ? { framework: input.framework } : {}),
      ...(input.openForNewCases !== undefined
        ? { openForNewCases: input.openForNewCases }
        : {}),
    });
  }
}
