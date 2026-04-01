# CLUSTER 2: Integration Architecture & Token Efficiency

```yaml
node:
  topic: Unified Coverage Integration Architecture
  goal: "Merge pipeline, multi-language abstraction, and token efficiency into single implementable system design"
  delta_s: 0.39
  zone: TRANSIT
  lambda: convergent
  insight: >-
    An 8-stage pipeline with adapter-pattern format isolation, two-tier
    universal/extension type hierarchy, and budget-aware adaptive density
    selection produces an architecture that handles all 8 coverage formats
    across 8 language ecosystems while respecting LLM context token constraints;
    the critical integration point is the Annotation Renderer, which must
    consume the unified FileCoverage model, consult the token budget, select the
    optimal format (A-G), and apply language-specific annotation rules -- all
    within a sub-millisecond rendering window after the one-time parse-and-cache
    cycle
```

---

## Executive Summary

This document synthesizes three depth-1 research outputs -- the Read Tool Integration Architecture (8-stage pipeline, 8 format adapters, caching), the Token Efficiency Benchmarks (Format G at 5% overhead, adaptive density strategies, context budget breakpoints), and the Multi-Language Coverage Semantics (18-interface unified abstraction, cross-language annotation rules) -- into a single engineering specification for a production-grade coverage annotation system.

The central architectural challenge is threefold. First, coverage data arrives in eight distinct formats (LCOV, Istanbul JSON, Cobertura XML, JaCoCo XML, Go cover profiles, LLVM-cov JSON, SimpleCov JSON, coverage.py JSON) with fundamentally different measurement philosophies: source-level statement instrumentation, bytecode/IR instruction instrumentation, and region/block-based source instrumentation. Second, the semantics of "a branch" differ across languages -- Istanbul uses AST-level conditional tracking, coverage.py uses arc-based control flow analysis, Go has no native branch concept, JaCoCo uses bytecode-level instruction branches, and Swift lacks branch coverage entirely. Third, the annotated output must fit within LLM context windows without overwhelming the token budget -- Format G achieves 5% overhead at 80% coverage while Format B costs 31%, and the system must dynamically select between them.

The solution is a layered architecture. The pipeline stages (discovery, detection, parsing, normalization, caching) feed into a two-tier data model: a universal core (per-line hit count, branch ratio, function entry) that every adapter populates, and a language-specific extension layer (discriminated union) carrying richer semantics. The Annotation Renderer consumes this model and applies a budget-aware format selection algorithm that degrades gracefully from Format B through Format G to Format F as token pressure increases. Language-specific annotation rules (Go: omit branch ratios; Python: preserve indentation; Rust: match-arm-level markers; Java: suppress synthetic bytecode; Swift: region-only mode) are encoded as renderer strategies keyed by the `CoverageSource.language` field.

The implementation roadmap spans four phases: MVP (Istanbul JSON for TypeScript, Format G annotation), multi-format (add LCOV, Cobertura, Go cover), multi-language (unified abstraction with all extensions), and adaptive density (budget-aware auto-selection). Performance targets: parse latency under 200ms for the largest format (2MB Istanbul JSON), annotation rendering under 1ms for a 500-line file, memory budget of 128MB holding approximately 3,700 cached file entries, and token overhead of 5-7% at Format G for typical 65% coverage.

---

## 1. Unified Architecture Blueprint

### 1.1 System Overview

The architecture integrates three concerns into a single pipeline: format-agnostic parsing (8 adapters), cross-language normalization (two-tier type model), and token-efficient annotation rendering (7 format strategies with adaptive selection).

```
+===========================================================================+
|                 COVERAGE ANNOTATION PIPELINE (Unified)                    |
|                                                                           |
|  INGESTION LAYER                                                          |
|  +-----------+   +-----------+   +------------+   +----------------+      |
|  | Coverage  |-->| Format    |-->| Normalizer |-->| Coverage Store |      |
|  | Discovery |   | Detector  |   | (Adapter)  |   | (LRU Cache)    |      |
|  +-----------+   +-----------+   +------------+   +----------------+      |
|        |               |               |                  |               |
|   walk-upward     8 detection     8 adapters        parse-once            |
|   root finder     rules by        Istanbul          serve-many            |
|   per ecosystem   extension +     coverage.py       Promise<Map>          |
|                   content sniff   Go cover           128MB budget         |
|                                   JaCoCo             500 file LRU         |
|                                   Cobertura                               |
|                                   LLVM-cov                                |
|                                   SimpleCov                               |
|                                   LCOV                                    |
|                                        |                                  |
|                                        v                                  |
|                              +------------------+                         |
|                              | Unified Data     |                         |
|                              | Model (2-Tier)   |                         |
|                              |                  |                         |
|                              | Universal Core:  |                         |
|                              |  LineCoverage    |                         |
|                              |  BranchData      |                         |
|                              |  FunctionEntry   |                         |
|                              |  FileSummary     |                         |
|                              |                  |                         |
|                              | Extension Layer: |                         |
|                              |  IstanbulExt     |                         |
|                              |  CoveragePyExt   |                         |
|                              |  GoCoverExt      |                         |
|                              |  LlvmCovExt      |                         |
|                              |  JaCoCoExt       |                         |
|                              |  CoverletExt     |                         |
|                              |  SimpleCovExt    |                         |
|                              +------------------+                         |
|                                        |                                  |
|  RENDERING LAYER                       |                                  |
|  +-----------+   +-----------+   +-----v------+   +----------------+      |
|  | Read Tool |-->| Source    |-->| Annotation |-->| Formatted      |      |
|  | Request   |   | Map       |   | Renderer   |   | Output         |      |
|  | (file +   |   | Resolver  |   |            |   |                |      |
|  |  coverage |   |           |   | Budget-    |   | cat -n + cov   |      |
|  |  =true)   |   | TS->JS    |   | Aware      |   | annotations    |      |
|  +-----------+   | remap     |   | Format     |   +----------------+      |
|                  +-----------+   | Selection  |                           |
|                                  |            |                           |
|  TOKEN BUDGET ENGINE             | Strategies:|                           |
|  +-----------+                   |  Format A  |                           |
|  | Context   |------------------>|  Format B  |                           |
|  | Budget    |  budget avail     |  Format C  |                           |
|  | Tracker   |  overhead cap     |  Format D  |                           |
|  +-----------+                   |  Format E  |                           |
|                                  |  Format F  |                           |
|                                  |  Format G  |                           |
|                                  +------------+                           |
|                                                                           |
|  LANGUAGE RULES ENGINE                                                    |
|  +-------------------------------------------------------------------+    |
|  | Language-Specific Annotation Rules                                |    |
|  |  JS/TS: suppress synthetic async branches, show ?? branches       |    |
|  |  Python: preserve indentation, arc-based descriptions             |    |
|  |  Go: omit branch ratios, highlight error blocks                   |    |
|  |  Rust: match-arm-level markers, instantiation coverage            |    |
|  |  Java: suppress synthetic bytecode, show lambda coverage          |    |
|  |  C#: suppress CompilerGenerated, show null-conditional branches   |    |
|  |  Ruby: guard clause annotation, safe-nav branches                 |    |
|  |  Swift: region-only mode, no branch ratios                        |    |
|  +-------------------------------------------------------------------+    |
+===========================================================================+
```

