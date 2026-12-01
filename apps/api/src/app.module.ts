import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { ClientsModule } from './clients/clients.module.js';
import { ComputationsModule } from './computations/computations.module.js';
import { ControlPlaneModule } from './control-plane/control-plane.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { HealthModule } from './health/health.module.js';
import { BooksModule } from './books/books.module.js';
import { NoticesModule } from './notices/notices.module.js';
import { IntimationsModule } from './intimations/intimations.module.js';
import { TdsCrossYearModule } from './tds-cross-year/tds-cross-year.module.js';
import { FirmPartnersModule } from './firm-partners/firm-partners.module.js';
import { PersistenceModule } from './persistence/persistence.module.js';
import { PracticeOpsModule } from './practice-ops/practice-ops.module.js';
import { PortalFetchModule } from './portal-fetch/portal-fetch.module.js';
import { CanvasModule } from './canvas/canvas.module.js';
import { ReturnsModule } from './returns/returns.module.js';
import { TaxCasesModule } from './tax-cases/tax-cases.module.js';
import { TaxInputsModule } from './tax-inputs/tax-inputs.module.js';
import { TaxPeriodsModule } from './tax-periods/tax-periods.module.js';

@Module({
  imports: [
    AuthModule,
    PersistenceModule,
    HealthModule,
    ClientsModule,
    TaxCasesModule,
    TaxPeriodsModule,
    DocumentsModule,
    TaxInputsModule,
    ComputationsModule,
    ControlPlaneModule,
    ReturnsModule,
    CanvasModule,
    PracticeOpsModule,
    PortalFetchModule,
    BooksModule,
    NoticesModule,
    IntimationsModule,
    TdsCrossYearModule,
    FirmPartnersModule,
  ],
})
export class AppModule {}
