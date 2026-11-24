import { Module } from '@nestjs/common';
import { ControlPlaneController } from './control-plane.controller.js';

@Module({
  controllers: [ControlPlaneController],
})
export class ControlPlaneModule {}
