import { describe, it, expect, beforeEach } from 'vitest';
import type { FileCoverageMap, FileCoverage, LineCoverage } from '../../src/core/types.js';
import { CoverageCache } from '../../src/daemon/cache.js';

function createMockLineCoverage(lineNumber: number, hitCount: number): LineCoverage {
  return {
    lineNumber,
    hitCount,
    isExecutable: true,
    hasBranches: false,
    branchData: null,
    functionEntry: null,
  };
}

function createMockFileCoverage(filePath: string, lineCount: number): FileCoverage {
  const lines = new Map<number, LineCoverage>();
  for (let i = 1; i <= lineCount; i++) {
    lines.set(i, createMockLineCoverage(i, i % 2 === 0 ? 1 : 0));
  }
  return {
    filePath,
    sourceHash: null,
    collectedAt: null,
    source: { language: 'typescript', tool: 'istanbul', sourceFormat: 'istanbul-json' },
    lines,
    summary: {
      linesTotal: lineCount,
      linesCovered: Math.floor(lineCount / 2),
      branchesTotal: 0,
      branchesCovered: 0,
      functionsTotal: 1,
      functionsCovered: 1,
    },
  };
}

function createMockCoverageMap(entries: Array<[string, number]>): FileCoverageMap {
  const map: FileCoverageMap = new Map();
  for (const [filePath, lineCount] of entries) {
    map.set(filePath, createMockFileCoverage(filePath, lineCount));
  }
  return map;
}

