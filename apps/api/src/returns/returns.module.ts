import { Module } from '@nestjs/common';
import { ReturnDraftsController } from './return-drafts.controller.js';
import { ReturnDraftService } from './return-drafts.service.js';
import { ReturnPackagesController } from './return-packages.controller.js';
import { ReturnPackagesService } from './return-packages.service.js';

@Module({
  controllers: [ReturnDraftsController, ReturnPackagesController],
  providers: [ReturnDraftService, ReturnPackagesService],
})
export class ReturnsModule {}