### 1.2 Eight Pipeline Stages (Detailed)

**Stage 1 -- Coverage Discovery**: Walks upward from the source file's directory to locate the project root by matching ecosystem manifest files (`package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`, `pom.xml`, `build.gradle`, `Gemfile`). Then probes ecosystem-specific candidate coverage file paths in priority order. Configuration overrides in `.coverage-config.yml` take precedence over auto-detection.

**Stage 2 -- Format Detector**: Applies 8 detection rules ordered by priority (10-40), inspecting file extension and the first 512 bytes of content. Rules match LCOV (`SF:` header), Istanbul JSON (`"s":` key pattern), coverage.py JSON (`"meta":` + `"executed_lines":`), SimpleCov JSON (`"timestamp":` + `"covered_percent":`), LLVM-cov JSON (`"segments":`), Cobertura XML (`<coverage` with `line-rate`), JaCoCo XML (`<report` with `name`), and Go cover profiles (`mode:` header). First match wins.

**Stage 3 -- Normalizer (Adapter)**: The matched adapter parses the full coverage file and emits a `FileCoverageMap` in the unified two-tier data model. Each adapter populates the universal core fields (hitCount, isExecutable, branchData, functionEntry) and its language-specific extension variant.

**Stage 4 -- Coverage Store (LRU Cache)**: Two-level cache architecture: (a) a Coverage File Parse Cache keyed by coverage file path storing `Promise<FileCoverageMap>` to prevent duplicate concurrent parses, and (b) a File Coverage Cache keyed by source file path with LRU eviction. Default configuration: 500 file entries, 128MB memory budget, mtime-based staleness invalidation.

**Stage 5 -- Staleness Check**: Three-tier cascade: mtime comparison (2 stat() calls, cheapest), line count comparison (read source file, compare scalar), SHA-256 hash comparison (full read + hash, most expensive). Configurable response modes: `warn-and-show`, `warn-and-hide`, `silent-hide`, `error`.

**Stage 6 -- Source Map Resolution**: For transpiled languages (TypeScript, Babel, CoffeeScript), uses `SourceMapConsumer` with `LEAST_UPPER_BOUND` bias to remap compiled-file line numbers to original source coordinates. Handles V8 native coverage via `NODE_V8_COVERAGE` as an alternative path.

**Stage 7 -- Budget-Aware Format Selection**: The token budget engine estimates overhead for each candidate format and selects the richest format that fits within the available budget. Degradation order: B -> E -> D -> A -> G -> F. When no budget constraint is active, the configured default format is used.

**Stage 8 -- Annotation Renderer**: Uses a strategy pattern where each format (A-G) implements a `FormatStrategy` producing the annotation prefix for a single line. Language-specific rules modify the rendering behavior (suppress synthetic lines, adjust branch annotation text, handle indentation).

### 1.3 Data Flow Contract

Each pipeline stage has an explicit input/output contract:

| Stage | Input | Output |
|---|---|---|
| Discovery | Source file path | Coverage file path(s) + ecosystem |
| Detector | Coverage file path + first 512 bytes | `CoverageFormat` enum |
| Normalizer | Coverage file content + format + options | `FileCoverageMap` (unified model) |
| Store | `FileCoverageMap` | Cached `FileCoverage` per source path |
| Staleness | Source file path + cached entry | `StaleStatus` (fresh/stale/unknown) |
| Source Map | Compiled-file `LineCoverage` map | Source-file `LineCoverage` map |
| Budget | File line count + coverage % + budget | `AnnotationFormat` selection |
| Renderer | Source lines + `FileCoverage` + format + options | Annotated output string |

---

## 2. Consolidated TypeScript Interfaces

The integration architecture document defined a normalized data model centered on `FileCoverage`, `LineCoverage`, `BranchCoverage`, and `FunctionCoverage`. The multi-language document defined a parallel two-tier hierarchy with a universal core (`LineCoverage`, `BranchData`, `FunctionEntry`, `FileCoverage`, `FileSummary`) and a language-specific extension layer (7 discriminated union variants with 18 total interfaces). Below is the consolidated, non-redundant type suite that merges both.

### 2.1 Design Decisions for Consolidation

**Conflict 1: Branch representation**. The integration architecture doc uses a `BranchCoverage` interface with `arms: BranchArm[]`, `branchType`, and derived `coveredArmCount`/`totalArmCount`. The multi-language doc uses a simpler `BranchData` interface with `totalBranches`, `coveredBranches`, and `uncoveredBranchDescriptions`. Resolution: the integration architecture's detailed model becomes the internal representation within adapters, while the multi-language document's `BranchData` becomes the universal core field on `LineCoverage`. The detailed `BranchArm` data is retained in the language-specific extensions where tools provide it.

**Conflict 2: LineCoverage fields**. The integration architecture doc stores `branches: BranchCoverage[]` directly on `LineCoverage`. The multi-language doc uses `hasBranches: boolean` + `branchData: BranchData | null` + `ext: LanguageExtension | null`. Resolution: adopt the multi-language pattern as the public interface. It cleanly handles languages without branch data (Go, Swift) via the `hasBranches=true, branchData=null` state.

