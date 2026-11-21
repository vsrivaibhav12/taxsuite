import Ajv, { type ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';
import type { SVMDTaxSuiteRuleMetadata as RuleMetadata } from './rule-metadata.generated';
import schema from './rule-metadata.schema.json';

export type { SVMDTaxSuiteRuleMetadata as RuleMetadata } from './rule-metadata.generated';
export type { LegalSource, FormSource } from './rule-metadata.generated';

export interface RuleMetadataIssue {
  path: string;
  message: string;
}

const ajv = new Ajv({ allErrors: true, strict: true });
addFormats(ajv);
const validateSchema = ajv.compile<RuleMetadata>(schema);

const FRAMEWORK_PERIOD = {
  ACT_1961: { kind: 'ASSESSMENT_YEAR', prefix: 'AY' },
  ACT_2025: { kind: 'TAX_YEAR', prefix: 'TY' },
} satisfies Record<
  RuleMetadata['framework'],
  {
    kind: RuleMetadata['period_kind'];
    prefix: 'AY' | 'TY';
  }
>;

export function validateRuleMetadata(value: unknown): RuleMetadataIssue[] {
  if (!validateSchema(value)) {
    return (validateSchema.errors ?? [])
      .filter((error) => error.keyword !== 'if')
      .map(formatAjvError);
  }

  const rule = value as RuleMetadata;
  const issues: RuleMetadataIssue[] = [];
  const expected = FRAMEWORK_PERIOD[rule.framework];

  if (rule.period_kind !== expected.kind) {
    issues.push({
      path: '/period_kind',
      message: `${rule.framework} requires period_kind ${expected.kind}`,
    });
  }

  if (!rule.period_code.startsWith(expected.prefix)) {
    issues.push({
      path: '/period_code',
      message: `${expected.kind} requires a ${expected.prefix}YYYY-YY period code`,
    });
  }

  const idPrefix = `${rule.framework.replace('_', '')}.${rule.period_code}.`;
  if (!rule.rule_id.startsWith(idPrefix)) {
    issues.push({
      path: '/rule_id',
      message: `rule_id must start with ${idPrefix}`,
    });
  }

  if (rule.effective_to !== null && rule.effective_to < rule.effective_from) {
    issues.push({
      path: '/effective_to',
      message: 'effective_to must not precede effective_from',
    });
  }

  rule.legal_sources.forEach((source, index) => {
    const path = `/legal_sources/${index}`;
    if (source.effective_to !== null && source.effective_to < source.effective_from) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'source effective_to must not precede its effective_from',
      });
    }
    if (rule.effective_to !== null && source.effective_from > rule.effective_to) {
      issues.push({
        path: `${path}/effective_from`,
        message: 'legal source takes effect after the rule period ends',
      });
    }
    if (source.effective_to !== null && source.effective_to < rule.effective_from) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'legal source expired before the rule takes effect',
      });
    }
  });

  rule.form_sources.forEach((form, index) => {
    if (form.validation_release.toLowerCase() === 'latest') {
      issues.push({
        path: `/form_sources/${index}/validation_release`,
        message: 'validation_release must be pinned, not "latest"',
      });
    }
    if (form.schema_release.toLowerCase() === 'latest') {
      issues.push({
        path: `/form_sources/${index}/schema_release`,
        message: 'schema_release must be pinned, not "latest"',
      });
    }
  });

  return issues;
}

function formatAjvError(error: ErrorObject): RuleMetadataIssue {
  const path = error.instancePath || '/';
  switch (error.keyword) {
    case 'additionalProperties':
      return {
        path,
        message: `unknown property "${String(error.params['additionalProperty'])}"`,
      };
    case 'enum':
      return {
        path,
        message: `must be one of: ${(error.params['allowedValues'] as unknown[]).join(', ')}`,
      };
    case 'required':
      return {
        path,
        message: `missing required property "${String(error.params['missingProperty'])}"`,
      };
    default:
      return { path, message: error.message ?? 'invalid value' };
  }
}
