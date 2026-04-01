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

  describe('edge cases', () => {
    it('handles switch branch type', async () => {
      const switchCoverage = JSON.stringify({
        '/test/switch.ts': {
          path: '/test/switch.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'switch',
              locations: [
                { start: { line: 2 } },
                { start: { line: 3 } },
                { start: { line: 4 } },
              ],
              line: 1,
            },
          },
          s: { '0': 5 },
          f: {},
          b: { '0': [5, 0, 3] },
        },
      });

      const map = await adapter.parse('cov.json', switchCoverage);
      const coverage = map.get('/test/switch.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.branchData!.totalBranches).toBe(3);
      expect(line1.branchData!.coveredBranches).toBe(2);
      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('case 1 never taken');
    });

    it('handles cond-expr branch type', async () => {
      const condExprCoverage = JSON.stringify({
        '/test/ternary.ts': {
          path: '/test/ternary.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 30 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'cond-expr',
              locations: [
                { start: { line: 1 } },
                { start: { line: 1 } },
              ],
              line: 1,
            },
          },
          s: { '0': 10 },
          f: {},
          b: { '0': [10, 0] },
        },
      });

      const map = await adapter.parse('cov.json', condExprCoverage);
      const coverage = map.get('/test/ternary.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('alternate never taken');
    });

    it('handles binary-expr branch type', async () => {
      const binaryExprCoverage = JSON.stringify({
        '/test/binary.ts': {
          path: '/test/binary.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 30 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'binary-expr',
              locations: [
                { start: { line: 1 } },
                { start: { line: 1 } },
              ],
              line: 1,
            },
          },
          s: { '0': 10 },
          f: {},
          b: { '0': [0, 10] },
        },
      });

      const map = await adapter.parse('cov.json', binaryExprCoverage);
      const coverage = map.get('/test/binary.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('operand 0 never taken');
    });

    it('handles unknown branch type with generic descriptions', async () => {
      const unknownBranchCoverage = JSON.stringify({
        '/test/unknown.ts': {
          path: '/test/unknown.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 30 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'unknown-branch-type',
              locations: [
                { start: { line: 1 } },
                { start: { line: 1 } },
              ],
              line: 1,
            },
          },
          s: { '0': 10 },
          f: {},
          b: { '0': [10, 0] },
        },
      });

      const map = await adapter.parse('cov.json', unknownBranchCoverage);
      const coverage = map.get('/test/unknown.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('branch 1 never taken');
    });

    it('derives line hits from statement map when l field is missing', async () => {
      // Create coverage without the optional `l` field
      const noLFieldCoverage = JSON.stringify({
        '/test/nol.ts': {
          path: '/test/nol.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
            '1': { start: { line: 2, column: 0 }, end: { line: 2, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 5, '1': 0 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', noLFieldCoverage);
      const coverage = map.get('/test/nol.ts')!;

      expect(coverage.lines.get(1)!.hitCount).toBe(5);
      expect(coverage.lines.get(2)!.hitCount).toBe(0);
    });

    it('detects JavaScript language from .js extension', async () => {
      const jsCoverage = JSON.stringify({
        '/test/app.js': {
          path: '/test/app.js',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', jsCoverage);
      const coverage = map.get('/test/app.js')!;
      expect(coverage.source.language).toBe('javascript');
    });

    it('detects unknown language for non-JS/TS files', async () => {
      const pyCoverage = JSON.stringify({
        '/test/app.py': {
          path: '/test/app.py',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', pyCoverage);
      const coverage = map.get('/test/app.py')!;
      expect(coverage.source.language).toBe('unknown');
    });

    it('handles multiple branches on same line (merges)', async () => {
      const multiCoverage = JSON.stringify({
        '/test/multi.ts': {
          path: '/test/multi.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 50 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'if',
              locations: [{ start: { line: 1 } }, { start: { line: 1 } }],
              line: 1,
            },
            '1': {
              loc: { start: { line: 1 } },
              type: 'if',
              locations: [{ start: { line: 1 } }, { start: { line: 1 } }],
              line: 1,
            },
          },
          s: { '0': 10 },
          f: {},
          b: { '0': [10, 0], '1': [0, 10] },
        },
      });

      const map = await adapter.parse('cov.json', multiCoverage);
      const coverage = map.get('/test/multi.ts')!;
      const line1 = coverage.lines.get(1)!;

      // Both branches merged: 2+2 = 4 total, 1+1 = 2 covered
      expect(line1.branchData!.totalBranches).toBe(4);
      expect(line1.branchData!.coveredBranches).toBe(2);
      // Descriptions from both branches merged
      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('else never taken');
      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('if-true never taken');
    });

    it('handles function with empty name', async () => {
      const anonCoverage = JSON.stringify({
        '/test/anon.ts': {
          path: '/test/anon.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {
            '0': {
              name: '',
              decl: { start: { line: 1 } },
              loc: { start: { line: 1 }, end: { line: 3 } },
              line: 1,
            },
          },
          branchMap: {},
          s: { '0': 1 },
          f: { '0': 5 },
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', anonCoverage);
      const coverage = map.get('/test/anon.ts')!;
      const line1 = coverage.lines.get(1)!;

      expect(line1.functionEntry).toBeDefined();
      expect(line1.functionEntry!.functionName).toBeNull();
      expect(line1.functionEntry!.hitCount).toBe(5);
    });

    it('handles cond-expr with consequent never taken', async () => {
      const coverage = JSON.stringify({
        '/test/cond.ts': {
          path: '/test/cond.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 30 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'cond-expr',
              locations: [
                { start: { line: 1 } },
                { start: { line: 1 } },
              ],
              line: 1,
            },
          },
          s: { '0': 10 },
          f: {},
          b: { '0': [0, 10] },
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/cond.ts')!;
      const line1 = cov.lines.get(1)!;

      expect(line1.branchData!.uncoveredBranchDescriptions).toContain('consequent never taken');
    });

    it('sets uncoveredBranchDescriptions to null when all branches covered', async () => {
      const coverage = JSON.stringify({
        '/test/allcov.ts': {
          path: '/test/allcov.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 30 } },
          },
          fnMap: {},
          branchMap: {
            '0': {
              loc: { start: { line: 1 } },
              type: 'if',
              locations: [
                { start: { line: 1 } },
                { start: { line: 1 } },
              ],
              line: 1,
            },
          },
          s: { '0': 10 },
          f: {},
          b: { '0': [5, 5] },
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/allcov.ts')!;
      const line1 = cov.lines.get(1)!;

      // All branches covered → descriptions list empty → null stored
      expect(line1.branchData!.totalBranches).toBe(2);
      expect(line1.branchData!.coveredBranches).toBe(2);
      expect(line1.branchData!.uncoveredBranchDescriptions).toBeNull();
    });

    it('handles uncovered function (hitCount 0) in summary', async () => {
      const coverage = JSON.stringify({
        '/test/uncov-fn.ts': {
          path: '/test/uncov-fn.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {
            '0': {
              name: 'unused',
              decl: { start: { line: 1 } },
              loc: { start: { line: 1 }, end: { line: 3 } },
              line: 1,
            },
          },
          branchMap: {},
          s: { '0': 0 },
          f: { '0': 0 },
          b: {},
          l: { '1': 0 },
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/uncov-fn.ts')!;

      expect(cov.summary.functionsTotal).toBe(1);
      expect(cov.summary.functionsCovered).toBe(0);
    });

    it('detects .jsx as javascript', async () => {
      const coverage = JSON.stringify({
        '/test/app.jsx': {
          path: '/test/app.jsx',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/app.jsx')!;
      expect(cov.source.language).toBe('javascript');
    });

    it('detects .tsx as typescript', async () => {
      const coverage = JSON.stringify({
        '/test/app.tsx': {
          path: '/test/app.tsx',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/app.tsx')!;
      expect(cov.source.language).toBe('typescript');
    });

    it('detects .mjs as javascript', async () => {
      const coverage = JSON.stringify({
        '/test/app.mjs': {
          path: '/test/app.mjs',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/app.mjs')!;
      expect(cov.source.language).toBe('javascript');
    });

    it('detects .cjs as javascript', async () => {
      const coverage = JSON.stringify({
        '/test/app.cjs': {
          path: '/test/app.cjs',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
        },
      });

      const map = await adapter.parse('cov.json', coverage);
      const cov = map.get('/test/app.cjs')!;
      expect(cov.source.language).toBe('javascript');
    });
  });
});
