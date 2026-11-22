import { Module } from '@nestjs/common';
import {
  DeductionClaimsController,
  IncomeItemsController,
  InputRevisionsController,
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
    InputRevisionsController,
    DeductionClaimsController,
    TaxCreditsController,
    TaxElectionsController,
    TaxFactsController,
    InputSnapshotsController,
    ReconciliationsController,
  ],
})
export class TaxInputsModule {}
