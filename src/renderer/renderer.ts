/**
 * LNCAF Annotation Renderer.
 * Renders coverage-annotated source output in the LNCAF format.
 * Three tiers: compact, standard, verbose.
 */

import type { FileCoverage, LineCoverage, AnnotationTier, AnnotationOptions, FileSummary } from '../core/types.js';

// ── Gutter Characters (LNCAF spec) ─────────────────────────────

const GUTTER = {
  covered: '|',
  uncovered: '.',
  partial: '?',
  nonExecutable: ' ',
} as const;

// ── Default Options ─────────────────────────────────────────────

const DEFAULT_OPTIONS: AnnotationOptions = {
  tier: 'standard',
  showCoveredLines: true,
  showHitCounts: false,
  showBranchDetails: true,
  maxTokenBudget: 0,
};

// ── Public API ──────────────────────────────────────────────────

/**
 * Render coverage-annotated source output.
 *
 * @param sourceLines - raw source file lines (1-indexed array: sourceLines[0] = line 1)
 * @param coverage - parsed coverage data for this file, or null for unannotated output
 * @param options - annotation options
 * @returns annotated output string
 */
export function renderAnnotatedSource(
  sourceLines: string[],
  coverage: FileCoverage | null,
  options: Partial<AnnotationOptions> = {},
): string {
  const opts = { ...DEFAULT_OPTIONS, ...options };

  if (!coverage) {
    return renderPlain(sourceLines);
  }

  const tier = opts.tier;
  const parts: string[] = [];

  // Header/legend
  parts.push(renderLegend(coverage, tier));

  // Line width for padding
  const maxLineNum = sourceLines.length;
  const padWidth = String(maxLineNum).length;

  // Render each line
  for (let i = 0; i < sourceLines.length; i++) {
    const lineNum = i + 1;
    const source = sourceLines[i];
    const lc = coverage.lines.get(lineNum);

    const annotatedLine = renderLine(lineNum, source, lc, padWidth, tier, opts);
    parts.push(annotatedLine);
  }

  return parts.join('\n');
}

// ── Legend Rendering ────────────────────────────────────────────

function renderLegend(coverage: FileCoverage, tier: AnnotationTier): string {
  const s = coverage.summary;
  const linePct = s.linesTotal > 0 ? ((s.linesCovered / s.linesTotal) * 100).toFixed(0) : '0';
  const branchPct = s.branchesTotal > 0 ? ((s.branchesCovered / s.branchesTotal) * 100).toFixed(0) : '0';

  if (tier === 'compact') {
    return `// cov: | covered  . uncovered  ? partial branch`;
  }

  // Standard and verbose
  const fileName = coverage.filePath.split('/').slice(-2).join('/');
  const dateStr = coverage.collectedAt
    ? coverage.collectedAt.toISOString().slice(0, 10)
    : 'unknown';

  let legend = `<system-reminder>\n`;
  legend += `COV: ${fileName} | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function\n`;
  legend += `Collected: ${dateStr} | lines: ${s.linesCovered}/${s.linesTotal} (${linePct}%) | branches: ${s.branchesCovered}/${s.branchesTotal} (${branchPct}%)`;

  if (tier === 'verbose') {
    const uncoveredRanges = getUncoveredRanges(coverage);
    if (uncoveredRanges.length > 0) {
      legend += `\nTop gaps: ${uncoveredRanges.slice(0, 5).join(', ')}`;
    }
  }

  legend += '\n</system-reminder>';
  return legend;
}

// ── Line Rendering ─────────────────────────────────────────────

