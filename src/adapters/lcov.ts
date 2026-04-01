/**
 * LCOV adapter.
 * Parses lcov.info tracefiles (geninfo / lcov format).
 * Universal coverage interchange format.
 */

import type {
  CoverageAdapter, CoverageFormat, FileCoverageMap,
  FileCoverage, LineCoverage, BranchData, FunctionEntry, FileSummary,
} from '../core/types.js';

export class LcovAdapter implements CoverageAdapter {
  readonly format: CoverageFormat = 'lcov';

  canParse(filePath: string, contentPreview: string): boolean {
    return (
      (filePath.endsWith('.info') || filePath.endsWith('.lcov')) ||
      contentPreview.startsWith('TN:') ||
      contentPreview.includes('\nSF:')
    );
  }

  async parse(_coverageFilePath: string, content: string): Promise<FileCoverageMap> {
    const map: FileCoverageMap = new Map();
    const records = content.split('end_of_record');

    for (const record of records) {
      const trimmed = record.trim();
      if (!trimmed) continue;

      const entry = this.parseRecord(trimmed);
      if (entry) {
        map.set(entry.filePath, entry);
      }
    }

    return map;
  }

  private parseRecord(record: string): FileCoverage | null {
    const lineTexts = record.split('\n');
    let filePath: string | null = null;

    const lineHits = new Map<number, number>();
    const branchByLine = new Map<number, { total: number; covered: number }>();
    const fnDefs = new Map<string, number>(); // name -> line
    const fnHits = new Map<string, number>(); // name -> count

    for (const line of lineTexts) {
      const trimmed = line.trim();

      if (trimmed.startsWith('SF:')) {
        filePath = trimmed.slice(3);
      } else if (trimmed.startsWith('DA:')) {
        // DA:line,count[,checksum]
        const parts = trimmed.slice(3).split(',');
        const lineNum = parseInt(parts[0], 10);
        const count = parseInt(parts[1], 10);
        if (!isNaN(lineNum) && !isNaN(count)) {
          lineHits.set(lineNum, count);
        }
      } else if (trimmed.startsWith('BRDA:')) {
        // BRDA:line,block,branch,taken
        const parts = trimmed.slice(5).split(',');
        const lineNum = parseInt(parts[0], 10);
        const taken = parts[3] === '-' ? 0 : parseInt(parts[3], 10);

        if (!isNaN(lineNum)) {
          const existing = branchByLine.get(lineNum) ?? { total: 0, covered: 0 };
          existing.total++;
          if (taken > 0) existing.covered++;
          branchByLine.set(lineNum, existing);
        }
      } else if (trimmed.startsWith('FN:')) {
        // FN:line,name
        const parts = trimmed.slice(3).split(',');
        const lineNum = parseInt(parts[0], 10);
        const name = parts.slice(1).join(','); // name may contain commas
        if (!isNaN(lineNum) && name) {
          fnDefs.set(name, lineNum);
        }
      } else if (trimmed.startsWith('FNDA:')) {
        // FNDA:count,name
        const parts = trimmed.slice(5).split(',');
        const count = parseInt(parts[0], 10);
        const name = parts.slice(1).join(',');
        if (!isNaN(count) && name) {
          fnHits.set(name, count);
        }
      }
    }

    if (!filePath) return null;

    // Build LineCoverage map
    const lines = new Map<number, LineCoverage>();

    // Build function entries
    const fnByLine = new Map<number, FunctionEntry>();
    for (const [name, lineNum] of fnDefs) {
      fnByLine.set(lineNum, {
        functionName: name,
        hitCount: fnHits.get(name) ?? 0,
        endLine: null,
        isSynthetic: false,
      });
    }

    // Merge all known lines
    const allLines = new Set([
      ...lineHits.keys(),
      ...branchByLine.keys(),
      ...fnByLine.keys(),
    ]);

    for (const lineNum of allLines) {
      const hitCount = lineHits.get(lineNum) ?? 0;
      const branch = branchByLine.get(lineNum);
      const fn = fnByLine.get(lineNum) ?? null;

      let branchData: BranchData | null = null;
      if (branch) {
        branchData = {
          totalBranches: branch.total,
          coveredBranches: branch.covered,
          // LCOV has opaque branch IDs, no directional data
          uncoveredBranchDescriptions: null,
        };
      }

      lines.set(lineNum, {
        lineNumber: lineNum,
        hitCount,
        isExecutable: true,
        hasBranches: branch !== undefined,
        branchData,
        functionEntry: fn,
      });
    }

    const summary = this.computeSummary(lines, fnByLine);

    return {
      filePath,
      sourceHash: null,
      collectedAt: null,
      source: { language: 'unknown', tool: 'unknown', sourceFormat: 'lcov' },
      lines,
      summary,
    };
  }

  private computeSummary(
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
      functionsTotal++;
      if (fn.hitCount > 0) functionsCovered++;
    }

    return { linesTotal, linesCovered, branchesTotal, branchesCovered, functionsTotal, functionsCovered };
  }
}
