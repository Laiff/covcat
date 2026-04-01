import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { runPipeline } from '../../src/cli/pipeline.js';
import type { PipelineOptions } from '../../src/cli/pipeline.js';

// Fixture paths
const ISTANBUL_FIXTURE = resolve(import.meta.dirname, '../fixtures/coverage-final.json');
const LCOV_FIXTURE = resolve(import.meta.dirname, '../fixtures/sample.lcov');
const UTILS_FIXTURE = resolve(import.meta.dirname, '../fixtures/utils.ts');
const MATH_FIXTURE = resolve(import.meta.dirname, '../fixtures/math.ts');

describe('runPipeline', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'covcat-pipeline-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  const defaultOptions: PipelineOptions = {
    tier: 'standard',
  };

  describe('with Istanbul coverage', () => {
    it('produces annotated output with LNCAF markers', async () => {
      const result = await runPipeline(UTILS_FIXTURE, {
        ...defaultOptions,
        coveragePath: ISTANBUL_FIXTURE,
      });

      expect(result.hasCoverage).toBe(true);
      expect(result.coverageFilePath).toBe(ISTANBUL_FIXTURE);
      expect(result.output).toContain('COV:');
      expect(result.output).toContain('[FN+]');
      expect(result.output).toContain('[branch:');
      expect(result.summary).toBeDefined();
      expect(result.parseTimeMs).toBeGreaterThanOrEqual(0);
    });

    it('has correct summary percentages', async () => {
      const result = await runPipeline(UTILS_FIXTURE, {
        ...defaultOptions,
        coveragePath: ISTANBUL_FIXTURE,
      });

      expect(result.summary).toBeDefined();
      expect(result.summary!.linesTotal).toBeGreaterThan(0);
      expect(result.summary!.linesCovered).toBeLessThan(result.summary!.linesTotal);
      // linePct should be a string with one decimal
      expect(result.summary!.linePct).toMatch(/^\d+\.\d$/);
      expect(result.summary!.branchPct).toMatch(/^\d+\.\d$/);
    });

    it('works with compact tier', async () => {
      const result = await runPipeline(UTILS_FIXTURE, {
        tier: 'compact',
        coveragePath: ISTANBUL_FIXTURE,
      });

      expect(result.hasCoverage).toBe(true);
      expect(result.output).toContain('// cov:');
    });

    it('works with verbose tier and hit counts', async () => {
      const result = await runPipeline(UTILS_FIXTURE, {
        tier: 'verbose',
        coveragePath: ISTANBUL_FIXTURE,
        showHitCounts: true,
      });

      expect(result.hasCoverage).toBe(true);
      expect(result.output).toContain('[FN+:42]');
    });
  });

  describe('with LCOV coverage', () => {
    it('produces annotated output using LCOV adapter', async () => {
      const result = await runPipeline(MATH_FIXTURE, {
        ...defaultOptions,
        coveragePath: LCOV_FIXTURE,
      });

      expect(result.hasCoverage).toBe(true);
      expect(result.coverageFilePath).toBe(LCOV_FIXTURE);
      expect(result.output).toContain('COV:');
      expect(result.summary).toBeDefined();
      expect(result.summary!.linesTotal).toBe(8);
      expect(result.summary!.linesCovered).toBe(6);
    });
  });

  describe('without coverage', () => {
    it('renders plain numbered lines when no coverage found', async () => {
      // Create a source file in a temp dir with no coverage file nearby
      const srcFile = join(tmpDir, 'nocov.ts');
      writeFileSync(srcFile, 'const x = 1;\nconst y = 2;\n');

      const result = await runPipeline(srcFile, defaultOptions);

      expect(result.hasCoverage).toBe(false);
      expect(result.coverageFilePath).toBeUndefined();
      expect(result.summary).toBeUndefined();
      expect(result.output).toContain('1->');
      expect(result.output).toContain('2->');
      expect(result.parseTimeMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe('path matching', () => {
    it('matches by suffix fallback when absolute paths differ', async () => {
      // The Istanbul fixture has paths like /project/src/utils.ts
      // Our fixture file is at test/fixtures/utils.ts - different path
      // The suffix matcher tries the last 3 path segments
      // Create a file whose last 3 segments match: src/utils.ts
      const srcDir = join(tmpDir, 'project', 'src');
      mkdirSync(srcDir, { recursive: true });

      const srcFile = join(srcDir, 'utils.ts');
      writeFileSync(srcFile, readFileSync(UTILS_FIXTURE, 'utf-8'));

      const result = await runPipeline(srcFile, {
        ...defaultOptions,
        coveragePath: ISTANBUL_FIXTURE,
      });

      // Should find coverage via suffix match (src/utils.ts matches /project/src/utils.ts)
      expect(result.hasCoverage).toBe(true);
      expect(result.summary).toBeDefined();
    });

    it('matches by filename only as last resort', async () => {
      // Create a file at a completely different path but same filename
      const srcDir = join(tmpDir, 'completely', 'different', 'dir');
      mkdirSync(srcDir, { recursive: true });

      const srcFile = join(srcDir, 'utils.ts');
      writeFileSync(srcFile, readFileSync(UTILS_FIXTURE, 'utf-8'));

      const result = await runPipeline(srcFile, {
        ...defaultOptions,
        coveragePath: ISTANBUL_FIXTURE,
      });

      // Should find coverage via filename-only fallback
      expect(result.hasCoverage).toBe(true);
      expect(result.summary).toBeDefined();
    });
  });

  describe('error handling', () => {
    it('throws when source file does not exist', async () => {
      const fakePath = join(tmpDir, 'nonexistent.ts');

      await expect(
        runPipeline(fakePath, defaultOptions),
      ).rejects.toThrow('Source file not found');
    });
  });

  describe('adapter detection failure', () => {
    it('falls back to plain output when adapter cannot parse coverage', async () => {
      // Create a coverage file that's not Istanbul or LCOV
      const badCov = join(tmpDir, 'coverage.xml');
      writeFileSync(badCov, '<coverage><not-json></not-json></coverage>');

      const srcFile = join(tmpDir, 'source.ts');
      writeFileSync(srcFile, 'const x = 1;\n');

      const result = await runPipeline(srcFile, {
        ...defaultOptions,
        coveragePath: badCov,
      });

      expect(result.hasCoverage).toBe(false);
    });
  });

  describe('explicit options defaults', () => {
    it('uses provided additionalCandidates and maxDepth', async () => {
      const srcFile = join(tmpDir, 'opts.ts');
      writeFileSync(srcFile, 'const x = 1;\n');

      const result = await runPipeline(srcFile, {
        tier: 'standard',
        additionalCandidates: ['nonexistent/coverage.json'],
        maxDepth: 3,
      });

      expect(result.hasCoverage).toBe(false);
      expect(result.output).toContain('1->');
    });

    it('passes showBranchDetails=false and showHitCounts=true', async () => {
      const result = await runPipeline(UTILS_FIXTURE, {
        tier: 'verbose',
        coveragePath: ISTANBUL_FIXTURE,
        showBranchDetails: false,
        showHitCounts: true,
      });

      expect(result.hasCoverage).toBe(true);
      // With showBranchDetails=false, no branch annotations should appear
      expect(result.output).not.toContain('[branch:');
      // showHitCounts=true in verbose should show hit counts
      expect(result.output).toContain('[FN+:42]');
    });
  });

  describe('summary with zero totals', () => {
    it('returns summary with 0.0 percentages for empty coverage', async () => {
      // Create a coverage file where the source has no executable lines
      const covContent = JSON.stringify({
        [resolve(tmpDir, 'empty.ts')]: {
          path: resolve(tmpDir, 'empty.ts'),
          statementMap: {},
          fnMap: {},
          branchMap: {},
          s: {},
          f: {},
          b: {},
          l: {},
        },
      });
      const covFile = join(tmpDir, 'coverage-final.json');
      writeFileSync(covFile, covContent);

      const srcFile = join(tmpDir, 'empty.ts');
      writeFileSync(srcFile, '// empty\n');

      const result = await runPipeline(srcFile, {
        tier: 'standard',
        coveragePath: covFile,
      });

      // Coverage found but no executable lines
      expect(result.hasCoverage).toBe(true);
      expect(result.summary).toBeDefined();
      expect(result.summary!.linePct).toBe('0.0');
      expect(result.summary!.branchPct).toBe('0.0');
      expect(result.summary!.linesTotal).toBe(0);
      expect(result.summary!.linesCovered).toBe(0);
    });
  });

  describe('coverage found but no match for source file', () => {
    it('returns hasCoverage false when no path matches', async () => {
      // Coverage file maps a completely different file
      const covContent = JSON.stringify({
        '/completely/different/file.ts': {
          path: '/completely/different/file.ts',
          statementMap: {
            '0': { start: { line: 1, column: 0 }, end: { line: 1, column: 20 } },
          },
          fnMap: {},
          branchMap: {},
          s: { '0': 1 },
          f: {},
          b: {},
          l: { '1': 1 },
        },
      });
      const covFile = join(tmpDir, 'coverage-final.json');
      writeFileSync(covFile, covContent);

      // Source file has a name that won't match by suffix or filename
      const srcFile = join(tmpDir, 'unique_no_match_xyz.ts');
      writeFileSync(srcFile, 'const x = 1;\n');

      const result = await runPipeline(srcFile, {
        tier: 'standard',
        coveragePath: covFile,
      });

      // Coverage file was found but no path matched the source
      expect(result.hasCoverage).toBe(false);
      expect(result.coverageFilePath).toBe(resolve(covFile));
    });
  });
});
