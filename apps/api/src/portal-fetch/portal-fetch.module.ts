import { Module } from '@nestjs/common';
import { PortalFetchController } from './portal-fetch.controller.js';

@Module({ controllers: [PortalFetchController] })
export class PortalFetchModule {}
