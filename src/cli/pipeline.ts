/**
 * covcat main pipeline.
 * Orchestrates: discovery -> detect -> parse -> render.
 * Used both by CLI directly and by daemon requests.
 */

import * as fs from 'node:fs';
import { resolve } from 'node:path';
import { discoverCoverage } from '../core/discovery.js';
import { detectAndGetAdapter } from '../adapters/detect.js';
import { renderAnnotatedSource } from '../renderer/renderer.js';
import type { AnnotationTier, FileCoverage } from '../core/types.js';

export interface PipelineOptions {
  tier: AnnotationTier;
  coveragePath?: string;
  additionalCandidates?: string[];
  maxDepth?: number;
  showBranchDetails?: boolean;
  showHitCounts?: boolean;
}

export interface PipelineResult {
  output: string;
  hasCoverage: boolean;
  coverageFilePath?: string;
  summary?: {
    linePct: string;
    branchPct: string;
    linesTotal: number;
    linesCovered: number;
  };
  parseTimeMs: number;
}

/**
 * Run the covcat annotation pipeline on a source file.
 */
export async function runPipeline(
  sourceFilePath: string,
  options: PipelineOptions,
): Promise<PipelineResult> {
  const startTime = Date.now();
  const absPath = resolve(sourceFilePath);

  if (!fs.existsSync(absPath)) {
    throw new Error(`Source file not found: ${absPath}`);
  }

  // Read source
  const source = fs.readFileSync(absPath, 'utf-8');
  const sourceLines = source.split('\n');

  // Discover coverage
  const discovered = discoverCoverage(
    absPath,
    options.coveragePath,
    options.additionalCandidates ?? [],
    options.maxDepth ?? 10,
  );

  if (!discovered) {
    const output = renderAnnotatedSource(sourceLines, null);
    return {
      output,
      hasCoverage: false,
      parseTimeMs: Date.now() - startTime,
    };
  }

  // Parse coverage
  const content = fs.readFileSync(discovered.filePath, 'utf-8');
  const preview = content.slice(0, 512);
  const adapter = detectAndGetAdapter(discovered.filePath, preview);

  if (!adapter) {
    // Fallback: render without coverage
    const output = renderAnnotatedSource(sourceLines, null);
    return {
      output,
      hasCoverage: false,
      parseTimeMs: Date.now() - startTime,
    };
  }

  const coverageMap = await adapter.parse(discovered.filePath, content);

  // Find coverage for this specific file
  let coverage = coverageMap.get(absPath) ?? null;

  // Try normalized path matching (coverage paths may differ from source paths)
  if (!coverage) {
    for (const [covPath, fc] of coverageMap) {
      // Match by suffix (last 3 segments)
      const suffix = absPath.split('/').slice(-3).join('/');
      if (covPath.endsWith(suffix) || covPath === sourceFilePath) {
        coverage = fc;
        break;
      }
    }
  }

  // Try matching by filename only as last resort
  if (!coverage) {
    const fileName = absPath.split('/').pop()!;
    for (const [covPath, fc] of coverageMap) {
      if (covPath.endsWith('/' + fileName) || covPath === fileName) {
        coverage = fc;
        break;
      }
    }
  }

  // Render
  const output = renderAnnotatedSource(sourceLines, coverage, {
    tier: options.tier,
    showBranchDetails: options.showBranchDetails ?? true,
    showHitCounts: options.showHitCounts ?? false,
  });

  const parseTimeMs = Date.now() - startTime;
  const summary = coverage ? {
    linePct: coverage.summary.linesTotal > 0
      ? ((coverage.summary.linesCovered / coverage.summary.linesTotal) * 100).toFixed(1)
      : '0.0',
    branchPct: coverage.summary.branchesTotal > 0
      ? ((coverage.summary.branchesCovered / coverage.summary.branchesTotal) * 100).toFixed(1)
      : '0.0',
    linesTotal: coverage.summary.linesTotal,
    linesCovered: coverage.summary.linesCovered,
  } : undefined;

  return {
    output,
    hasCoverage: coverage !== null,
    coverageFilePath: discovered.filePath,
    summary,
    parseTimeMs,
  };
}