**Conflict 3: CoverageFormat vs. CoverageTool**. The integration architecture doc defines `CoverageFormat` as a union of format names (`'lcov' | 'istanbul-json' | ...`). The multi-language doc defines `CoverageTool` as a union of tool names (`'istanbul' | 'v8' | ...`) plus a `Language` type. Resolution: retain both. `CoverageFormat` identifies the file format for parsing. `CoverageSource` (containing `Language` + `CoverageTool`) identifies the semantic origin for rendering rules.

### 2.2 Complete Type Hierarchy

```typescript
// ==================================================================
// CORE LOCATION TYPES
// ==================================================================

/** Zero-based column, one-based line (source map convention). */
export interface SourcePosition {
  line: number;    // 1-based
  column: number;  // 0-based
}

export interface SourceRange {
  start: SourcePosition;
  end: SourcePosition;
}

// ==================================================================
// COVERAGE FORMAT IDENTIFICATION
// ==================================================================

/** File format identifier for parser selection. */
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

/** Language ecosystem identifier. */
export type Language =
  | 'javascript' | 'typescript' | 'python' | 'go' | 'rust'
  | 'java' | 'kotlin' | 'scala' | 'csharp' | 'ruby' | 'swift'
  | 'unknown';

/** Coverage tool identifier. */
export type CoverageTool =
  | 'istanbul' | 'v8' | 'coverage-py' | 'go-cover'
  | 'llvm-cov' | 'tarpaulin' | 'jacoco' | 'coverlet'
  | 'opencover' | 'simplecov' | 'unknown';

/** Identifies the semantic origin of coverage data. */
export interface CoverageSource {
  language: Language;
  tool: CoverageTool;
  toolVersion: string | null;
  /** The file format that was parsed to produce this data. */
  sourceFormat: CoverageFormat;
}

// ==================================================================
// UNIVERSAL CORE COVERAGE MODEL
// ==================================================================

/**
 * Coverage status for a single source line.
 * Populated by every language adapter. Extension data in `ext`.
 */
export interface LineCoverage {
  /** 1-indexed line number in the source file. */
  lineNumber: number;

  /**
   * Execution count. 0 = uncovered. Positive = executed N times.
   * Go 'set' mode yields only 0 or 1.
   */
  hitCount: number;

  /**
   * Whether this line contains executable code.
   * false for: blank lines, comments, closing braces,
   * type declarations (TS), docstrings (Python), etc.
   */
  isExecutable: boolean;

  /**
   * Whether this line contains a branch construct.
   * Independent of whether branch details are available.
   * hasBranches=true + branchData=null -> branches exist but tool
   *   does not provide data (Go profile, Swift).
   */
  hasBranches: boolean;

  /**
   * Branch coverage data. null when no branches on line OR when
   * the tool does not provide branch data. Use hasBranches to
   * distinguish these two cases.
   */
  branchData: BranchData | null;

  /**
   * Function entry annotation. Present only on the declaration
   * line of a function/method.
   */
  functionEntry: FunctionEntry | null;

  /** Language-specific extension data (discriminated union). */
  ext: LanguageExtension | null;
}

/** Universal branch coverage data for a line. */
export interface BranchData {
  /** Total branches on this line. */
  totalBranches: number;
  /** Number of branches taken at least once. */
  coveredBranches: number;
  /**
   * Human-readable descriptions of uncovered branch paths.
   * Available when the tool provides named/directional data.
   * Examples: "else branch never taken", "exit to line 25 never taken".
   * null when tool provides only counts (Go reconstruction, some JaCoCo).
   */
  uncoveredBranchDescriptions: string[] | null;
}

/** Function entry coverage data. */
export interface FunctionEntry {
  /** Function/method name. null for anonymous functions. */
  functionName: string | null;
  /** Call count. 0 = function never called. */
  hitCount: number;
  /** End line of the function body (when available). */
  endLine: number | null;
  /**
   * Whether this is a synthetic/compiler-generated function.
   * true for: TS async state machines, Java lambda bridges,
   * C# MoveNext(), Ruby eval'd functions.
   * When true, annotation is suppressed.
   */
  isSynthetic: boolean;
}

/** File-level summary statistics. */
export interface FileSummary {
  linesTotal: number;
  linesCovered: number;
  lineCoveragePercent: number;         // 0-100, 1 decimal
  branchesTotal: number;
  branchesCovered: number;
  branchCoveragePercent: number | null; // null when branch data unavailable
  functionsTotal: number;
  functionsCovered: number;
  functionCoveragePercent: number;
  statementsTotal: number | null;       // Istanbul/NYC only
  statementsCovered: number | null;
}

/** File-level coverage data: the primary cached unit. */
export interface FileCoverage {
  /** Canonical absolute path to the source file. */
  filePath: string;
  /** SHA-256 hash of source file at coverage collection time. */
  sourceHash: string | null;
  /** Timestamp when coverage was collected (Unix epoch ms). */
  collectedAt: number | null;
  /** Modification time of coverage report file. */
  coverageTimestamp: Date | null;
  /** Semantic origin of this data. */
  source: CoverageSource;
  /** Per-line coverage data. Sparse: only executable lines as keys. */
  lines: Map<number, LineCoverage>;
  /** File-level summary. */
  summary: FileSummary;
}

/** Top-level map: source file path -> coverage data. */
export type FileCoverageMap = Map<string, FileCoverage>;

// ==================================================================
// LANGUAGE-SPECIFIC EXTENSION LAYER (Discriminated Union)
// ==================================================================

export type LanguageExtension =
  | IstanbulExtension
  | CoveragePyExtension
  | GoCoverExtension
  | LlvmCovExtension
  | JaCoCoExtension
  | CoverletExtension
  | SimpleCovExtension;

export interface IstanbulExtension {
  kind: 'istanbul';
  statementIds: string[];
  allStatementsExecuted: boolean;
  istanbulBranches: IstanbulBranchEntry[];
}

export interface IstanbulBranchEntry {
  type: 'if' | 'switch' | 'cond-expr' | 'logical' | 'default-arg' | string;
  pathCounts: number[];
  uncoveredPaths: string[];
}

export interface CoveragePyExtension {
  kind: 'coverage-py';
  arcs: CoveragePyArc[];
  pragma: 'no-cover' | 'no-branch' | null;
}

export interface CoveragePyArc {
  fromLine: number;
  toLine: number;       // negative = exit (-1 = return, -2 = exception)
  executed: boolean;
  description: string | null;
}

export interface GoCoverExtension {
  kind: 'go-cover';
  mode: 'set' | 'count' | 'atomic';
  blocks: GoBlock[];
}

export interface GoBlock {
  start: { line: number; col: number };
  end: { line: number; col: number };
  numStatements: number;
  hitCount: number;
}

export interface LlvmCovExtension {
  kind: 'llvm-cov';
  regions: LlvmRegion[];
  isGenericInstantiation: boolean;
  instantiations: LlvmInstantiation[] | null;
}

export interface LlvmRegion {
  startCol: number;
  endCol: number;
  count: number;
  isGap: boolean;
}

export interface LlvmInstantiation {
  name: string;
  hitCount: number;
}

export interface JaCoCoExtension {
  kind: 'jacoco';
  instructions: { missed: number; covered: number };
  bytecodeBranches: { missed: number; covered: number };
  isSynthetic: boolean;
}

export interface CoverletExtension {
  kind: 'coverlet';
  sequencePoints: CoverletSequencePoint[];
  branchPoints: CoverletBranchPoint[];
  isCompilerGenerated: boolean;
}

export interface CoverletSequencePoint {
  startLine: number; startColumn: number;
  endLine: number;   endColumn: number;
  hitCount: number;
}

export interface CoverletBranchPoint {
  offset: number;
  path: number;
  hitCount: number;
}

export interface SimpleCovExtension {
  kind: 'simplecov';
  branches: SimpleCovBranch[] | null;
  isOneshot: boolean;
}

export interface SimpleCovBranch {
  type: 'if' | 'unless' | 'while' | 'until' | 'case' | 'rescue' | string;
  branchId: number;
  startPos: [number, number];
  endPos: [number, number];
  paths: { name: string; count: number }[];
}

// ==================================================================
// ADAPTER CONTRACT
// ==================================================================

export interface CoverageAdapter {
  readonly format: CoverageFormat;
  readonly tool: CoverageTool;
  canParse(filePath: string, contentPreview: string): boolean;
  parse(
    coverageFilePath: string,
    content: string,
    options: AdapterOptions
  ): Promise<FileCoverageMap>;
}

export interface AdapterOptions {
  projectRoot: string;
  resolveSourceMaps: boolean;
  includeSynthetic?: boolean;
  reconstructBranches?: boolean;  // Go: reconstruct from block adjacency
  includeGlobs?: string[];
  excludeGlobs?: string[];
}

// ==================================================================
// COVERAGE STORE
// ==================================================================

export interface CoverageStore {
  getCoverage(sourceFilePath: string): Promise<FileCoverage | null>;
  loadCoverageFile(coverageFilePath: string): Promise<void>;
  invalidate(sourceFilePath: string): void;
  invalidateCoverageFile(coverageFilePath: string): void;
  clear(): void;
  readonly stats: CacheStats;
}

export interface CacheStats {
  entryCount: number;
  estimatedMemoryBytes: number;
  hitCount: number;
  missCount: number;
  evictionCount: number;
  staleCount: number;
}

export interface CoverageStoreEntry {
  coverage: FileCoverage;
  lastAccessedAt: number;
  memorySizeBytes: number;
  isStale: boolean | null;
}

// ==================================================================
// ANNOTATION RENDERER
// ==================================================================

export type AnnotationFormat = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export interface AnnotationRenderer {
  render(
    sourceLines: string[],
    coverage: FileCoverage | null,
    options: AnnotationOptions
  ): string;
}

export interface AnnotationOptions {
  format: AnnotationFormat;
  lineRange?: { start: number; end: number };
  showCoveredLines: boolean;
  showHitCounts: boolean;
  showBranchDetails: boolean;
  maxAnnotationTokensBudget?: number;
  stalenessWarning?: string;
  /** Language-specific rendering rules (from CoverageSource). */
  language?: Language;
}

export interface FormatStrategy {
  prefix(
    line: LineCoverage | undefined,
    lineNum: number,
    options: AnnotationOptions
  ): string;
  separator(): string;
}

// ==================================================================
// FORMAT DETECTION
// ==================================================================

export interface DetectionRule {
  priority: number;
  test(filePath: string, contentPreview: string): boolean;
  format: CoverageFormat;
}
```

