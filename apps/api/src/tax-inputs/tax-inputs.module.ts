import { Module } from '@nestjs/common';
import { CapitalLossesService, type WorkflowRepository } from '@taxsuite/application';
import { WORKFLOW_REPOSITORY } from '../persistence/persistence.module.js';
import {
  CapitalLossCarryForwardController,
  CapitalLossCarryForwardService,
} from './capital-loss-carry-forward.js';
import {
  CapitalTransactionsController,
  LossesController,
  PgCapitalLossesRepository,
} from './capital-losses.controller.js';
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
    CapitalTransactionsController,
    LossesController,
    InputRevisionsController,
    DeductionClaimsController,
    TaxCreditsController,
    TaxElectionsController,
    TaxFactsController,
    InputSnapshotsController,
    CaseReadinessController,
    ReconciliationsController,
    CapitalLossCarryForwardController,
  ],
  providers: [
    CapitalLossCarryForwardService,
    PgCapitalLossesRepository,
    {
      provide: CapitalLossesService,
      useFactory: (repository: PgCapitalLossesRepository, workflow: WorkflowRepository) =>
        new CapitalLossesService(repository, workflow),
      inject: [PgCapitalLossesRepository, WORKFLOW_REPOSITORY],
    },
  ],
  exports: [CapitalLossesService],
})
export class TaxInputsModule {}
