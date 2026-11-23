import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveSchemaDir } from './return-drafts.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));

describe('resolveSchemaDir', () => {
  it('finds the archived schema folder from any depth below the repository', () => {
    const found = resolveSchemaDir(path.join(here, 'deeper', 'still'), undefined);
    expect(found.endsWith(path.join('04_Forms_and_Schemas', 'AY_2026_27', 'ITR_1'))).toBe(true);
  });

  it('prefers ITR_SCHEMA_DIR when it is set', () => {
    expect(resolveSchemaDir(here, path.join(tmpdir(), 'custom-schemas'))).toBe(
      path.resolve(tmpdir(), 'custom-schemas'),
    );
  });

  it('fails clearly when no knowledge base exists above the start folder', () => {
    const isolated = mkdtempSync(path.join(tmpdir(), 'no-kb-'));
    mkdirSync(path.join(isolated, 'a', 'b'), { recursive: true });
    try {
      expect(() => resolveSchemaDir(path.join(isolated, 'a', 'b'), undefined)).toThrow(
        /ITR_SCHEMA_DIR/,
      );
    } finally {
      rmSync(isolated, { recursive: true, force: true });
    }
  });
});