**Interface count**: 32 interfaces/types total. The integration architecture doc contributed 18, the multi-language doc contributed 18, and consolidation eliminated 4 redundancies while adding 0 new interfaces beyond what was needed for merging.

---

## 3. Phased Implementation Roadmap

### Phase 1: MVP (Weeks 1-4)

**Scope**: Istanbul JSON parsing for TypeScript files, Format G annotation output, basic caching.

| Deliverable | Description | Estimated LOC |
|---|---|---|
| `IstanbulAdapter` | Parse `coverage-final.json`, populate universal core + IstanbulExtension | 350 |
| `CoverageStore` (basic) | Single-level LRU cache, mtime staleness check, no file watcher | 200 |
| `CoverageDiscovery` (Node only) | Walk-upward from `package.json`, probe `coverage/lcov.info` and `coverage/coverage-final.json` | 150 |
| `FormatDetector` (Istanbul only) | Content sniff for Istanbul JSON signature | 50 |
| `AnnotationRenderer` (Format G) | Uncovered-only single-char prefix renderer | 100 |
| `ReadToolIntegration` | `coverage=true` parameter handling, integration flow | 150 |
| Test fixtures | Known TypeScript files with Istanbul coverage JSON, expected output | 200 |
| **Total** | | **~1,200** |

**MVP acceptance criteria**:
- `Read file_path=src/service.ts coverage=true` returns annotated output with `-` markers on uncovered lines
- Parse latency under 30ms for a 200KB Istanbul JSON
- Cache hit returns coverage in under 1ms
- Stale coverage detected when source file mtime > coverage file mtime

