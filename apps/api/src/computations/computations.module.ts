import { Module } from '@nestjs/common';
import { ComputationsController, RuleReleasesController } from './computations.controller.js';

@Module({
  controllers: [ComputationsController, RuleReleasesController],
})
export class ComputationsModule {}
