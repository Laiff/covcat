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

  describe('edge cases', () => {
    it('handles BRDA with dash (-) taken value', async () => {
      const lcovContent = [
        'TN:test',
        'SF:/test/file.ts',
        'DA:1,5',
        'DA:2,5',
        'BRDA:1,0,0,5',
        'BRDA:1,0,1,-',
        'BRF:2',
        'BRH:1',
        'LF:2',
        'LH:2',
        'end_of_record',
      ].join('\n');

      const map = await adapter.parse('lcov.info', lcovContent);
      const coverage = map.get('/test/file.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.branchData!.totalBranches).toBe(2);
      expect(line1.branchData!.coveredBranches).toBe(1);
    });

    it('handles function names with commas', async () => {
      const lcovContent = [
        'TN:test',
        'SF:/test/file.ts',
        'FN:1,foo,bar',
        'FNDA:3,foo,bar',
        'FNF:1',
        'FNH:1',
        'DA:1,3',
        'LF:1',
        'LH:1',
        'end_of_record',
      ].join('\n');

      const map = await adapter.parse('lcov.info', lcovContent);
      const coverage = map.get('/test/file.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.functionEntry).toBeDefined();
      // Function name should be "foo,bar" (joined by comma)
      expect(line1.functionEntry!.functionName).toBe('foo,bar');
      expect(line1.functionEntry!.hitCount).toBe(3);
    });

    it('handles multiple SF records (multiple files)', async () => {
      const lcovContent = [
        'TN:test',
        'SF:/test/a.ts',
        'DA:1,10',
        'LF:1',
        'LH:1',
        'end_of_record',
        'TN:test',
        'SF:/test/b.ts',
        'DA:1,5',
        'DA:2,0',
        'LF:2',
        'LH:1',
        'end_of_record',
      ].join('\n');

      const map = await adapter.parse('lcov.info', lcovContent);
      expect(map.size).toBe(2);
      expect(map.get('/test/a.ts')).toBeDefined();
      expect(map.get('/test/b.ts')).toBeDefined();
      expect(map.get('/test/a.ts')!.lines.get(1)!.hitCount).toBe(10);
      expect(map.get('/test/b.ts')!.lines.get(2)!.hitCount).toBe(0);
    });

    it('handles empty records gracefully', async () => {
      const lcovContent = 'end_of_record\n\nend_of_record';

      const map = await adapter.parse('lcov.info', lcovContent);
      expect(map.size).toBe(0);
    });

    it('handles record with no SF line (returns null for record)', async () => {
      const lcovContent = [
        'TN:test',
        'DA:1,5',
        'end_of_record',
      ].join('\n');

      const map = await adapter.parse('lcov.info', lcovContent);
      expect(map.size).toBe(0);
    });

    it('detects LCOV by \\nSF: in content preview', () => {
      expect(adapter.canParse('data.txt', 'header\nSF:/test/file.ts')).toBe(true);
    });

    it('detects LCOV by .info extension regardless of content', () => {
      expect(adapter.canParse('coverage.info', '')).toBe(true);
    });

    it('handles uncovered function (FNDA count 0) in summary', async () => {
      const lcovContent = [
        'TN:test',
        'SF:/test/fn.ts',
        'FN:1,covered',
        'FN:5,uncovered',
        'FNDA:3,covered',
        'FNDA:0,uncovered',
        'FNF:2',
        'FNH:1',
        'DA:1,3',
        'DA:5,0',
        'LF:2',
        'LH:1',
        'end_of_record',
      ].join('\n');

      const map = await adapter.parse('lcov.info', lcovContent);
      const coverage = map.get('/test/fn.ts')!;

      expect(coverage.summary.functionsTotal).toBe(2);
      expect(coverage.summary.functionsCovered).toBe(1);
    });

    it('handles FNDA with hitCount for function whose FN was not provided', async () => {
      const lcovContent = [
        'TN:test',
        'SF:/test/orphan.ts',
        'FNDA:5,orphanFn',
        'DA:1,5',
        'LF:1',
        'LH:1',
        'end_of_record',
      ].join('\n');

      const map = await adapter.parse('lcov.info', lcovContent);
      const coverage = map.get('/test/orphan.ts')!;

      // orphanFn has FNDA but no FN line, so no fnByLine entry
      expect(coverage.lines.get(1)!.functionEntry).toBeNull();
    });
  });
});
