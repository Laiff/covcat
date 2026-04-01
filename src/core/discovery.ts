/**
 * Coverage file auto-discovery.
 * Walks up from source file to project root, probes known coverage paths.
 */

import { existsSync, statSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { findProjectRoot } from './config.js';
import type { CoverageFormat } from './types.js';

interface DiscoveredCoverage {
  filePath: string;
  format: CoverageFormat;
  mtime: Date;
}

/**
 * Candidate coverage file locations, ordered by priority.
 */
const CANDIDATES: Array<{ path: string; format: CoverageFormat }> = [
  // Istanbul / Jest / Vitest
  { path: 'coverage/coverage-final.json', format: 'istanbul-json' },
  { path: 'coverage/coverage-summary.json', format: 'istanbul-json' },
  { path: '.nyc_output/coverage-final.json', format: 'istanbul-json' },

  // LCOV (universal)
  { path: 'coverage/lcov.info', format: 'lcov' },
  { path: 'lcov.info', format: 'lcov' },

  // Python
  { path: 'coverage.json', format: 'coverage-py-json' },
  { path: 'htmlcov/coverage.json', format: 'coverage-py-json' },

  // Go
  { path: 'coverage.out', format: 'go-cover' },
  { path: 'cover.out', format: 'go-cover' },

  // Cobertura
  { path: 'coverage.xml', format: 'cobertura-xml' },
  { path: 'cobertura.xml', format: 'cobertura-xml' },

  // JaCoCo
  { path: 'target/site/jacoco/jacoco.xml', format: 'jacoco-xml' },
  { path: 'build/reports/jacoco/test/jacocoTestReport.xml', format: 'jacoco-xml' },

  // SimpleCov
  { path: 'coverage/coverage.json', format: 'simplecov-json' },

  // llvm-cov
  { path: 'target/llvm-cov/coverage.json', format: 'llvm-cov-json' },
];

/**
 * Discover coverage file for a source file.
 *
 * @param sourceFilePath - absolute path to the source file being annotated
 * @param explicitPath - user-provided explicit coverage file path (takes precedence)
 * @param additionalCandidates - extra paths from config
 * @param maxDepth - max directory walk depth
 */
export function discoverCoverage(
  sourceFilePath: string,
  explicitPath?: string,
  additionalCandidates: string[] = [],
  maxDepth = 10,
): DiscoveredCoverage | null {
  // Explicit path always wins
  if (explicitPath) {
    const resolved = resolve(explicitPath);
    if (existsSync(resolved)) {
      return {
        filePath: resolved,
        format: detectFormatByPath(resolved),
        mtime: statSync(resolved).mtime,
      };
    }
    return null;
  }

  const projectRoot = findProjectRoot(dirname(sourceFilePath));

  // Check additional candidates first
  for (const candidate of additionalCandidates) {
    const fullPath = resolve(projectRoot, candidate);
    if (existsSync(fullPath)) {
      return {
        filePath: fullPath,
        format: detectFormatByPath(fullPath),
        mtime: statSync(fullPath).mtime,
      };
    }
  }

  // Probe standard locations
  for (const candidate of CANDIDATES) {
    const fullPath = resolve(projectRoot, candidate.path);
    if (existsSync(fullPath)) {
      return {
        filePath: fullPath,
        format: candidate.format,
        mtime: statSync(fullPath).mtime,
      };
    }
  }

  return null;
}

function detectFormatByPath(filePath: string): CoverageFormat {
  const ext = extname(filePath).toLowerCase();
  const base = filePath.toLowerCase();

  if (base.endsWith('lcov.info') || base.endsWith('.lcov')) return 'lcov';
  if (base.includes('coverage-final') && ext === '.json') return 'istanbul-json';
  if (base.includes('jacoco') && ext === '.xml') return 'jacoco-xml';
  if (ext === '.xml') return 'cobertura-xml';
  if (base.endsWith('coverage.out') || base.endsWith('cover.out')) return 'go-cover';

  if (ext === '.json') {
    // Will need content-based detection at parse time
    return 'istanbul-json'; // default JSON assumption
  }

  return 'unknown';
}
