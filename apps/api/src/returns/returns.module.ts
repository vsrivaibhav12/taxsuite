import { Module } from '@nestjs/common';
import {
  FirmExpressPolicyController,
  ReturnPackageExpressController,
} from './express-mode.controller.js';
import { ExpressModeService } from './express-mode.service.js';
import { FilingRecordsService } from './filing-records.service.js';
import { ReturnDraftsController } from './return-drafts.controller.js';
import { ReturnDraftService } from './return-drafts.service.js';
import { ReturnPackagesLifecycleController } from './return-packages-lifecycle.controller.js';
import { ReturnPackagesController } from './return-packages.controller.js';
import { ReturnPackagesService } from './return-packages.service.js';

@Module({
  controllers: [
    ReturnDraftsController,
    ReturnPackagesController,
    ReturnPackagesLifecycleController,
    ReturnPackageExpressController,
    FirmExpressPolicyController,
  ],
  providers: [ReturnDraftService, ReturnPackagesService, FilingRecordsService, ExpressModeService],
  exports: [ReturnPackagesService],
})
export class ReturnsModule {}
