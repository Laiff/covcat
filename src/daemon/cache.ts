/**
 * LRU Coverage Cache.
 * Parse-once, serve-many architecture.
 */

import type { FileCoverageMap, FileCoverage } from '../core/types.js';

interface CacheEntry {
  coverageMap: FileCoverageMap;
  mtime: number;
  parsedAt: number;
  sizeEstimate: number;
}

export class CoverageCache {
  private entries = new Map<string, CacheEntry>();
  private accessOrder: string[] = [];
  private totalMemory = 0;

  constructor(
    private maxEntries: number = 500,
    private maxMemoryMB: number = 128,
  ) {}

  /**
   * Get coverage for a specific source file from cached coverage map.
   */
  getFileCoverage(coverageFilePath: string, sourceFilePath: string): FileCoverage | null {
    const entry = this.entries.get(coverageFilePath);
    if (!entry) return null;

    // Move to front of access order
    this.touchAccess(coverageFilePath);

    return entry.coverageMap.get(sourceFilePath) ?? null;
  }

  /**
   * Get full coverage map for a coverage file.
   */
  getCoverageMap(coverageFilePath: string): FileCoverageMap | null {
    const entry = this.entries.get(coverageFilePath);
    if (!entry) return null;
    this.touchAccess(coverageFilePath);
    return entry.coverageMap;
  }

  /**
   * Check if cached entry is stale (mtime changed).
   */
  isStale(coverageFilePath: string, currentMtime: number): boolean {
    const entry = this.entries.get(coverageFilePath);
    if (!entry) return true;
    return entry.mtime !== currentMtime;
  }

  /**
   * Store parsed coverage map.
   */
  set(coverageFilePath: string, coverageMap: FileCoverageMap, mtime: number): void {
    // Estimate memory: ~200 bytes per line entry + overhead
    let sizeEstimate = 0;
    for (const fc of coverageMap.values()) {
      sizeEstimate += fc.lines.size * 200 + 1000;
    }

    // Evict if necessary
    while (
      (this.entries.size >= this.maxEntries || this.totalMemory + sizeEstimate > this.maxMemoryMB * 1024 * 1024) &&
      this.accessOrder.length > 0
    ) {
      this.evictLRU();
    }

    // Remove existing entry if present
    const existing = this.entries.get(coverageFilePath);
    if (existing) {
      this.totalMemory -= existing.sizeEstimate;
    }

    this.entries.set(coverageFilePath, {
      coverageMap,
      mtime,
      parsedAt: Date.now(),
      sizeEstimate,
    });

    this.totalMemory += sizeEstimate;
    this.touchAccess(coverageFilePath);
  }

  /**
   * Invalidate a specific coverage file entry.
   */
  invalidate(coverageFilePath: string): void {
    const entry = this.entries.get(coverageFilePath);
    if (entry) {
      this.totalMemory -= entry.sizeEstimate;
      this.entries.delete(coverageFilePath);
      this.accessOrder = this.accessOrder.filter(k => k !== coverageFilePath);
    }
  }

  /**
   * Clear all cached entries.
   */
  clear(): void {
    this.entries.clear();
    this.accessOrder = [];
    this.totalMemory = 0;
  }

  get size(): number {
    return this.entries.size;
  }

  get memoryUsageMB(): number {
    return this.totalMemory / (1024 * 1024);
  }

  private touchAccess(key: string): void {
    this.accessOrder = this.accessOrder.filter(k => k !== key);
    this.accessOrder.push(key);
  }

  private evictLRU(): void {
    const oldest = this.accessOrder.shift();
    if (oldest) {
      const entry = this.entries.get(oldest);
      if (entry) {
        this.totalMemory -= entry.sizeEstimate;
        this.entries.delete(oldest);
      }
    }
  }
}
