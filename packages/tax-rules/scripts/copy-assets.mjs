import { copyFile } from 'node:fs/promises';
import { URL } from 'node:url';

await copyFile(
  new URL('../src/rule-metadata.schema.json', import.meta.url),
  new URL('../dist/rule-metadata.schema.json', import.meta.url),
);
