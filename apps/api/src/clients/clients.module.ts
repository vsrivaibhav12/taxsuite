import { Module } from '@nestjs/common';
import { ClientsController } from './clients.controller.js';
import { FirmMembersController } from './firm-members.controller.js';
import { TaxpayerIdentityController } from './taxpayer-identity.controller.js';
import { TaxpayerProfileController } from './taxpayer-profile.controller.js';

@Module({
  controllers: [ClientsController, FirmMembersController, TaxpayerProfileController, TaxpayerIdentityController],
})
export class ClientsModule {}
