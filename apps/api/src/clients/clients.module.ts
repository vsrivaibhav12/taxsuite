import { Module } from '@nestjs/common';
import { ClientsController } from './clients.controller.js';
import { TaxpayerProfileController } from './taxpayer-profile.controller.js';

@Module({
  controllers: [ClientsController, TaxpayerProfileController],
})
export class ClientsModule {}
