import { Module } from '@nestjs/common';
import { IntimationsController } from './intimations.controller.js';

@Module({
  controllers: [IntimationsController],
})
export class IntimationsModule {}
