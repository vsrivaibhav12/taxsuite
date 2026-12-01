import { Module } from '@nestjs/common';
import { TdsCrossYearController } from './tds-cross-year.controller.js';

@Module({
  controllers: [TdsCrossYearController],
})
export class TdsCrossYearModule {}
