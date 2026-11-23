import { Module } from '@nestjs/common';
import { ReturnDraftsController } from './return-drafts.controller.js';
import { ReturnDraftService } from './return-drafts.service.js';

@Module({
  controllers: [ReturnDraftsController],
  providers: [ReturnDraftService],
})
export class ReturnsModule {}
