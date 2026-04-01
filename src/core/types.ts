/**
 * LNCAF Core Types
 * Derived from LLM-Native Coverage Annotation Format research.
 * Two-tier model: Universal Core + Language Extension.
 */

// ── Coverage Format Identification ──────────────────────────────

export type CoverageFormat =
  | 'lcov'
  | 'istanbul-json'
  | 'cobertura-xml'
  | 'jacoco-xml'
  | 'go-cover'
  | 'llvm-cov-json'
  | 'simplecov-json'
  | 'coverage-py-json'
  | 'unknown';

export type Language =
  | 'javascript' | 'typescript' | 'python' | 'go' | 'rust'
  | 'java' | 'kotlin' | 'csharp' | 'ruby' | 'swift'
  | 'unknown';

export type CoverageTool =
  | 'istanbul' | 'v8' | 'coverage-py' | 'go-cover'
  | 'llvm-cov' | 'jacoco' | 'simplecov' | 'unknown';

export interface CoverageSource {
  language: Language;
  tool: CoverageTool;
  sourceFormat: CoverageFormat;
}

// ── Universal Core Coverage Model ───────────────────────────────

export interface LineCoverage {
  lineNumber: number;
  hitCount: number;
  isExecutable: boolean;
  hasBranches: boolean;
  branchData: BranchData | null;
  functionEntry: FunctionEntry | null;
}

export interface BranchData {
  totalBranches: number;
  coveredBranches: number;
  /**
   * Human-readable descriptions of uncovered branch paths.
   * e.g. ["else never taken", "null case never taken"]
   * null when tool provides only counts.
   */
  uncoveredBranchDescriptions: string[] | null;
}

export interface FunctionEntry {
  functionName: string | null;
  hitCount: number;
  endLine: number | null;
  isSynthetic: boolean;
}

export interface FileSummary {
  linesTotal: number;
  linesCovered: number;
  branchesTotal: number;
  branchesCovered: number;
  functionsTotal: number;
  functionsCovered: number;
}

export interface FileCoverage {
  filePath: string;
  sourceHash: string | null;
  collectedAt: Date | null;
  source: CoverageSource;
  lines: Map<number, LineCoverage>;
  summary: FileSummary;
}

export type FileCoverageMap = Map<string, FileCoverage>;

// ── Annotation Format Types ─────────────────────────────────────

export type AnnotationTier = 'compact' | 'standard' | 'verbose';

export interface AnnotationOptions {
  tier: AnnotationTier;
  showCoveredLines: boolean;
  showHitCounts: boolean;
  showBranchDetails: boolean;
  maxTokenBudget: number;
}

// ── Adapter Interface ───────────────────────────────────────────

export interface CoverageAdapter {
  readonly format: CoverageFormat;
  canParse(filePath: string, contentPreview: string): boolean;
  parse(coverageFilePath: string, content: string): Promise<FileCoverageMap>;
}

// ── Staleness ───────────────────────────────────────────────────

export type StalenessMode = 'warn-and-show' | 'warn-and-hide' | 'silent-hide' | 'error';

export type StalenessCheckLevel = 'mtime' | 'linecount' | 'hash';