function renderLine(
  lineNum: number,
  source: string,
  lc: LineCoverage | undefined,
  padWidth: number,
  tier: AnnotationTier,
  opts: AnnotationOptions,
): string {
  const lineNumStr = String(lineNum).padStart(padWidth);
  const arrow = '→';

  if (!lc) {
    // Non-executable: no coverage data for this line
    if (tier === 'compact') {
      return `${GUTTER.nonExecutable} ${lineNumStr}${arrow}${source}`;
    }
    return `${GUTTER.nonExecutable.padEnd(9)}${lineNumStr}${arrow}${source}`;
  }

  const gutter = getGutter(lc);

  if (tier === 'compact') {
    return `${gutter} ${lineNumStr}${arrow}${source}`;
  }

  // Standard / Verbose
  let prefix = '';
  const fn = lc.functionEntry;

  if (fn && !fn.isSynthetic) {
    // Function entry marker
    if (tier === 'verbose' && opts.showHitCounts) {
      prefix = fn.hitCount > 0 ? `[FN+:${fn.hitCount}]` : '[FN-]   ';
    } else {
      prefix = fn.hitCount > 0 ? '[FN+]' : '[FN-]';
    }
    prefix = prefix.padEnd(9);
  } else if (gutter === GUTTER.partial && lc.branchData && opts.showBranchDetails) {
    // Partial branch: gutter + branch suffix appended after source
    prefix = `${gutter}`.padEnd(9);
  } else if (tier === 'verbose' && opts.showHitCounts && lc.hitCount > 0) {
    prefix = `${gutter}:${lc.hitCount}`.padEnd(9);
  } else {
    prefix = `${gutter}`.padEnd(9);
  }

  let result = `${prefix}${lineNumStr}${arrow}${source}`;

  // Branch suffix (standard + verbose)
  if (gutter === GUTTER.partial && lc.branchData && opts.showBranchDetails) {
    const suffix = renderBranchSuffix(lc.branchData);
    // Pad to column 60 for alignment
    const minLen = 60;
    if (result.length < minLen) {
      result = result.padEnd(minLen);
    } else {
      result += '  ';
    }
    result += suffix;
  }

  return result;
}

function getGutter(lc: LineCoverage): string {
  if (!lc.isExecutable) return GUTTER.nonExecutable;

  if (lc.branchData && lc.branchData.coveredBranches < lc.branchData.totalBranches && lc.hitCount > 0) {
    return GUTTER.partial;
  }

  if (lc.hitCount === 0) return GUTTER.uncovered;
  return GUTTER.covered;
}

// ── Branch Suffix Rendering ────────────────────────────────────

function renderBranchSuffix(bd: import('../core/types.js').BranchData): string {
  if (bd.uncoveredBranchDescriptions && bd.uncoveredBranchDescriptions.length > 0) {
    // Directional descriptions available
    return `[branch: ${bd.uncoveredBranchDescriptions.join(', ')}]`;
  }

  // Ratio-only fallback
  if (bd.coveredBranches === 0) {
    if (bd.totalBranches === 2) {
      return '[branch: both paths uncovered]';
    }
    return `[branch: all ${bd.totalBranches} branches uncovered]`;
  }

  return `[branch: ${bd.coveredBranches}/${bd.totalBranches} taken]`;
}

// ── Uncovered Ranges (for verbose legend) ──────────────────────

function getUncoveredRanges(coverage: FileCoverage): string[] {
  const uncovered: number[] = [];
  for (const [lineNum, lc] of coverage.lines) {
    if (lc.isExecutable && lc.hitCount === 0) {
      uncovered.push(lineNum);
    }
  }
  uncovered.sort((a, b) => a - b);

  // Compress to ranges
  const ranges: string[] = [];
  let start = -1;
  let prev = -1;

  for (const line of uncovered) {
    if (start === -1) {
      start = line;
      prev = line;
    } else if (line === prev + 1) {
      prev = line;
    } else {
      ranges.push(start === prev ? `L${start}` : `L${start}-${prev}`);
      start = line;
      prev = line;
    }
  }
  if (start !== -1) {
    ranges.push(start === prev ? `L${start}` : `L${start}-${prev}`);
  }

  return ranges;
}

// ── Plain (no coverage) Rendering ──────────────────────────────

function renderPlain(sourceLines: string[]): string {
  const padWidth = String(sourceLines.length).length;
  return sourceLines.map((line, i) => {
    const lineNum = String(i + 1).padStart(padWidth);
    return `     ${lineNum}→${line}`;
  }).join('\n');
}
