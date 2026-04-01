import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IstanbulAdapter } from '../../src/adapters/istanbul.js';

const FIXTURE_PATH = resolve(import.meta.dirname, '../fixtures/coverage-final.json');

describe('IstanbulAdapter', () => {
  const adapter = new IstanbulAdapter();

  it('detects Istanbul JSON format', () => {
    expect(adapter.canParse('coverage-final.json', '{"statementMap"')).toBe(true);
    expect(adapter.canParse('coverage.json', '{"s":')).toBe(true);
    expect(adapter.canParse('data.xml', '<coverage')).toBe(false);
  });

  it('parses coverage-final.json fixture', async () => {
    const content = readFileSync(FIXTURE_PATH, 'utf-8');
    const map = await adapter.parse(FIXTURE_PATH, content);

    expect(map.size).toBe(1);
    const coverage = map.get('/project/src/utils.ts');
    expect(coverage).toBeDefined();

    // Verify line coverage
    const line1 = coverage!.lines.get(1);
    expect(line1).toBeDefined();
    expect(line1!.hitCount).toBe(42);
    expect(line1!.functionEntry).toBeDefined();
    expect(line1!.functionEntry!.functionName).toBe('processOrder');
    expect(line1!.functionEntry!.hitCount).toBe(42);

    // Uncovered line
    const line4 = coverage!.lines.get(4);
    expect(line4).toBeDefined();
    expect(line4!.hitCount).toBe(0);

    // Branch data on line 3 (if statement)
    const line3 = coverage!.lines.get(3);
    expect(line3).toBeDefined();
    expect(line3!.branchData).toBeDefined();
    expect(line3!.branchData!.totalBranches).toBe(2);
    expect(line3!.branchData!.coveredBranches).toBe(1);
    expect(line3!.branchData!.uncoveredBranchDescriptions).toContain('if-true never taken');

    // Branch data on line 7 (if statement)
    const line7 = coverage!.lines.get(7);
    expect(line7).toBeDefined();
    expect(line7!.branchData).toBeDefined();
    expect(line7!.branchData!.totalBranches).toBe(2);
    expect(line7!.branchData!.coveredBranches).toBe(1);
    expect(line7!.branchData!.uncoveredBranchDescriptions).toContain('else never taken');
  });

  it('computes correct summary', async () => {
    const content = readFileSync(FIXTURE_PATH, 'utf-8');
    const map = await adapter.parse(FIXTURE_PATH, content);
    const coverage = map.get('/project/src/utils.ts')!;
    const s = coverage.summary;

    expect(s.linesTotal).toBeGreaterThan(0);
    expect(s.linesCovered).toBeLessThan(s.linesTotal);
    expect(s.branchesTotal).toBe(4);
    expect(s.branchesCovered).toBe(2);
    expect(s.functionsTotal).toBe(1);
    expect(s.functionsCovered).toBe(1);
  });
});
