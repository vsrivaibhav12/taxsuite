import { Module } from '@nestjs/common';
import { TaxPeriodsController } from './tax-periods.controller.js';

@Module({
  controllers: [TaxPeriodsController],
})
export class TaxPeriodsModule {}