### Phase 2: Multi-Format (Weeks 5-8)

**Scope**: Add LCOV, Cobertura XML, Go cover, and JaCoCo XML adapters. Format B renderer. Basic format auto-detection.

| Deliverable | Description | Estimated LOC |
|---|---|---|
| `LcovAdapter` | State machine parser for LCOV tracefiles | 250 |
| `CoberturaAdapter` | SAX streaming XML parser for Cobertura format | 200 |
| `GoCoverAdapter` | Text profile parser with block-to-line interpolation | 200 |
| `JaCoCoAdapter` | XML parser for JaCoCo `<line>` elements with mi/ci/mb/cb | 250 |
| `FormatDetector` (full) | 8-rule priority-ordered detection with content sniffing | 120 |
| `CoverageDiscovery` (multi-ecosystem) | Add Python, Go, Rust, Java, Ruby candidate paths | 100 |
| `FormatBStrategy` | Compact code prefix renderer (`[COV]`, `[---]`, `[B:x/y]`) | 80 |
| `FormatAStrategy` | Single-char prefix renderer | 40 |
| Source map resolution | `SourceMapConsumer` integration for TypeScript -> JavaScript remap | 200 |
| **Total** | | **~1,440** |

**Phase 2 acceptance criteria**:
- Auto-detection correctly identifies format for all 5 supported types
- Go coverage profiles correctly interpolated to per-line data
- JaCoCo partial instruction coverage surfaced via `JaCoCoExtension`
- Source map resolution correctly remaps compiled JS line numbers to TS source lines

### Phase 3: Multi-Language (Weeks 9-14)

**Scope**: Remaining adapters (LLVM-cov, SimpleCov, coverage.py), full language extension layer, language-specific annotation rules.

| Deliverable | Description | Estimated LOC |
|---|---|---|
| `CoveragePyAdapter` | JSON parser for `coverage.json`, arc-to-branch mapping | 250 |
| `LlvmCovAdapter` | Segment array state machine parser for Rust/Swift | 400 |
| `SimpleCovAdapter` | JSON array parser with branch hash extraction | 150 |
| `CoverletAdapter` | JSON parser for Coverlet sequence/branch points | 250 |
| Language-specific renderers | 8 renderer rule sets keyed by `CoverageSource.language` | 300 |
| Format E strategy | Hybrid margin with rich branch annotations | 120 |
| Format D strategy | Block header with selective inline markers | 100 |
| Synthetic suppression | Cross-language synthetic line filtering | 80 |
| Multi-coverage merging | `union-max` merge for sharded CI coverage files | 150 |
| File watcher integration | Chokidar v4 for coverage file change auto-invalidation | 100 |
| **Total** | | **~1,900** |

**Phase 3 acceptance criteria**:
- All 8 coverage formats parsed and normalized to unified model
- Language-specific extensions populated for all 7 extension variants
- Rust match arm coverage visible at arm level in annotation
- Python indentation preserved in annotation output
- Java synthetic bytecode lines suppressed from annotation
- Swift annotation omits branch ratios entirely

### Phase 4: Adaptive Density (Weeks 15-18)

**Scope**: Budget-aware format selection, auto-density strategies, Format F/C, delta encoding for iterative workflows.

| Deliverable | Description | Estimated LOC |
|---|---|---|
| Token budget estimator | Per-format overhead calculation using calibrated constants | 120 |
| Auto-density selector | File-size-based format selection (B -> E -> A -> G -> F) | 80 |
| Threshold-based selector | Coverage-percentage-based density adaptation | 60 |
| Budget-aware annotator | Multi-file session budget tracking with graceful degradation | 150 |
| Region-based density | Per-function annotation density classification | 200 |
| Format F strategy | Summary-only block with RLE-compressed uncovered ranges | 100 |
| Format C strategy | Inline suffix comment renderer | 60 |
| Delta encoding | Coverage diff between sessions for iterative workflows | 200 |
| Configuration schema | `.coverage-config.yml` with Zod validation | 150 |
| **Total** | | **~1,120** |

**Phase 4 acceptance criteria**:
- Budget-aware selection never exceeds configured token budget
- Auto-density correctly selects Format F for files over 1,200 lines
- Delta encoding reduces re-annotation overhead by 70%+ on second pass
- Configuration validates at startup with clear error messages

### Total Implementation Estimate

| Phase | LOC | Duration |
|---|---|---|
| Phase 1: MVP | ~1,200 | Weeks 1-4 |
| Phase 2: Multi-Format | ~1,440 | Weeks 5-8 |
| Phase 3: Multi-Language | ~1,900 | Weeks 9-14 |
| Phase 4: Adaptive Density | ~1,120 | Weeks 15-18 |
| **Total** | **~5,660** | **18 weeks** |

---

## 4. Performance Budget & SLA Targets

### 4.1 Parse Latency SLA

| Format | Typical File Size | Target Latency | Measured Estimate | Strategy |
|---|---|---|---|---|
| LCOV | 50 KB (500 files) | < 20 ms | ~15 ms | Line-by-line state machine |
| Istanbul JSON | 200 KB (medium) | < 40 ms | ~30 ms | JSON.parse + iteration |
| Istanbul JSON | 2 MB (large) | < 200 ms | ~180 ms | JSON.parse; consider streaming for >10MB |
| Cobertura XML | 100 KB | < 30 ms | ~25 ms | SAX streaming parser |
| JaCoCo XML | 150 KB | < 40 ms | ~35 ms | SAX streaming parser |
| Go cover | 20 KB | < 10 ms | ~5 ms | Simple line-by-line |
| LLVM-cov JSON | 500 KB | < 80 ms | ~70 ms | Segment array iteration |
| coverage.py JSON | 30 KB | < 15 ms | ~10 ms | JSON.parse + array iteration |
| SimpleCov JSON | 80 KB | < 25 ms | ~20 ms | JSON.parse + array iteration |

**SLA rule**: All one-time parse operations must complete in under 200ms on an M1-class machine. For Istanbul JSON files exceeding 10MB, parsing must be offloaded to a `worker_threads` background thread.

