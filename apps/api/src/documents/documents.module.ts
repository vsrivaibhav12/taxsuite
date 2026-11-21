import { Module } from '@nestjs/common';
import {
  CaseDocumentsController,
  DocumentUploadsController,
  DocumentsController,
  JobsController,
} from './documents.controller.js';

@Module({
  controllers: [
    CaseDocumentsController,
    DocumentUploadsController,
    DocumentsController,
    JobsController,
  ],
})
export class DocumentsModule {}
