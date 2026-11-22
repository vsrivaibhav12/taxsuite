export type IssueSeverity = 'INFO' | 'WARNING' | 'BLOCKER';

export interface ComputationIssue {
  code: string;
  message: string;
  severity: IssueSeverity;
  path?: string;
}

/**
 * Collects every reason a computation must not be relied on. Modules never
 * throw for missing rule data: they record a blocker and keep their arithmetic
 * total, so one run reports every gap instead of only the first one.
 */
export class IssueCollector {
  private readonly issues: ComputationIssue[] = [];

  add(issue: ComputationIssue): void {
    this.issues.push(issue);
  }

  blocker(code: string, message: string, path?: string): void {
    this.add({ code, message, severity: 'BLOCKER', path });
  }

  warning(code: string, message: string, path?: string): void {
    this.add({ code, message, severity: 'WARNING', path });
  }

  info(code: string, message: string, path?: string): void {
    this.add({ code, message, severity: 'INFO', path });
  }

  hasBlockers(): boolean {
    return this.issues.some((issue) => issue.severity === 'BLOCKER');
  }

  list(): readonly ComputationIssue[] {
    return this.issues;
  }
}

export class ComputationBlockedError extends Error {
  readonly issues: readonly ComputationIssue[];

  constructor(issues: readonly ComputationIssue[]) {
    const blockers = issues.filter((issue) => issue.severity === 'BLOCKER');
    super(
      `Tax computation blocked:\n${blockers.map((issue) => `${issue.code}: ${issue.message}`).join('\n')}`,
    );
    this.name = 'ComputationBlockedError';
    this.issues = blockers;
  }
}

export class EngineCompatibilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineCompatibilityError';
  }
}