**Cache hit latency**: < 1 ms. After the initial parse, subsequent `getCoverage()` calls for any file in the same coverage report must return in sub-millisecond time from the LRU cache.

### 4.2 Annotation Rendering SLA

| File Size | Target | Strategy |
|---|---|---|
| 50-200 lines | < 0.5 ms | Array join (not string concatenation) |
| 200-500 lines | < 1 ms | Array join |
| 500-1000 lines | < 2 ms | Array join |
| 1000-2000 lines | < 5 ms | Array join; consider streaming output |

**SLA rule**: Rendering must use an array of strings joined at the end, never repeated string concatenation (which is O(n^2)). For files over 1,000 lines, rendering overhead must stay under 5ms.

### 4.3 Memory Budget SLA

| Component | Budget | Holds Approximately |
|---|---|---|
| File Coverage Cache (LRU) | 128 MB (default) | ~3,700 typical files (300 lines, 50 branches, 20 functions each = ~34KB per entry) |
| Parse Cache | Bounded by File Coverage Cache | One `Promise<FileCoverageMap>` per distinct coverage file |
| Staleness Metadata Index | ~1.5 MB for 10K files | ~150 bytes per entry (2 dates + 32-byte hash) |
| **Total runtime memory** | **< 132 MB** | Configurable via `cache.maxMemoryMB` |

Memory estimation formula per `FileCoverage` entry:
```
200 (base) + (lines * 80) + (branches * 120) + (functions * 150) + (strings * 2)
```

### 4.4 Token Overhead SLA Targets

| Format | Overhead at 65% Coverage | Overhead at 80% Coverage | Target |
|---|---|---|---|
| Format A | 9.5% (constant) | 9.5% | < 10% |
| Format B | 31.4% (constant) | 31.4% | < 35% |
| Format E | 15.7% | 13.3% | < 18% |
| Format G | 5.0% | 3.3% | < 7% |
| Format F | 2.4% (200 lines) to 0.1% (2000 lines) | same | < 3% |

**Budget breakpoints** (max file size before format becomes infeasible):

| Context Budget | Format B Max Lines | Format G Max Lines | Format F Max Lines |
|---|---|---|---|
| 32K tokens | 2,286 | 2,991 | ~9,500 |
| 65K tokens | 4,643 | 6,076 | ~19,000 |
| 100K tokens | 7,143 | 9,346 | ~29,000 |

**Auto-degradation thresholds** (default configuration):

| File Size (lines) | Auto-Selected Format | Token Overhead |
|---|---|---|
| 0-150 | Format B (compact codes) | ~31% |
| 151-400 | Format E (hybrid margin) | ~16% |
| 401-800 | Format A (single-char) | ~10% |
| 801-1200 | Format G (uncovered-only) | ~5% |
| >1200 | Format F (summary-only) | <2.5% |

### 4.5 Rules of Thumb for Quick Estimation

```
Rule 1: Each 100 lines of TypeScript = ~1,050 tokens after Read tool prefix
Rule 2: Format G costs 5-7% overhead at 70-80% coverage (cheapest inline)
Rule 3: Format B costs ~33% overhead regardless of coverage (predictable)
Rule 4: Uncovered-only mode cuts any format's overhead by 60-65%
Rule 5: For 32K budgets, stay under 3,000 lines with Format B
Rule 6: For 100K budgets, stay under 7,000 lines with Format B
Rule 7: Inline annotation beats separate coverage block for LLM reasoning quality
```

---

## 5. Cross-Language Annotation Rules

### 5.1 Universal Rules (All Languages)

These five rules guarantee consistent annotation semantics regardless of source language.

**Rule U1**: A `[---]` / `-` marker is applied if and only if `hitCount === 0 && isExecutable === true`. Never mark non-executable lines as uncovered.

**Rule U2**: A `[B:x/y]` marker is applied if and only if `branchData !== null && branchData.totalBranches > 0`. When `branchData === null` and `hasBranches === true` (Go, Swift), omit the branch ratio entirely. An ambiguous ratio is worse than no ratio.

**Rule U3**: `hitCount` represents execution frequency. Go's `set` mode produces 0 or 1. The renderer must normalize display to distinguish "never executed" from "executed". When displaying counts (Format C/E), note `[mode: set]` for Go profiles.

**Rule U4**: Function entry annotations use `[FNX]` (function never called) or `[FNC]` (function called) uniformly regardless of language.

**Rule U5**: Lines where `functionEntry.isSynthetic === true` or extension-level `isSynthetic`/`isCompilerGenerated`/`pragma` flags are set receive no annotation. Synthetic code is suppressed.

### 5.2 JavaScript/TypeScript (Istanbul, V8)

| Construct | Annotation Behavior |
|---|---|
| `??` (nullish coalescing) | `[B:1/2]` with description "null-path never reached" or "default always used" |
| `?.` (optional chaining) | `[B:1/2]` per `?.` operator in chain |
| Default parameters `(x = 0)` | `[B:1/2]` on function signature line with "default parameter never/always used" |
| `&&` / `\|\|` logical operators | `[B:1/2]` with "short-circuit path" description |
| Async state machine (Babel ES5 target) | Suppress synthetic switch branches from transpiled generator |
| TypeScript interfaces, `declare`, type aliases | `isExecutable: false` -- no annotation |
| Decorators (`@Injectable()`) | Executable, annotate normally |
| Generator `yield` | Each `yield` is a separate statement; annotate per-line |

**Format B example (TypeScript)**:
```
[FNC]    1  function processUser(user: User | null): string {
[COV]    2    if (user === null) {
[---]    3      return "anonymous";
[COV]    4    }
[COV]    5    return user.name;
[   ]    6  }
```

### 5.3 Python (coverage.py)

| Construct | Annotation Behavior |
|---|---|
| Indentation | Annotation prefix placed BEFORE indentation, never as trailing suffix |
| Arc-based branches | `[B:1/2 \| exit to line N never taken]` using arc descriptions |
| Comprehension filters | `[B:1/2 \| filter-false never reached]` for `[x for x in items if pred(x)]` |
| `# pragma: no cover` | Entire line/block suppressed from annotation |
| `# pragma: no branch` | Branch annotation suppressed; line coverage shown normally |
| `async def` false branch reports | Display `[~]` (partial, informational) not `[B:0/2]` (actionable) |
| `while True:` loops | Auto-suppress "exit branch never taken" (structurally uncoverable) |
| `pass` statements | Executable (`isExecutable: true`), annotate normally |

