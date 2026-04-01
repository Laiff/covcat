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
});
