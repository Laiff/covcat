/**
 * Coverage format auto-detection.
 * Inspects file extension + first 512 bytes of content.
 */

import type { CoverageFormat, CoverageAdapter } from '../core/types.js';
import { IstanbulAdapter } from './istanbul.js';
import { LcovAdapter } from './lcov.js';

/** All registered adapters, ordered by detection priority. */
const ADAPTERS: CoverageAdapter[] = [
  new LcovAdapter(),      // Priority 10: LCOV
  new IstanbulAdapter(),  // Priority 15: Istanbul JSON
];

/**
 * Detect format from file path and content preview.
 */
export function detectFormat(filePath: string, contentPreview: string): CoverageFormat {
  for (const adapter of ADAPTERS) {
    if (adapter.canParse(filePath, contentPreview)) {
      return adapter.format;
    }
  }
  return 'unknown';
}

/**
 * Get the appropriate adapter for a coverage format.
 */
export function getAdapter(format: CoverageFormat): CoverageAdapter | null {
  for (const adapter of ADAPTERS) {
    if (adapter.format === format) {
      return adapter;
    }
  }
  return null;
}

/**
 * Auto-detect format and return the matching adapter.
 */
export function detectAndGetAdapter(filePath: string, contentPreview: string): CoverageAdapter | null {
  const format = detectFormat(filePath, contentPreview);
  return getAdapter(format);
}
