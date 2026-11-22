import { Module } from '@nestjs/common';
import { ComputationsController } from './computations.controller.js';

@Module({
  controllers: [ComputationsController],
})
export class ComputationsModule {}
