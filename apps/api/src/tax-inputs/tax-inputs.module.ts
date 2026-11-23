import { Module } from '@nestjs/common';
import {
  DeductionClaimsController,
  IncomeItemsController,
  InputRevisionsController,
  TaxCreditsController,
  TaxElectionsController,
} from './tax-inputs.controller.js';
import {
  CaseReadinessController,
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
    CaseReadinessController,
    ReconciliationsController,
  ],
})
export class TaxInputsModule {}
