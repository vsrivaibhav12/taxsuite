import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ClientsModule } from './clients/clients.module.js';
import { ComputationsModule } from './computations/computations.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { HealthModule } from './health/health.module.js';
import { PersistenceModule } from './persistence/persistence.module.js';
import { TaxCasesModule } from './tax-cases/tax-cases.module.js';
import { TaxInputsModule } from './tax-inputs/tax-inputs.module.js';

@Module({
  imports: [
    AuthModule,
    PersistenceModule,
    HealthModule,
    ClientsModule,
    TaxCasesModule,
    DocumentsModule,
    TaxInputsModule,
    ComputationsModule,
  ],
})
export class AppModule {}
