import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IstanbulAdapter } from '../../src/adapters/istanbul.js';
import { LcovAdapter } from '../../src/adapters/lcov.js';
import { renderAnnotatedSource } from '../../src/renderer/renderer.js';
import type { FileCoverage, LineCoverage, BranchData } from '../../src/core/types.js';

const COV_FIXTURE = resolve(import.meta.dirname, '../fixtures/coverage-final.json');
const LCOV_FIXTURE = resolve(import.meta.dirname, '../fixtures/sample.lcov');
const SRC_FIXTURE = resolve(import.meta.dirname, '../fixtures/utils.ts');

describe('LNCAF Renderer', () => {
  it('renders plain output without coverage', () => {
    const source = ['const x = 1;', 'const y = 2;', 'export { x, y };'];
    const output = renderAnnotatedSource(source, null);

    expect(output).toContain('1->const x = 1;');
    expect(output).toContain('2->const y = 2;');
    expect(output).toContain('3->export { x, y };');
  });

  it('renders compact tier with correct gutter markers', async () => {
    const adapter = new IstanbulAdapter();
    const covContent = readFileSync(COV_FIXTURE, 'utf-8');
    const map = await adapter.parse(COV_FIXTURE, covContent);
    const coverage = map.get('/project/src/utils.ts')!;

    const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, { tier: 'compact' });

    // Should have legend
    expect(output).toContain('// cov: | covered  . uncovered  ? partial branch');

    // Line 1: covered function entry
    expect(output).toMatch(/[|?]\s+1->/);

    // Line 4: uncovered (throw)
    expect(output).toMatch(/\.\s+4->/);

    // Line 12: covered (return)
    expect(output).toMatch(/\|\s+12->/);
  });

  it('renders standard tier with branch annotations', async () => {
    const adapter = new IstanbulAdapter();
    const covContent = readFileSync(COV_FIXTURE, 'utf-8');
    const map = await adapter.parse(COV_FIXTURE, covContent);
    const coverage = map.get('/project/src/utils.ts')!;

    const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, { tier: 'standard' });

    // Should have standard header with file name and stats
    expect(output).toContain('/* COV:');
    expect(output).toContain('lines:');
    expect(output).toContain('branches:');

    // Should have function marker
    expect(output).toContain('[FN+]');

    // Should have branch annotations
    expect(output).toMatch(/\[branch:.*never taken\]/);

    // Should have uncovered markers (.)
    expect(output).toContain('.');
  });

  it('renders verbose tier with hit counts', async () => {
    const adapter = new IstanbulAdapter();
    const covContent = readFileSync(COV_FIXTURE, 'utf-8');
    const map = await adapter.parse(COV_FIXTURE, covContent);
    const coverage = map.get('/project/src/utils.ts')!;

    const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, {
      tier: 'verbose',
      showHitCounts: true,
    });

    // Should include hit counts
    expect(output).toContain('[FN+:42]');
  });

  describe('non-executable lines', () => {
    it('renders space gutter for lines not in coverage map', async () => {
      const adapter = new IstanbulAdapter();
      const covContent = readFileSync(COV_FIXTURE, 'utf-8');
      const map = await adapter.parse(COV_FIXTURE, covContent);
      const coverage = map.get('/project/src/utils.ts')!;

      // Source has 13 lines, but not all are in coverage map (e.g., line 2 and 13)
      const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
      const output = renderAnnotatedSource(sourceLines, coverage, { tier: 'compact' });
      const lines = output.split('\n');

      // Line 2 (blank or comment-ish) should have space gutter if not in coverage
      // Find a line in the compact output that starts with space (non-executable)
      const hasSpaceGutter = lines.some(l => l.startsWith('  ') && l.includes('->'));
      expect(hasSpaceGutter).toBe(true);
    });

    it('handles non-executable lines in standard tier', async () => {
      const adapter = new IstanbulAdapter();
      const covContent = readFileSync(COV_FIXTURE, 'utf-8');
      const map = await adapter.parse(COV_FIXTURE, covContent);
      const coverage = map.get('/project/src/utils.ts')!;

      const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
      const output = renderAnnotatedSource(sourceLines, coverage, { tier: 'standard' });

      // Non-executable lines should have wider padding (no gutter char)
      expect(output).toBeDefined();
      expect(output.split('\n').length).toBeGreaterThan(5);
    });
  });

  describe('verbose tier uncovered ranges', () => {
    it('includes top gaps in verbose legend', async () => {
      const adapter = new IstanbulAdapter();
      const covContent = readFileSync(COV_FIXTURE, 'utf-8');
      const map = await adapter.parse(COV_FIXTURE, covContent);
      const coverage = map.get('/project/src/utils.ts')!;

      const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
      const output = renderAnnotatedSource(sourceLines, coverage, {
        tier: 'verbose',
        showHitCounts: true,
      });

      // Verbose legend should include "Top gaps:" with ranges like L4-5
      expect(output).toContain('Top gaps:');
      expect(output).toMatch(/L\d+(-\d+)?/);
    });

    it('shows verbose hit counts on covered lines', async () => {
      const adapter = new IstanbulAdapter();
      const covContent = readFileSync(COV_FIXTURE, 'utf-8');
      const map = await adapter.parse(COV_FIXTURE, covContent);
      const coverage = map.get('/project/src/utils.ts')!;

      const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
      const output = renderAnnotatedSource(sourceLines, coverage, {
        tier: 'verbose',
        showHitCounts: true,
      });

      // Should have hit count format like |:42
      expect(output).toMatch(/\|:\d+/);
    });
  });

  describe('branch suffix with ratio-only fallback', () => {
    it('renders ratio-only format when uncoveredBranchDescriptions is null', async () => {
      // LCOV adapter produces null uncoveredBranchDescriptions
      const adapter = new LcovAdapter();
      const covContent = readFileSync(LCOV_FIXTURE, 'utf-8');
      const map = await adapter.parse(LCOV_FIXTURE, covContent);
      const coverage = map.get('/project/src/math.ts')!;

      const sourceLines = [
        'export function add(a: number, b: number): number {',
        '  return a + b;',
        '}',
        '',
        '// Divides a by b, returns 0 if b is 0',
        'export function divide(a: number, b: number): number {',
        '  if (b === 0) {',
        '    return 0;',
        '  }',
        '  return a / b;',
        '}',
      ];
      const output = renderAnnotatedSource(sourceLines, coverage, {
        tier: 'standard',
        showBranchDetails: true,
      });

      // LCOV has ratio-only branches, should render as [branch: x/y taken]
      expect(output).toMatch(/\[branch: \d+\/\d+ taken\]/);
    });

    it('renders "both paths uncovered" when coveredBranches is 0 and totalBranches is 2', () => {
      // Create synthetic coverage with zero covered branches
      const lines = new Map<number, LineCoverage>();
      const branchData: BranchData = {
        totalBranches: 2,
        coveredBranches: 0,
        uncoveredBranchDescriptions: null,
      };
      lines.set(1, {
        lineNumber: 1,
        hitCount: 1, // line is hit but branches are not (partial)
        isExecutable: true,
        hasBranches: true,
        branchData,
        functionEntry: null,
      });

      const coverage: FileCoverage = {
        filePath: '/test/file.ts',
        sourceHash: null,
        collectedAt: null,
        source: { language: 'typescript', tool: 'unknown', sourceFormat: 'lcov' },
        lines,
        summary: {
          linesTotal: 1,
          linesCovered: 1,
          branchesTotal: 2,
          branchesCovered: 0,
          functionsTotal: 0,
          functionsCovered: 0,
        },
      };

      const output = renderAnnotatedSource(
        ['if (x) { y(); } else { z(); }'],
        coverage,
        { tier: 'standard', showBranchDetails: true },
      );

      expect(output).toContain('[branch: both paths uncovered]');
    });

    it('renders "all N branches uncovered" when totalBranches > 2', () => {
      const lines = new Map<number, LineCoverage>();
      const branchData: BranchData = {
        totalBranches: 4,
        coveredBranches: 0,
        uncoveredBranchDescriptions: null,
      };
      lines.set(1, {
        lineNumber: 1,
        hitCount: 1,
        isExecutable: true,
        hasBranches: true,
        branchData,
        functionEntry: null,
      });

      const coverage: FileCoverage = {
        filePath: '/test/file.ts',
        sourceHash: null,
        collectedAt: null,
        source: { language: 'typescript', tool: 'unknown', sourceFormat: 'lcov' },
        lines,
        summary: {
          linesTotal: 1,
          linesCovered: 1,
          branchesTotal: 4,
          branchesCovered: 0,
          functionsTotal: 0,
          functionsCovered: 0,
        },
      };

      const output = renderAnnotatedSource(
        ['switch (x) { case 1: break; case 2: break; case 3: break; default: break; }'],
        coverage,
        { tier: 'standard', showBranchDetails: true },
      );

      expect(output).toContain('[branch: all 4 branches uncovered]');
    });
  });

  describe('uncovered function marker', () => {
    it('renders [FN-] for uncovered function entry', () => {
      const lines = new Map<number, LineCoverage>();
      lines.set(1, {
        lineNumber: 1,
        hitCount: 0,
        isExecutable: true,
        hasBranches: false,
        branchData: null,
        functionEntry: {
          functionName: 'unusedFn',
          hitCount: 0,
          endLine: 3,
          isSynthetic: false,
        },
      });

      const coverage: FileCoverage = {
        filePath: '/test/file.ts',
        sourceHash: null,
        collectedAt: null,
        source: { language: 'typescript', tool: 'istanbul', sourceFormat: 'istanbul-json' },
        lines,
        summary: {
          linesTotal: 1, linesCovered: 0,
          branchesTotal: 0, branchesCovered: 0,
          functionsTotal: 1, functionsCovered: 0,
        },
      };

      const output = renderAnnotatedSource(
        ['function unusedFn() {'],
        coverage,
        { tier: 'standard' },
      );

      expect(output).toContain('[FN-]');
    });
  });

  describe('legend with zero totals', () => {
    it('renders 0% when linesTotal and branchesTotal are 0', () => {
      const lines = new Map<number, LineCoverage>();
      const coverage: FileCoverage = {
        filePath: '/test/empty.ts',
        sourceHash: null,
        collectedAt: new Date('2025-01-15'),
        source: { language: 'typescript', tool: 'istanbul', sourceFormat: 'istanbul-json' },
        lines,
        summary: {
          linesTotal: 0, linesCovered: 0,
          branchesTotal: 0, branchesCovered: 0,
          functionsTotal: 0, functionsCovered: 0,
        },
      };

      const output = renderAnnotatedSource(['// empty file'], coverage, { tier: 'standard' });

      expect(output).toContain('lines: 0/0 (0%)');
      expect(output).toContain('branches: 0/0 (0%)');
      expect(output).toContain('2025-01-15');
    });
  });

  describe('long line padding for branch suffix', () => {
    it('adds extra spaces instead of padding when line is longer than 60 chars', () => {
      const lines = new Map<number, LineCoverage>();
      const branchData: BranchData = {
        totalBranches: 2,
        coveredBranches: 1,
        uncoveredBranchDescriptions: ['else never taken'],
      };
      lines.set(1, {
        lineNumber: 1,
        hitCount: 5,
        isExecutable: true,
        hasBranches: true,
        branchData,
        functionEntry: null,
      });

      const coverage: FileCoverage = {
        filePath: '/test/file.ts',
        sourceHash: null,
        collectedAt: null,
        source: { language: 'typescript', tool: 'istanbul', sourceFormat: 'istanbul-json' },
        lines,
        summary: {
          linesTotal: 1, linesCovered: 1,
          branchesTotal: 2, branchesCovered: 1,
          functionsTotal: 0, functionsCovered: 0,
        },
      };

      // A very long source line (>60 chars)
      const longLine = 'if (someVeryLongConditionThatMakesTheLineExceed60Characters && anotherLongCondition) {';
      const output = renderAnnotatedSource(
        [longLine],
        coverage,
        { tier: 'standard', showBranchDetails: true },
      );

      // Should contain the branch annotation after the long line with extra spaces
      expect(output).toContain('[branch: else never taken]');
      // The line + 2 spaces + branch suffix
      expect(output).toContain(longLine + '  [branch: else never taken]');
    });
  });
});
