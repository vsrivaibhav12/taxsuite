import { describe, expect, it } from 'vitest';
import { StageGraph, type Stage } from './graph';

const stage = (id: string, deps: string[], compute: Stage<number>['compute']): Stage<number> => ({
  id,
  deps,
  compute,
});

describe('StageGraph', () => {
  const runs: string[] = [];
  const graph = () =>
    new StageGraph<number>([
      stage('salary', [], () => 100),
      stage('other', [], () => 20),
      stage('gti', ['salary', 'other'], (i) => {
        runs.push('gti');
        return (i['salary'] as number) + (i['other'] as number);
      }),
      stage('tax', ['gti'], (i) => {
        runs.push('tax');
        return (i['gti'] as number) * 2;
      }),
      stage('unrelated', ['other'], (i) => {
        runs.push('unrelated');
        return (i['other'] as number) + 1;
      }),
    ]);

  it('evaluates in dependency order and every stage once', () => {
    runs.length = 0;
    const result = graph().evaluate();
    expect(result.values).toMatchObject({ gti: 120, tax: 240, unrelated: 21 });
    expect(result.computed.indexOf('gti')).toBeGreaterThan(result.computed.indexOf('salary'));
    expect(result.computed.indexOf('tax')).toBeGreaterThan(result.computed.indexOf('gti'));
  });

  it('reuses branches whose inputs did not change', () => {
    const g = graph();
    const first = g.evaluate();
    runs.length = 0;
    const second = g.reevaluate(first, { salary: 150 });
    expect(second.values).toMatchObject({ gti: 170, tax: 340, unrelated: 21 });
    expect(second.computed).toEqual(['gti', 'tax']);
    expect(runs).not.toContain('unrelated');
  });

  it('stops propagating when a recomputed stage lands on the same value', () => {
    const g = new StageGraph<number>([
      stage('a', [], () => 1),
      stage('clamped', ['a'], (i) => Math.min(i['a'] as number, 5)),
      stage('after', ['clamped'], (i) => (i['clamped'] as number) + 1),
    ]);
    const first = g.evaluate();
    const second = g.reevaluate(first, { a: 9 });
    const third = g.reevaluate(second, { a: 12 });
    expect(second.computed).toEqual(['clamped', 'after']);
    expect(third.computed).toEqual(['clamped']);
  });

  it('rejects cycles, duplicates and unknown dependencies', () => {
    expect(
      () => new StageGraph<number>([stage('a', ['b'], () => 1), stage('b', ['a'], () => 1)]),
    ).toThrow(/Cycle/);
    expect(
      () => new StageGraph<number>([stage('a', [], () => 1), stage('a', [], () => 2)]),
    ).toThrow(/Duplicate/);
    expect(() => new StageGraph<number>([stage('a', ['zzz'], () => 1)])).toThrow(/Unknown stage/);
  });
});
