import type { CalculationTraceLine, DecimalString, UUID } from '@taxsuite/domain';

export interface TraceStep {
  lineCode: string;
  label: string;
  amount?: DecimalString;
  method?: string;
  legalProvision?: string;
  ruleParameterCode?: string;
  sourceFactIds?: readonly UUID[];
  explanation: string;
}

export class TraceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TraceError';
  }
}

/**
 * Collects the explanation of a computation. The builder cannot invent amounts:
 * callers must supply the value and the explanation, and every line keeps its
 * position so the persisted trace is reproducible.
 */
export class CalculationTraceBuilder {
  private readonly lines: CalculationTraceLine[] = [];
  private sealed = false;

  add(step: TraceStep): this {
    if (this.sealed) {
      throw new TraceError('Trace is sealed; create a new builder per computation');
    }
    if (!step.lineCode.trim()) throw new TraceError('lineCode is required');
    if (!step.label.trim()) throw new TraceError('label is required');
    if (!step.explanation.trim()) throw new TraceError('explanation is required');

    this.lines.push({
      lineCode: step.lineCode,
      label: step.label,
      amount: step.amount,
      method: step.method,
      legalProvision: step.legalProvision,
      ruleParameterCode: step.ruleParameterCode,
      sourceFactIds: [...(step.sourceFactIds ?? [])],
      explanation: step.explanation,
      sequence: this.lines.length + 1,
    });
    return this;
  }

  addMany(steps: readonly TraceStep[]): this {
    for (const step of steps) this.add(step);
    return this;
  }

  /** Returns an immutable snapshot; the builder is sealed afterwards. */
  build(): readonly CalculationTraceLine[] {
    this.sealed = true;
    return Object.freeze(
      this.lines.map((line) =>
        Object.freeze({
          ...line,
          // The domain contract declares a mutable array; the runtime copy is frozen.
          sourceFactIds: Object.freeze([...line.sourceFactIds]) as string[],
        }),
      ),
    );
  }
}
