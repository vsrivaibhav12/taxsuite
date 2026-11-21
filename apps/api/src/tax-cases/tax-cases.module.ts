import { Module } from '@nestjs/common';
import { TaxCasesController } from './tax-cases.controller.js';

@Module({
  controllers: [TaxCasesController],
})
export class TaxCasesModule {}
