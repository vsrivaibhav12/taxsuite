import { Module } from '@nestjs/common';
import { PracticeOpsService, type AuditLog } from '@taxsuite/application';
import {
  PgPracticeOpsRepository,
  PracticeOpsController,
} from './practice-ops.controller.js';

@Module({
  controllers: [PracticeOpsController],
  providers: [
    PgPracticeOpsRepository,
    {
      provide: PracticeOpsService,
      useFactory: (repository: PgPracticeOpsRepository, audit: AuditLog) =>
        new PracticeOpsService(repository, audit),
      inject: [PgPracticeOpsRepository, 'AUDIT_LOG'],
    },
  ],
})
export class PracticeOpsModule {}
