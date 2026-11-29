import { Module } from '@nestjs/common';
import { ReturnsModule } from '../returns/returns.module.js';
import { TaxInputsModule } from '../tax-inputs/tax-inputs.module.js';
import { CanvasController } from './canvas.controller.js';

@Module({
  imports: [TaxInputsModule, ReturnsModule],
  controllers: [CanvasController],
})
export class CanvasModule {}
