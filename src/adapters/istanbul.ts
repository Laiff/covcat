/**
 * Istanbul JSON adapter.
 * Parses coverage-final.json (Jest, Vitest, NYC, c8).
 */

import type {
  CoverageAdapter, CoverageFormat, FileCoverageMap,
  FileCoverage, LineCoverage, BranchData, FunctionEntry, FileSummary,
} from '../core/types.js';

// ── Istanbul JSON schema types ──────────────────────────────────

interface IstanbulEntry {
  path: string;
  statementMap: Record<string, { start: { line: number; column: number }; end: { line: number; column: number } }>;
  fnMap: Record<string, { name: string; decl: { start: { line: number } }; loc: { start: { line: number }; end: { line: number } }; line: number }>;
  branchMap: Record<string, { loc: { start: { line: number } }; type: string; locations: Array<{ start: { line: number } }>; line: number }>;
  s: Record<string, number>;
  f: Record<string, number>;
  b: Record<string, number[]>;
  l?: Record<string, number>;
}

type IstanbulCoverage = Record<string, IstanbulEntry>;

export class IstanbulAdapter implements CoverageAdapter {
  readonly format: CoverageFormat = 'istanbul-json';

  canParse(filePath: string, contentPreview: string): boolean {
    return (
      filePath.endsWith('.json') &&
      (contentPreview.includes('"statementMap"') || contentPreview.includes('"s":'))
    );
  }

  async parse(_coverageFilePath: string, content: string): Promise<FileCoverageMap> {
    const raw: IstanbulCoverage = JSON.parse(content);
    const map: FileCoverageMap = new Map();

    for (const [filePath, entry] of Object.entries(raw)) {
      map.set(filePath, this.parseEntry(filePath, entry));
    }

    return map;
  }

  private parseEntry(filePath: string, entry: IstanbulEntry): FileCoverage {
    const lines = new Map<number, LineCoverage>();

    // Build line hit counts from `l` field or derive from `s` + `statementMap`
    const lineHits = new Map<number, number>();

    if (entry.l) {
      for (const [lineStr, count] of Object.entries(entry.l)) {
        lineHits.set(Number(lineStr), count);
      }
    } else {
      // Derive from statements
      for (const [stmtId, count] of Object.entries(entry.s)) {
        const stmt = entry.statementMap[stmtId];
        if (stmt) {
          const line = stmt.start.line;
          lineHits.set(line, Math.max(lineHits.get(line) ?? 0, count));
        }
      }
    }

    // Build branch data per line
    const branchByLine = new Map<number, BranchData>();
    for (const [branchId, counts] of Object.entries(entry.b)) {
      const branchMeta = entry.branchMap[branchId];
      if (!branchMeta) continue;

      const line = branchMeta.line;
      const totalBranches = counts.length;
      const coveredBranches = counts.filter(c => c > 0).length;

      // Generate directional descriptions
      const descriptions: string[] = [];
      if (branchMeta.type === 'if') {
        if (counts.length >= 2) {
          if (counts[0] === 0) descriptions.push('if-true never taken');
          if (counts[1] === 0) descriptions.push('else never taken');
        }
      } else if (branchMeta.type === 'switch') {
        counts.forEach((c, i) => {
          if (c === 0) descriptions.push(`case ${i} never taken`);
        });
      } else if (branchMeta.type === 'cond-expr') {
        if (counts.length >= 2) {
          if (counts[0] === 0) descriptions.push('consequent never taken');
          if (counts[1] === 0) descriptions.push('alternate never taken');
        }
      } else if (branchMeta.type === 'binary-expr') {
        counts.forEach((c, i) => {
          if (c === 0) descriptions.push(`operand ${i} never taken`);
        });
      } else {
        // Fallback: generic branch descriptions
        counts.forEach((c, i) => {
          if (c === 0) descriptions.push(`branch ${i} never taken`);
        });
      }

      const existing = branchByLine.get(line);
      if (existing) {
        existing.totalBranches += totalBranches;
        existing.coveredBranches += coveredBranches;
        if (existing.uncoveredBranchDescriptions && descriptions.length > 0) {
          existing.uncoveredBranchDescriptions.push(...descriptions);
        }
      } else {
        branchByLine.set(line, {
          totalBranches,
          coveredBranches,
          uncoveredBranchDescriptions: descriptions.length > 0 ? descriptions : null,
        });
      }
    }

    // Build function entries per line
    const fnByLine = new Map<number, FunctionEntry>();
    for (const [fnId, fnMeta] of Object.entries(entry.fnMap)) {
      const count = entry.f[fnId] ?? 0;
      const line = fnMeta.loc.start.line;
      fnByLine.set(line, {
        functionName: fnMeta.name || null,
        hitCount: count,
        endLine: fnMeta.loc.end.line,
        isSynthetic: false,
      });
    }

    // Merge into LineCoverage map
    const allLines = new Set([
      ...lineHits.keys(),
      ...branchByLine.keys(),
      ...fnByLine.keys(),
    ]);

    for (const lineNum of allLines) {
      const hitCount = lineHits.get(lineNum) ?? 0;
      const branch = branchByLine.get(lineNum) ?? null;
      const fn = fnByLine.get(lineNum) ?? null;

      lines.set(lineNum, {
        lineNumber: lineNum,
        hitCount,
        isExecutable: true,
        hasBranches: branch !== null,
        branchData: branch,
        functionEntry: fn,
      });
    }

    // Compute summary
    const summary = computeSummary(lines, fnByLine);

    return {
      filePath,
      sourceHash: null,
      collectedAt: null,
      source: { language: detectLanguage(filePath), tool: 'istanbul', sourceFormat: 'istanbul-json' },
      lines,
      summary,
    };
  }
}

function computeSummary(
  lines: Map<number, LineCoverage>,
  fns: Map<number, FunctionEntry>,
): FileSummary {
  let linesTotal = 0, linesCovered = 0;
  let branchesTotal = 0, branchesCovered = 0;
  let functionsTotal = 0, functionsCovered = 0;

  for (const lc of lines.values()) {
    if (lc.isExecutable) {
      linesTotal++;
      if (lc.hitCount > 0) linesCovered++;
    }
    if (lc.branchData) {
      branchesTotal += lc.branchData.totalBranches;
      branchesCovered += lc.branchData.coveredBranches;
    }
  }

  for (const fn of fns.values()) {
    if (!fn.isSynthetic) {
      functionsTotal++;
      if (fn.hitCount > 0) functionsCovered++;
    }
  }

  return { linesTotal, linesCovered, branchesTotal, branchesCovered, functionsTotal, functionsCovered };
}

function detectLanguage(filePath: string): 'javascript' | 'typescript' | 'unknown' {
  if (filePath.endsWith('.ts') || filePath.endsWith('.tsx')) return 'typescript';
  if (filePath.endsWith('.js') || filePath.endsWith('.jsx') || filePath.endsWith('.mjs') || filePath.endsWith('.cjs')) return 'javascript';
  return 'unknown';
}
