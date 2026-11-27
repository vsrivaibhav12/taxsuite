import type { ValidationIssue } from '@taxsuite/tax-engine';
import type { ErrorObject, ValidateFunction } from 'ajv';
import Ajv from 'ajv-draft-04';
import {
  SchemaReleaseError,
  assertValidPin,
  sha256Hex,
  type SchemaReleasePin,
} from './schema-release';

export interface PinnedSchemaSource {
  pin: SchemaReleasePin;
  schemaBytes: Buffer | string;
}

export interface StructuralValidationResult {
  passed: boolean;
  issues: ValidationIssue[];
  schemaReleaseId: string;
  schemaSha256: string;
}

function toIssue(error: ErrorObject): ValidationIssue {
  const keyword = error.keyword.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase();
  return {
    code: `SCHEMA_${keyword}`,
    path: error.instancePath || '/',
    message: error.message ?? 'Schema validation failed',
    severity: 'ERROR',
    source: 'JSON_SCHEMA_DRAFT_04',
    keyword: error.keyword,
    ...(error.keyword === 'required' && typeof error.params.missingProperty === 'string'
      ? { missingProperty: error.params.missingProperty }
      : {}),
  };
}

function readSchema(source: PinnedSchemaSource, allowCandidate: boolean): Record<string, unknown> {
  const { pin, schemaBytes } = source;
  assertValidPin(pin);
  if (pin.approvalStatus !== 'APPROVED' && !allowCandidate) {
    throw new SchemaReleaseError(
      'SCHEMA_NOT_APPROVED',
      `Schema release ${pin.schemaReleaseId} is ${pin.approvalStatus}; CA approval is required`,
    );
  }

  const actual = sha256Hex(schemaBytes);
  if (actual !== pin.schemaSha256) {
    throw new SchemaReleaseError(
      'SCHEMA_HASH_MISMATCH',
      `Schema ${pin.schemaFileName} hashes to ${actual}, expected ${pin.schemaSha256}`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      typeof schemaBytes === 'string' ? schemaBytes : schemaBytes.toString('utf8'),
    );
  } catch {
    throw new SchemaReleaseError('SCHEMA_INVALID_JSON', `${pin.schemaFileName} is not valid JSON`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SchemaReleaseError(
      'SCHEMA_INVALID_JSON',
      `${pin.schemaFileName} is not a JSON object`,
    );
  }

  const schema = parsed as Record<string, unknown>;
  const declared = schema.$schema;
  if (typeof declared !== 'string' || !declared.includes('draft-04')) {
    throw new SchemaReleaseError(
      'SCHEMA_NOT_DRAFT_04',
      `${pin.schemaFileName} declares ${String(declared)}; this harness accepts Draft-04 only`,
    );
  }
  return schema;
}

/**
 * Structural validation only. Department business rules are a separate
 * contract (ADR-027) and are never evaluated inside this class.
 */
export class Draft04StructuralValidator {
  private readonly compiled: ValidateFunction;
  private readonly pin: SchemaReleasePin;

  constructor(source: PinnedSchemaSource, options: { allowCandidate?: boolean } = {}) {
    const schema = readSchema(source, options.allowCandidate === true);
    const ajv = new Ajv({ allErrors: true, strict: false, verbose: false });
    try {
      this.compiled = ajv.compile(schema);
    } catch (error) {
      throw new SchemaReleaseError(
        'SCHEMA_INVALID_JSON',
        `Draft-04 compilation failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.pin = source.pin;
  }

  validate(payload: unknown): StructuralValidationResult {
    const passed = this.compiled(payload);
    const issues = passed ? [] : (this.compiled.errors ?? []).map(toIssue);
    return {
      passed,
      issues,
      schemaReleaseId: this.pin.schemaReleaseId,
      schemaSha256: this.pin.schemaSha256,
    };
  }
}