**Format B example (Python)**:
```
[FNC]    1  def process_user(user):
[B:1/2]  2      if user is None:          # arc: exit to line 3 never taken
[---]    3          return "anonymous"
[COV]    4      return user.name
```

### 5.4 Go (go cover)

| Construct | Annotation Behavior |
|---|---|
| Branch ratios | OMIT entirely. Go has no native branch data. Never show `[B:x/y]` |
| Error pattern blocks (`if err != nil`) | Mark with `[---]` on all lines of the block. Highlight as test gap |
| `&&`/`\|\|` sub-expressions | No sub-expression data available. Single block annotation only |
| `set` mode vs `count` mode | Note `[mode: set]` when displaying hit counts |
| `atomic` mode | Goroutine-safe counts; display accumulated total |
| Go generics (1.18+) | In Go 1.20+ whole-program mode, separate instantiations may appear |

**Format G example (Go)**:
```
         1  func processUser(user *User) string {
-        2    if user == nil {
-        3      return "anonymous"
-        4    }
         5    return user.Name
         6  }
```

Note: no `[B:x/y]` markers. Lines 2-4 marked with `-` only (uncovered block).

### 5.5 Rust (llvm-cov)

| Construct | Annotation Behavior |
|---|---|
| `match` arms | Per-arm annotation, NOT per-`match`-expression. Each arm is a region |
| Guard clauses (`if self.is_valid()`) | `[~]` on guard line with "guard: true-path never taken" |
| `?` operator | Two-arm match desugaring. Common uncovered branch: error early return |
| Macro expansion (`println!`, `vec!`) | Suppress sub-macro region coverage; show top-level macro call line only |
| Generic instantiations | Show `[instantiations: i32(3x), String(0x)]` via `LlvmCovExtension` |
| Short-circuit `&&`/`\|\|` | Multiple regions tracked; show branch ratio |

**Format B example (Rust)**:
```
[COV]    1  match self.status {
[COV]    2      Status::Active => {
[COV]    3          self.process()
[COV]    4      }
[---]    5      Status::Suspended(reason) => {
[---]    6          log::warn!("suspended: {}", reason);
[---]    7          false
[---]    8      }
[---]    9      Status::Closed => false,
[   ]   10  }
```

### 5.6 Java (JaCoCo)

| Construct | Annotation Behavior |
|---|---|
| Synthetic bytecode | Suppress annotation on `isSynthetic: true` lines (lambda bridges, inner class accessors, String switch duplicates) |
| Partial instruction coverage | Show `[~]` with "partial: N/M instructions covered" using `JaCoCoExtension` |
| Lambda bodies in streams | Annotate lambda body lines separately: `[---] .filter(x -> x.isActive())  [lambda: never called]` |
| Switch expressions (Java 14+) | Each case is a bytecode branch; show `[B:x/y]` at switch line |
| Record patterns (Java 21) | Accessor calls are instrumented individually |

**Format B example (Java)**:
```
[FNC]    1  public String processUser(User user) {
[B:1/2]  2    if (user == null) {
[---]    3      return "anonymous";
[---]    4    }
[COV]    5    return user.getName();
[   ]    6  }
```

### 5.7 C# (Coverlet)

| Construct | Annotation Behavior |
|---|---|
| Async state machine `MoveNext()` | Auto-suppressed via `[CompilerGenerated]`; no annotation |
| `?.` null-conditional operator | `[B:1/2]` with "null-path at 'x?.' never taken" |
| `??` null-coalescing operator | `[B:1/2]` with branch path description |
| LINQ query syntax | Annotate lambda-implementing lines; note that query syntax may not align |
| Sequence point coverage | Show via `CoverletExtension.sequencePoints` when richer annotation needed |

### 5.8 Ruby (SimpleCov)

| Construct | Annotation Behavior |
|---|---|
| Guard clauses (`return if condition`) | `[B:1/2]` with path names from `SimpleCovBranch.paths` (:then/:else) |
| Safe navigation `&.` | `[B:1/2]` tracking nil-check branch |
| `case`/`when` | Each `when` clause is a branch path |
| `eval`-based code | Pass through if `SimpleCov.enable_coverage :eval` is set |
| Oneshot mode | Note that hitCount is boolean (0 or 1 only) |

### 5.9 Swift (llvm-cov)

| Construct | Annotation Behavior |
|---|---|
| Branch ratios | OMIT entirely. Swift has NO branch coverage support |
| `switch`/`case` pattern matching | Region-level annotation only: mark uncovered case blocks with `[---]` |
| `guard let ... else` | Guard-else block is a region; annotate with `[region: guard-else never entered]` |
| Optional chaining `?.` | No branch data; only region coverage available |
| Actors and `async/await` | Region coverage generally accurate; concurrent collection requires care |

**Format B example (Swift)**:
```
[FNC]    1  func processUser(_ user: User?) -> String {
[COV]    2    guard let user = user else {
[---]    3      return "anonymous"            [region: guard-else never entered]
[---]    4    }
[COV]    5    return user.name
[   ]    6  }
```

Note: no `[B:x/y]` markers. Use `[region: ...]` descriptors instead.

---

## 6. Open Questions for Future Research

### 6.1 Architectural Questions

**Q1: Streaming JSON parse for large Istanbul files**. The MVP uses `JSON.parse()` which blocks the main thread for files over 2MB. Should the system use `@streamparser/json` to parse only the entry for the requested file path? This reduces peak memory and parse latency but adds implementation complexity. The parse-once cache mitigates the problem for repeated reads but does not help the first read.

**Q2: V8-native coverage as primary path**. Using `NODE_V8_COVERAGE` with `c8` bypasses Istanbul's `v8-to-istanbul` conversion and may produce more accurate branch coverage. Should the system prefer V8-native coverage when available, falling back to Istanbul JSON? This adds a ninth format adapter but potentially improves TypeScript coverage accuracy.

