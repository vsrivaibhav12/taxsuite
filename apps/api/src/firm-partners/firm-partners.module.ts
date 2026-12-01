import { Module } from '@nestjs/common';
import { FirmPartnersController } from './firm-partners.controller.js';

@Module({
  controllers: [FirmPartnersController],
})
export class FirmPartnersModule {}
