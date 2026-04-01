import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LcovAdapter } from '../../src/adapters/lcov.js';

const FIXTURE_PATH = resolve(import.meta.dirname, '../fixtures/sample.lcov');

describe('LcovAdapter', () => {
  const adapter = new LcovAdapter();

  it('detects LCOV format', () => {
    expect(adapter.canParse('lcov.info', 'TN:')).toBe(true);
    expect(adapter.canParse('coverage.lcov', '')).toBe(true);
    expect(adapter.canParse('data.json', '{"key"')).toBe(false);
  });

  it('parses lcov.info fixture', async () => {
    const content = readFileSync(FIXTURE_PATH, 'utf-8');
    const map = await adapter.parse(FIXTURE_PATH, content);

    expect(map.size).toBe(1);
    const coverage = map.get('/project/src/math.ts');
    expect(coverage).toBeDefined();

    // Line 1: add function, hit 10 times
    const line1 = coverage!.lines.get(1);
    expect(line1).toBeDefined();
    expect(line1!.hitCount).toBe(10);
    expect(line1!.functionEntry).toBeDefined();
    expect(line1!.functionEntry!.functionName).toBe('add');
    expect(line1!.functionEntry!.hitCount).toBe(10);

    // Line 7: branch with partial coverage
    const line7 = coverage!.lines.get(7);
    expect(line7).toBeDefined();
    expect(line7!.hitCount).toBe(3);
    expect(line7!.branchData).toBeDefined();
    expect(line7!.branchData!.totalBranches).toBe(2);
    expect(line7!.branchData!.coveredBranches).toBe(1);
    // LCOV has no directional branch descriptions
    expect(line7!.branchData!.uncoveredBranchDescriptions).toBeNull();

    // Line 8: uncovered
    const line8 = coverage!.lines.get(8);
    expect(line8).toBeDefined();
    expect(line8!.hitCount).toBe(0);
  });

  it('computes correct summary', async () => {
    const content = readFileSync(FIXTURE_PATH, 'utf-8');
    const map = await adapter.parse(FIXTURE_PATH, content);
    const coverage = map.get('/project/src/math.ts')!;
    const s = coverage.summary;

    expect(s.linesTotal).toBe(8);
    expect(s.linesCovered).toBe(6);
    expect(s.branchesTotal).toBe(2);
    expect(s.branchesCovered).toBe(1);
    expect(s.functionsTotal).toBe(2);
    expect(s.functionsCovered).toBe(2);
  });
});