describe('CoverageCache', () => {
  let cache: CoverageCache;

  beforeEach(() => {
    cache = new CoverageCache();
  });

  describe('basic operations', () => {
    it('starts with size 0', () => {
      expect(cache.size).toBe(0);
      expect(cache.memoryUsageMB).toBe(0);
    });

    it('stores and retrieves a coverage map', () => {
      const coverageMap = createMockCoverageMap([['/src/app.ts', 10]]);
      cache.set('/coverage.json', coverageMap, 1000);

      expect(cache.size).toBe(1);
      const retrieved = cache.getCoverageMap('/coverage.json');
      expect(retrieved).toBe(coverageMap);
    });

    it('retrieves file coverage for a specific source file', () => {
      const coverageMap = createMockCoverageMap([['/src/app.ts', 10], ['/src/lib.ts', 5]]);
      cache.set('/coverage.json', coverageMap, 1000);

      const fileCov = cache.getFileCoverage('/coverage.json', '/src/app.ts');
      expect(fileCov).not.toBeNull();
      expect(fileCov!.filePath).toBe('/src/app.ts');
      expect(fileCov!.lines.size).toBe(10);
    });

    it('returns null for non-existent coverage file', () => {
      expect(cache.getCoverageMap('/nonexistent.json')).toBeNull();
      expect(cache.getFileCoverage('/nonexistent.json', '/src/app.ts')).toBeNull();
    });

    it('returns null for non-existent source file in coverage map', () => {
      const coverageMap = createMockCoverageMap([['/src/app.ts', 10]]);
      cache.set('/coverage.json', coverageMap, 1000);

      const fileCov = cache.getFileCoverage('/coverage.json', '/src/nonexistent.ts');
      expect(fileCov).toBeNull();
    });

    it('reports memory usage greater than 0 after set', () => {
      const coverageMap = createMockCoverageMap([['/src/app.ts', 50]]);
      cache.set('/coverage.json', coverageMap, 1000);
      expect(cache.memoryUsageMB).toBeGreaterThan(0);
    });
  });

  describe('invalidate and clear', () => {
    it('invalidates a specific entry', () => {
      const map1 = createMockCoverageMap([['/src/a.ts', 5]]);
      const map2 = createMockCoverageMap([['/src/b.ts', 5]]);
      cache.set('/cov1.json', map1, 1000);
      cache.set('/cov2.json', map2, 2000);
      expect(cache.size).toBe(2);

      cache.invalidate('/cov1.json');
      expect(cache.size).toBe(1);
      expect(cache.getCoverageMap('/cov1.json')).toBeNull();
      expect(cache.getCoverageMap('/cov2.json')).not.toBeNull();
    });

    it('invalidate on non-existent key is a no-op', () => {
      cache.invalidate('/nonexistent.json');
      expect(cache.size).toBe(0);
    });

    it('clears all entries', () => {
      const map1 = createMockCoverageMap([['/src/a.ts', 5]]);
      const map2 = createMockCoverageMap([['/src/b.ts', 5]]);
      cache.set('/cov1.json', map1, 1000);
      cache.set('/cov2.json', map2, 2000);

      cache.clear();
      expect(cache.size).toBe(0);
      expect(cache.memoryUsageMB).toBe(0);
      expect(cache.getCoverageMap('/cov1.json')).toBeNull();
      expect(cache.getCoverageMap('/cov2.json')).toBeNull();
    });
  });

  describe('staleness detection', () => {
    it('returns true (stale) for non-existent entry', () => {
      expect(cache.isStale('/nonexistent.json', 1000)).toBe(true);
    });

    it('returns false (not stale) when mtime matches', () => {
      const coverageMap = createMockCoverageMap([['/src/app.ts', 5]]);
      cache.set('/coverage.json', coverageMap, 1000);
      expect(cache.isStale('/coverage.json', 1000)).toBe(false);
    });

    it('returns true (stale) when mtime differs', () => {
      const coverageMap = createMockCoverageMap([['/src/app.ts', 5]]);
      cache.set('/coverage.json', coverageMap, 1000);
      expect(cache.isStale('/coverage.json', 2000)).toBe(true);
    });
  });

  describe('LRU eviction', () => {
    it('evicts oldest entry when maxEntries exceeded', () => {
      const smallCache = new CoverageCache(3, 1024);

      smallCache.set('/cov1.json', createMockCoverageMap([['/a.ts', 1]]), 100);
      smallCache.set('/cov2.json', createMockCoverageMap([['/b.ts', 1]]), 200);
      smallCache.set('/cov3.json', createMockCoverageMap([['/c.ts', 1]]), 300);
      expect(smallCache.size).toBe(3);

      // Adding a 4th should evict the oldest (cov1)
      smallCache.set('/cov4.json', createMockCoverageMap([['/d.ts', 1]]), 400);
      expect(smallCache.size).toBe(3);
      expect(smallCache.getCoverageMap('/cov1.json')).toBeNull();
      expect(smallCache.getCoverageMap('/cov2.json')).not.toBeNull();
      expect(smallCache.getCoverageMap('/cov4.json')).not.toBeNull();
    });

    it('accessing an entry moves it to the front of LRU', () => {
      const smallCache = new CoverageCache(3, 1024);

      smallCache.set('/cov1.json', createMockCoverageMap([['/a.ts', 1]]), 100);
      smallCache.set('/cov2.json', createMockCoverageMap([['/b.ts', 1]]), 200);
      smallCache.set('/cov3.json', createMockCoverageMap([['/c.ts', 1]]), 300);

      // Access cov1, making it recently used
      smallCache.getCoverageMap('/cov1.json');

      // Now adding cov4 should evict cov2 (the actual least recently used)
      smallCache.set('/cov4.json', createMockCoverageMap([['/d.ts', 1]]), 400);
      expect(smallCache.getCoverageMap('/cov1.json')).not.toBeNull();
      expect(smallCache.getCoverageMap('/cov2.json')).toBeNull();
    });

    it('accessing via getFileCoverage also refreshes LRU position', () => {
      const smallCache = new CoverageCache(3, 1024);

      smallCache.set('/cov1.json', createMockCoverageMap([['/a.ts', 1]]), 100);
      smallCache.set('/cov2.json', createMockCoverageMap([['/b.ts', 1]]), 200);
      smallCache.set('/cov3.json', createMockCoverageMap([['/c.ts', 1]]), 300);

      // Access cov1 via getFileCoverage
      smallCache.getFileCoverage('/cov1.json', '/a.ts');

      // Now adding cov4 should evict cov2
      smallCache.set('/cov4.json', createMockCoverageMap([['/d.ts', 1]]), 400);
      expect(smallCache.getCoverageMap('/cov1.json')).not.toBeNull();
      expect(smallCache.getCoverageMap('/cov2.json')).toBeNull();
    });

    it('updating an existing entry does not increase size', () => {
      const coverageMap1 = createMockCoverageMap([['/src/app.ts', 10]]);
      const coverageMap2 = createMockCoverageMap([['/src/app.ts', 20]]);

      cache.set('/coverage.json', coverageMap1, 1000);
      expect(cache.size).toBe(1);

      cache.set('/coverage.json', coverageMap2, 2000);
      expect(cache.size).toBe(1);

      const retrieved = cache.getCoverageMap('/coverage.json');
      expect(retrieved).toBe(coverageMap2);
    });
  });

  describe('memory limit eviction', () => {
    it('evicts entries when memory limit would be exceeded', () => {
      // Use a very low memory limit (0.001 MB ~ 1KB)
      // Each entry with 100 lines is about 100*200+1000 = 21000 bytes ~ 0.02 MB
      const tinyCache = new CoverageCache(100, 0.00003);

      tinyCache.set('/cov1.json', createMockCoverageMap([['/a.ts', 100]]), 100);
      // This should force eviction of cov1 since memory is tight
      tinyCache.set('/cov2.json', createMockCoverageMap([['/b.ts', 100]]), 200);

      // At least one should have been evicted due to memory pressure
      expect(tinyCache.size).toBeLessThanOrEqual(1);
    });
  });
});
