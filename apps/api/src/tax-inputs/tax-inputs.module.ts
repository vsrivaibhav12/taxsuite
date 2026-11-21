import { Module } from '@nestjs/common';
import {
  DeductionClaimsController,
  IncomeItemsController,
  TaxCreditsController,
  TaxElectionsController,
} from './tax-inputs.controller.js';
import {
  InputSnapshotsController,
  ReconciliationsController,
  TaxFactsController,
} from './tax-facts.controller.js';

@Module({
  controllers: [
    IncomeItemsController,
    DeductionClaimsController,
    TaxCreditsController,
    TaxElectionsController,
    TaxFactsController,
    InputSnapshotsController,
    ReconciliationsController,
  ],
})
export class TaxInputsModule {}
