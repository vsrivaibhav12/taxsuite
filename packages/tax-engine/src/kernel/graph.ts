/**
 * A small, pure dependency graph for tax stages (item 1).
 *
 * Each stage names the stages it reads and a pure function of their values. `evaluate` computes
 * every stage once, in dependency order; `reevaluate` takes new values for some stages and
 * recomputes only the stages downstream of a value that actually changed, reusing the rest.
 * It reads no clock, database, network or filesystem (R6). Values are compared with a caller
 * supplied equality (decimal strings for money), never by object identity alone.
 *
 * This is a kernel for live-edit previews and explanations. It does not replace
 * `computeTaxCase`, which remains the only authoritative entry point; a graph result is only
 * ever trusted after a differential test shows it equals the engine's.
 */
export interface Stage<V> {
  id: string;
  deps: readonly string[];
  compute: (inputs: Readonly<Record<string, V>>) => V;
}

export interface Evaluation<V> {
  values: Readonly<Record<string, V>>;
  /** Stage ids computed in this pass, in the order they ran. */
  computed: readonly string[];
}

export class StageGraph<V> {
  private readonly stages = new Map<string, Stage<V>>();
  private order: string[] = [];

  constructor(
    stages: readonly Stage<V>[],
    private readonly equal: (a: V, b: V) => boolean = (a, b) => a === b,
  ) {
    for (const stage of stages) {
      if (this.stages.has(stage.id)) throw new Error(`Duplicate stage ${stage.id}`);
      this.stages.set(stage.id, stage);
    }
    this.order = this.topologicalOrder();
  }

  private topologicalOrder(): string[] {
    const ordered: string[] = [];
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (id: string, path: readonly string[]): void => {
      if (state.get(id) === 'done') return;
      if (state.get(id) === 'visiting') {
        throw new Error(`Cycle in stage graph: ${[...path, id].join(' -> ')}`);
      }
      const stage = this.stages.get(id);
      if (!stage) throw new Error(`Unknown stage ${id} (needed by ${path.at(-1) ?? 'root'})`);
      state.set(id, 'visiting');
      for (const dep of stage.deps) visit(dep, [...path, id]);
      state.set(id, 'done');
      ordered.push(id);
    };
    for (const id of this.stages.keys()) visit(id, []);
    return ordered;
  }

  /** Stage ids in the order they are evaluated. */
  get evaluationOrder(): readonly string[] {
    return this.order;
  }

  evaluate(): Evaluation<V> {
    const values: Record<string, V> = {};
    for (const id of this.order) {
      values[id] = this.run(id, values);
    }
    return { values, computed: [...this.order] };
  }

  /**
   * Recomputes after `overrides` replace the output of some stages (typically leaf inputs).
   * A stage reruns only when one of its dependencies changed value, so an unchanged branch is
   * reused exactly as it was.
   */
  reevaluate(previous: Evaluation<V>, overrides: Readonly<Record<string, V>>): Evaluation<V> {
    const values: Record<string, V> = {};
    const changed = new Set<string>();
    const computed: string[] = [];
    for (const id of this.order) {
      const stage = this.stages.get(id) as Stage<V>;
      const prior = previous.values[id] as V;
      let next: V;
      if (id in overrides) {
        next = overrides[id] as V;
      } else if (stage.deps.some((dep) => changed.has(dep))) {
        next = this.run(id, values);
        computed.push(id);
      } else {
        next = prior;
      }
      if (!this.equal(prior, next)) changed.add(id);
      values[id] = next;
    }
    return { values, computed };
  }

  private run(id: string, values: Readonly<Record<string, V>>): V {
    const stage = this.stages.get(id) as Stage<V>;
    const inputs: Record<string, V> = {};
    for (const dep of stage.deps) inputs[dep] = values[dep] as V;
    return stage.compute(inputs);
  }
}