**Q3: Go Coverage 2.0 binary format**. Go 1.20+ introduced binary `.covmeta`/`.covcounters` files for integration test coverage. Supporting this requires either a Go binary dependency (`go tool covdata`) or a JavaScript port of the binary parser. What is the adoption rate of Go 1.20+ coverage in CI pipelines?

**Q4: JaCoCo `.exec` binary format**. Supporting JaCoCo's native binary format directly would eliminate the XML intermediate. This requires either shelling out to `jacoco-cli.jar` (Java dependency) or implementing the `.exec` format parser in TypeScript. Is the value proposition sufficient given that most CI pipelines already generate XML reports?

### 6.2 Token Efficiency Questions

**Q5: LLM comprehension A/B testing**. The benchmark data establishes token costs but not comprehension quality. Does Format B actually produce better test generation than Format G? CoverUp's ablation study suggests inline annotation is critical, but the specific format (B vs. G) has not been tested. A controlled experiment measuring tests-generated and coverage-improvement-per-token-spent would establish the empirical optimum.

**Q6: Branch annotation text optimization**. `[branch: false never taken]` costs 7-8 tokens. `[B:F-miss]` costs 4-5 tokens. `(F?)` costs 2 tokens. At what abbreviation threshold does LLM reasoning degrade? A controlled experiment on branch annotation verbosity vs. test quality would establish the minimum viable annotation text.

**Q7: Token budget auto-calibration**. The current system requires manual configuration of `maxAnnotationTokensBudget`. An auto-calibration approach would use `js-tiktoken` to measure actual token count after rendering and retry with a cheaper format if the budget is exceeded. This adds rendering latency (two passes in the worst case) but simplifies configuration.

### 6.3 Multi-Language Questions

**Q8: Cross-language annotation consistency validation**. The five universal rules (Section 5.1) define consistency invariants. Are there edge cases where a tool's adapter produces data that violates these invariants? Systematic fuzz testing of each adapter against malformed/edge-case coverage files would surface violations.

**Q9: Coverage diff mode**. Showing coverage change relative to a baseline (main branch) is often more actionable than absolute coverage. This requires serializing a baseline `FileCoverage`, computing a diff, and annotating lines that changed coverage status. What serialization format should the baseline use? What diff algorithm is appropriate for `FileCoverage` objects?

**Q10: Region-based density with language awareness**. The region-based density strategy (Section 6.4 of the token efficiency doc) classifies functions by complexity and coverage. Should this classification be language-aware? Go functions with error-handling blocks might deserve different density treatment than Python functions with comprehensions.

---

## Appendix A: Configuration Reference

Complete `.coverage-config.yml` schema supporting the unified architecture:

```yaml
coverage:
  enabled: true
  defaultFormat: G                    # A|B|C|D|E|F|G (default for MVP)
  showCoveredLines: true
  showHitCounts: false
  showBranchDetails: true
  maxAnnotationTokensBudget: 0        # 0 = no limit; positive = token cap
  stalenessMode: warn-and-show        # warn-and-show|warn-and-hide|silent-hide|error
  stalenessCheckLevel: mtime          # mtime|linecount|hash
  resolveSourceMaps: true

  # Adaptive density (Phase 4)
  adaptiveDensity:
    enabled: false
    strategy: auto-density            # auto-density|threshold|region|budget-aware
    autoDensityBreakpoints:
      small: 150                      # lines <= 150: Format B
      medium: 400                     # lines <= 400: Format E
      large: 800                      # lines <= 800: Format A
      xlarge: 1200                    # lines <= 1200: Format G
                                      # lines > 1200: Format F

  # Explicit coverage file mappings
  files: []

  # Coverage file discovery
  discovery:
    maxWalkDepth: 10
    additionalCandidates: []
    disableAutoDetection: false

  # Multi-suite merge
  merge:
    strategy: union-max               # union-max|union-sum|first-wins
    additionalFiles: []

  # Cache
  cache:
    maxEntries: 500
    maxMemoryMB: 128
    ttlSeconds: 0
    watchFiles: true

  binaryFileMode: skip                # skip|warn|error
```

## Appendix B: Source Document Cross-Reference

| Topic | Integration Architecture Doc | Token Efficiency Doc | Multi-Language Doc |
|---|---|---|---|
| Pipeline stages | Section 1 (8 stages) | -- | -- |
| Data model | Section 2 (core interfaces) | -- | Section 3 (two-tier model) |
| Format adapters | Section 3 (8 adapters) | -- | Section 7 (priority tiers) |
| Auto-detection | Section 3.3 (detection rules) | -- | -- |
| Coverage discovery | Section 4 (walk-upward) | -- | -- |
| Source maps | Section 5 (SourceMapConsumer) | -- | -- |
| Caching | Section 6 (LRU, 128MB) | -- | Section 3.3 (CoverageStore) |
| Configuration | Section 7 (.coverage-config.yml) | -- | -- |
| Renderer | Section 8 (FormatStrategy) | Section 2 (format token costs) | Section 4 (per-language rules) |
| Read tool integration | Section 9 (augmented params) | -- | -- |
| Parse latency | Section 10 (benchmarks) | -- | -- |
| Format A-G definitions | -- | Section 2 (7 formats) | -- |
| Token overhead matrix | -- | Section 4 (full matrix) | -- |
| Context budget analysis | -- | Section 5 (breakpoints) | -- |
| Adaptive density | -- | Section 6 (4 strategies) | -- |
| Compression techniques | -- | Section 8 (RLE, delta, bitmap) | -- |
| Language-specific semantics | -- | -- | Section 1 (8 languages) |
| Universal vs. specific | -- | -- | Section 2 (dimension matrix) |
| Extension interfaces | -- | -- | Section 3.2 (7 extensions) |
| Annotation per language | -- | -- | Section 4 (8 subsections) |
| Cross-language consistency | -- | -- | Section 5 (5 rules) |
| Modern feature coverage | -- | -- | Section 6 (async, generators, etc.) |

---

*Synthesized from 3 depth-1 research documents. Total source material: ~4,200 lines / ~42,000 words. This cluster document: ~6,500 words.*
*Generated by Fanin Knowledge Synthesizer v2.0*
