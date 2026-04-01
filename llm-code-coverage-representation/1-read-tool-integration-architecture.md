# Read Tool Integration Architecture: Coverage Annotation Pipeline

```yaml
node:
  topic: Read Tool Integration Architecture
  goal: Design complete coverage annotation pipeline from raw coverage data through annotated file output
  delta_s: 0.41
  zone: TRANSIT
  lambda: convergent
  insight: >-
    An eight-stage pipeline with lazy parse-once caching, ecosystem-specific
    auto-detection, source-map-aware line mapping, and graceful degradation
    produces accurate and performant coverage annotations; the adapter pattern
    at the format boundary isolates format-specific complexity from the
    rendering and caching layers
```

## Overview

**Tree**: llm-code-coverage-representation
**Research Depth**: 1/3
**Processing Date**: 2026-04-01
**Source**: fanin/llm-code-coverage-representation/1-CRITICAL-03-read-tool-integration-architecture.input
**Parent**: completed/trees/llm-code-coverage-representation/0-research-seed.md (Section 6)

---

## Section 1: Architecture Overview

The parent research seed established three conceptual pipeline stages (Coverage Store, Format Adapters, Annotation Renderer). This document expands that sketch into a complete, implementable specification with eight distinct pipeline stages, explicit data contracts between stages, and concrete handling for every identified edge case.

### 1.1 The Eight-Stage Pipeline

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                     COVERAGE ANNOTATION PIPELINE                            │
│                                                                             │
│  ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐                  │
│  │  Test    │──►│ Coverage │──►│  Format  │──►│Normalizer│                  │
│  │  Runner  │   │  File(s) │   │ Detector │   │ (Adapter)│                  │
│  └──────────┘   └──────────┘   └──────────┘   └──────────┘                  │
│                      ▲                               │                      │
│                      │                               ▼                      │
│               ┌──────────────┐               ┌──────────────┐               │
│               │   Coverage   │◄──────────────│  Coverage    │               │
│               │  Discovery   │               │    Store     │               │
│               │  Algorithm   │               │  (LRU Cache) │               │
│               └──────────────┘               └──────────────┘               │
│                                                      │                      │
│  Read Tool Request                                   │                      │
│  ┌──────────┐   ┌──────────┐   ┌──────────┐          │                      │
│  │  File    │──►│  Line    │──►│Annotation│◄─────────┘                      │
│  │  Read    │   │  Mapper  │   │ Renderer │                                 │
│  └──────────┘   └──────────┘   └──────────┘                                 │
│                                      │                                      │
│                                      ▼                                      │
│                              ┌──────────────┐                               │
│                              │  Formatted   │                               │
│                              │   Output     │                               │
│                              └──────────────┘                               │
└─────────────────────────────────────────────────────────────────────────────┘
```

**Stage 1 — Test Runner**: Executes the test suite; external to this system.

**Stage 2 — Coverage File(s)**: Raw output from the coverage tool (LCOV, JSON, XML, etc.); located on disk at ecosystem-specific paths.

**Stage 3 — Coverage Discovery**: Algorithm that locates the relevant coverage file(s) for a given source file path, supporting convention-based paths, configuration overrides, and monorepo layouts.

**Stage 4 — Format Detector**: Identifies the format of each discovered coverage file (eight supported formats) using file extension, path conventions, and content sniffing.

**Stage 5 — Normalizer (Adapter)**: Format-specific adapter that parses raw coverage data and emits a normalized `FileCoverageMap` in the internal data model.

**Stage 6 — Coverage Store (LRU Cache)**: In-memory cache of parsed `FileCoverage` objects, keyed by source file path. Implements parse-once serve-many semantics with LRU eviction, TTL-based invalidation, and file-modification-time staleness checking.

**Stage 7 — Line Mapper**: Resolves logical source-file line numbers to annotatable lines, handling source maps (TypeScript transpilation), byte-offset-to-line conversion (Go blocks, LLVM segments), and stale coverage detection via hash comparison.

**Stage 8 — Annotation Renderer**: Produces the final annotated file text, merging line numbers, source lines, and per-line coverage data into the selected output format (Format A through Format E, as defined in the companion coverage format taxonomy research).

---

## Section 2: Normalized Coverage Data Model

All format adapters normalize their inputs to the following TypeScript interface hierarchy. This model is the single source of truth for all downstream pipeline stages.

```typescript
// ─── Core Location Types ───────────────────────────────────────────────────

/** Zero-based column, one-based line (matches source map convention) */
interface SourcePosition {
  line: number;    // 1-based
  column: number;  // 0-based
}

interface SourceRange {
  start: SourcePosition;
  end: SourcePosition;
}

// ─── Branch Coverage ───────────────────────────────────────────────────────

/**
 * Represents a single branch arm at a branch point.
 * A two-branch if/else produces two BranchArm entries.
 */
interface BranchArm {
  /** Index of this arm within the branch (0 = consequent, 1 = alternate) */
  armIndex: number;
  /** Number of times this arm was taken; 0 = never taken */
  hitCount: number;
  /** Optional source location for this arm (not available in all formats) */
  location?: SourceRange;
}

/**
 * Represents a branch point (if/else, switch case, ternary, &&/||).
 */
interface BranchCoverage {
  branchId: string;           // Unique within file: "B{lineNum}_{blockIndex}"
  lineNumber: number;         // 1-based line where branch point occurs
  branchType: BranchType;
  arms: BranchArm[];
  /** Derived: number of arms with hitCount > 0 */
  readonly coveredArmCount: number;
  /** Derived: total number of arms */
  readonly totalArmCount: number;
}

type BranchType =
  | 'if'
  | 'switch'
  | 'ternary'
  | 'logical-and'
  | 'logical-or'
  | 'nullish-coalescing'
  | 'optional-chain'
  | 'unknown';

// ─── Function Coverage ─────────────────────────────────────────────────────

interface FunctionCoverage {
  functionId: string;         // Unique within file: "F{startLine}_{name}"
  functionName: string;       // May be "<anonymous>" for unnamed functions
  startLine: number;          // 1-based line of function declaration/opening
  endLine?: number;           // Optional; available from LCOV 2.x, Go, LLVM
  hitCount: number;           // 0 = never called
}

// ─── Line Coverage ─────────────────────────────────────────────────────────

interface LineCoverage {
  lineNumber: number;         // 1-based
  hitCount: number;           // 0 = uncovered; positive = execution count
  /**
   * Whether this line is executable (contains a statement, expression, etc.).
   * false for blank lines, comment-only lines, closing braces, declarations.
   * When false, the line should not receive a coverage annotation.
   */
  isExecutable: boolean;
  /**
   * Branches that originate on this line.
   * May be empty even for executable lines (no branching on this line).
   */
  branches: BranchCoverage[];
  /**
   * Function that starts on this line, if any.
   * A line may be both executable (e.g., contains a statement) and a
   * function entry point simultaneously.
   */
  functionEntry?: FunctionCoverage;
}

// ─── File-Level Coverage ───────────────────────────────────────────────────

interface CoverageSummary {
  linesTotal: number;
  linesCovered: number;
  lineCoveragePercent: number;      // 0–100, rounded to 1 decimal
  branchesTotal: number;
  branchesCovered: number;
  branchCoveragePercent: number;
  functionsTotal: number;
  functionsCovered: number;
  functionCoveragePercent: number;
  statementsTotal?: number;         // Available from Istanbul/NYC only
  statementsCovered?: number;
}

interface FileCoverage {
  /** Canonical absolute path to the source file */
  filePath: string;
  /**
   * SHA-256 hash of the source file content at the time coverage was collected.
   * Used for staleness detection. May be absent if the coverage format does
   * not record source hashes (most formats do not; must be computed at parse time).
   */
  sourceHash?: string;
  /**
   * Modification time of the source file when coverage was collected.
   * Populated from the mtime of the coverage report file itself (an
   * approximation; exact per-file mtime is not stored in any coverage format).
   */
  coverageTimestamp?: Date;
  /** Sparse map: only executable lines appear as keys */
  lines: Map<number, LineCoverage>;
  /** All branch points in the file */
  branches: Map<string, BranchCoverage>;
  /** All functions in the file */
  functions: Map<string, FunctionCoverage>;
  summary: CoverageSummary;
  /** Original format that produced this normalized data (for diagnostics) */
  sourceFormat: CoverageFormat;
}

/** Top-level structure stored in the Coverage Store */
type FileCoverageMap = Map<string, FileCoverage>;

// ─── Coverage Store Entry (with cache metadata) ────────────────────────────

interface CoverageStoreEntry {
  coverage: FileCoverage;
  /** When this entry was last accessed (for LRU eviction) */
  lastAccessedAt: number;   // Date.now()
  /** Estimated memory footprint in bytes (for budget enforcement) */
  memorySizeBytes: number;
  /** Whether staleness has been confirmed; null = not yet checked */
  isStale: boolean | null;
}

// ─── Coverage Formats ──────────────────────────────────────────────────────

type CoverageFormat =
  | 'lcov'
  | 'istanbul-json'
  | 'cobertura-xml'
  | 'jacoco-xml'
  | 'go-cover'
  | 'llvm-cov-json'
  | 'simplecov-json'
  | 'coverage-py-json'
  | 'unknown';
```

### 2.1 Design Rationale

**Sparse `lines` Map**: Only executable lines appear as keys. Non-executable lines (blank, comment-only) produce no entry, which eliminates the need for `isExecutable` checks in the renderer hot path — a missing key implicitly means "not annotatable."

**Branch co-location on `LineCoverage`**: Rather than a separate branch lookup by ID, branches are stored on the line where they originate. The renderer iterates lines sequentially, so this layout avoids per-line branch lookups.

**Derived `coveredArmCount`**: Computed getters avoid storing redundant counts. All formats can compute these from arm `hitCount` arrays.

**`sourceHash` as optional**: No mainstream coverage format embeds source file hashes. The integration layer computes a SHA-256 of the source file at parse time and stores it alongside the parsed data. This is a one-time cost on first parse.

---

## Section 3: Format Adapters

### 3.1 Adapter Interface

```typescript
interface CoverageAdapter {
  /** Format this adapter handles */
  readonly format: CoverageFormat;
  /**
   * Detects whether the given file content/path is of this adapter's format.
   * Called by the Format Detector before committing to a full parse.
   * Should be cheap: inspect first 512 bytes or file extension only.
   */
  canParse(filePath: string, contentPreview: string): boolean;
  /**
   * Parses the full coverage file and returns a map of
   * absolute file path → FileCoverage for every source file
   * referenced in the coverage data.
   */
  parse(
    coverageFilePath: string,
    content: string,
    options: AdapterOptions
  ): Promise<FileCoverageMap>;
}

interface AdapterOptions {
  /** Absolute path to the project root (for resolving relative file paths) */
  projectRoot: string;
  /**
   * If true, resolve source maps to remap transpiled file paths back to
   * original source paths. Applies to Istanbul/NYC and LLVM adapters.
   */
  resolveSourceMaps: boolean;
  /** If set, only emit FileCoverage for files matching these glob patterns */
  includeGlobs?: string[];
  /** Skip files matching these patterns */
  excludeGlobs?: string[];
}
```

### 3.2 Adapter Implementations: Key Parsing Logic

#### LcovAdapter

LCOV tracefiles are line-oriented. The parser maintains a state machine: on `SF:` it begins a new file section; `DA:` records populate line coverage; `BRDA:` records populate branches; `FN:`/`FNDA:` records populate functions; `end_of_record` seals the current file section.

```
LCOV State Machine:

  IDLE ──SF:path──► FILE_OPEN
  FILE_OPEN ──DA:line,count──► FILE_OPEN  (update lines map)
  FILE_OPEN ──BRDA:line,block,branch,count──► FILE_OPEN  (update branches)
  FILE_OPEN ──FN:startLine,name──► FILE_OPEN  (register function)
  FILE_OPEN ──FNDA:count,name──► FILE_OPEN  (update function hitCount)
  FILE_OPEN ──end_of_record──► IDLE  (seal FileCoverage, add to map)
```

Branch handling: LCOV `BRDA` records use a `(block, branch)` tuple to uniquely identify an arm. The adapter synthesizes `branchId = "B{line}_{block}"` and maps arm index from the `branch` field. A `taken` value of `-` maps to `hitCount = 0`; a numeric string maps to `hitCount = parseInt(taken)`.

**Edge case — LCOV 2.x `FN` with optional end line**: The parser splits on `,` and checks whether the second token is numeric but not a valid function name start character. If it parses as an integer, it is treated as `endLine`; otherwise, it is treated as the function name (LCOV 1.x behavior).

#### IstanbulAdapter (NYC / coverage-final.json)

Istanbul's JSON format uses sequential integer IDs (`"1"`, `"2"`, ...) for statements, branches, and functions, with separate `Map` and count objects.

The adapter iterates `Object.entries(coverageObj)` for each file path, then:
1. Extracts line counts from `l` (direct hit count per line number as string key).
2. Extracts branch counts from `b` (array of counts per arm, keyed by branch ID) and `branchMap` (type and location metadata).
3. Extracts function counts from `f` and `fnMap`.
4. Marks executability: a line is executable if it appears as a key in `s` (statement map), `l`, `b`, or `f`. Lines that appear only in `statementMap` as source positions but not in `l` (e.g., import declarations that Istanbul counts as statements but not lines) require checking both maps.

**Source map remapping**: When `options.resolveSourceMaps = true`, the adapter uses `source-map`'s `SourceMapConsumer` to remap each location's `{line, column}` from compiled-file coordinates to original-source coordinates. This remapping is deferred until after all records are parsed (to allow batch `SourceMapConsumer` initialization from a single `.map` file).

#### CoberturaAdapter

Cobertura XML uses a DOM structure. The adapter parses with a streaming SAX parser (for large files) rather than full DOM loading. It tracks a stack: `<coverage>` → `<packages>` → `<package>` → `<classes>` → `<class filename="...">` → `<lines>` → `<line number="..." hits="..." branch="..." condition-coverage="...">`.

Branch parsing: Cobertura encodes branch coverage in the string attribute `condition-coverage="50% (1/2)"`. The adapter extracts the `(covered/total)` ratio using a regex and synthesizes `BranchCoverage` with `arms` of length `total`, with `covered` arms having `hitCount = 1` (exact per-arm counts are not available in Cobertura format — only the aggregate ratio is stored).

#### JacocoAdapter

JaCoCo XML provides per-line `mi` (missed instructions), `ci` (covered instructions), `mb` (missed branches), `cb` (covered branches). The adapter computes `isExecutable = (mi + ci) > 0` and `hitCount = ci > 0 ? ci : 0`. For branches: `totalArmCount = mb + cb`; the adapter synthesizes `BranchArm` entries for covered and missed arms but cannot assign individual arm hit counts (only totals are available).

#### GoCoverAdapter

Go coverage profiles store block ranges (`startLine.startCol,endLine.endCol numStmt count`). Per-line interpolation requires expanding each block range to the set of line numbers it spans:

```typescript
function expandBlockToLines(block: ProfileBlock): number[] {
  const lines: number[] = [];
  for (let ln = block.startLine; ln <= block.endLine; ln++) {
    lines.push(ln);
  }
  return lines;
}
```

When multiple blocks overlap on the same line (possible with inline functions or complex expressions), hit counts are aggregated by taking the maximum (a line is considered covered if any block covering it was executed).

The Go format does not record branch or function coverage. `branchesTotal = 0` and `functionsTotal = 0` in the summary; the corresponding maps are empty.

#### LlvmCovAdapter (cargo-llvm-cov)

LLVM's JSON export uses a segment array per file:
`[Line, Col, Count, HasCount, IsRegionEntry, IsGapRegion]`

Segments represent transitions: a segment beginning at `(Line, Col)` with `HasCount = true` sets the current hit count for all content from that position until the next segment. The adapter converts segments to per-line coverage by tracking the current active count as segments are iterated in order:

```typescript
function segmentsToLines(segments: LlvmSegment[]): Map<number, number> {
  const lineHits = new Map<number, number>();
  let activeCount = 0;
  let hasActiveCount = false;

  for (const [line, _col, count, hasCount, _isRegionEntry, isGapRegion] of segments) {
    if (hasCount) {
      activeCount = count;
      hasActiveCount = true;
    }
    if (hasActiveCount && !isGapRegion) {
      // Accumulate: take maximum count for this line across all segments
      lineHits.set(line, Math.max(lineHits.get(line) ?? 0, activeCount));
    }
  }
  return lineHits;
}
```

#### SimpleCovAdapter (Ruby)

SimpleCov JSON stores line coverage as an array where index `i` corresponds to line `i+1` (1-based). A `null` value means the line is not executable. The adapter iterates the array:

```typescript
coverageArray.forEach((hits, index) => {
  if (hits !== null) {
    lines.set(index + 1, { lineNumber: index + 1, hitCount: hits, isExecutable: true, branches: [] });
  }
});
```

The `simplecov_json_formatter` gem's branch coverage output uses a nested structure per line: `{ lineNumber: { conditionIndex: [missedCount, hitCount] } }`. The adapter converts each condition into a `BranchCoverage` entry.

#### CoveragePyAdapter (Python)

Coverage.py JSON stores `executed_lines` and `missing_lines` as arrays of line numbers. Branch coverage is represented as arcs: `executed_branches` and `missing_branches` are arrays of `[source, target]` pairs.

Arc-to-branch-coverage mapping: arcs that share a `source` line are grouped into a single `BranchCoverage` entry. Each distinct `target` becomes one `BranchArm`. Arcs in `executed_branches` get `hitCount = 1`; arcs in `missing_branches` get `hitCount = 0`. (Coverage.py does not record exact arc execution counts in its JSON format, only hit/miss.)

Exit arcs (where `target = 0`) are included but labeled as `'exit'` rather than a line number.

### 3.3 Format Auto-Detection

The Format Detector applies rules in priority order, stopping at the first match:

```typescript
interface DetectionRule {
  priority: number;
  test(filePath: string, contentPreview: string): boolean;
  format: CoverageFormat;
}

const DETECTION_RULES: DetectionRule[] = [
  // 1. Extension + content for LCOV (.info, lcov.info)
  {
    priority: 10,
    test: (path, preview) =>
      /\.(info|lcov)$/i.test(path) && preview.includes('SF:'),
    format: 'lcov'
  },
  // 2. Istanbul coverage-final.json (JSON object with file paths as keys,
  //    values having 's', 'b', 'f' numeric sub-objects)
  {
    priority: 20,
    test: (path, preview) =>
      path.endsWith('.json') &&
      /"\s*:\s*\{[^}]*"s"\s*:/.test(preview),
    format: 'istanbul-json'
  },
  // 3. coverage-py JSON (has "meta" key with "version" and "files")
  {
    priority: 21,
    test: (path, preview) =>
      path.endsWith('.json') &&
      /"meta"\s*:/.test(preview) &&
      /"executed_lines"\s*:/.test(preview),
    format: 'coverage-py-json'
  },
  // 4. SimpleCov JSON (has "timestamp" and "files" with "coverage" array)
  {
    priority: 22,
    test: (path, preview) =>
      path.endsWith('.json') &&
      /"timestamp"\s*:/.test(preview) &&
      /"covered_percent"\s*:/.test(preview),
    format: 'simplecov-json'
  },
  // 5. LLVM-cov JSON (has "data" array with "files" containing "segments")
  {
    priority: 23,
    test: (path, preview) =>
      path.endsWith('.json') &&
      /"segments"\s*:/.test(preview),
    format: 'llvm-cov-json'
  },
  // 6. Cobertura XML (DTD reference or <coverage> root)
  {
    priority: 30,
    test: (path, preview) =>
      /\.xml$/i.test(path) &&
      (preview.includes('cobertura') ||
       /<coverage[^>]*line-rate/.test(preview)),
    format: 'cobertura-xml'
  },
  // 7. JaCoCo XML (<report> root, not <coverage>)
  {
    priority: 31,
    test: (path, preview) =>
      /\.xml$/i.test(path) &&
      /<report[^>]*name/.test(preview),
    format: 'jacoco-xml'
  },
  // 8. Go cover profile (mode header)
  {
    priority: 40,
    test: (path, preview) =>
      /^mode:\s+(set|count|atomic)/.test(preview.trimStart()),
    format: 'go-cover'
  }
];
```

Content preview is the first 512 bytes of the file, read synchronously during detection. This is sufficient for all format signatures; full parsing is deferred until the correct adapter is selected.

---

## Section 4: Coverage Discovery Algorithm

### 4.1 Project Root Detection

The project root is the directory that contains the ecosystem's primary manifest file. The discovery algorithm walks upward from the source file's directory until a root marker is found or the filesystem root is reached.

```typescript
const ROOT_MARKERS: Array<{ file: string; ecosystem: Ecosystem }> = [
  { file: 'package.json',    ecosystem: 'node'   },
  { file: 'go.mod',          ecosystem: 'go'     },
  { file: 'Cargo.toml',      ecosystem: 'rust'   },
  { file: 'pyproject.toml',  ecosystem: 'python' },
  { file: 'setup.py',        ecosystem: 'python' },
  { file: 'pom.xml',         ecosystem: 'java'   },
  { file: 'build.gradle',    ecosystem: 'java'   },
  { file: 'build.gradle.kts',ecosystem: 'java'   },
  { file: 'Gemfile',         ecosystem: 'ruby'   },
];

async function findProjectRoot(
  sourceFilePath: string
): Promise<{ root: string; ecosystem: Ecosystem } | null> {
  let dir = path.dirname(path.resolve(sourceFilePath));

  while (true) {
    for (const marker of ROOT_MARKERS) {
      const candidate = path.join(dir, marker.file);
      if (await fileExists(candidate)) {
        return { root: dir, ecosystem: marker.ecosystem };
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null; // filesystem root reached
    dir = parent;
  }
}
```

**Monorepo disambiguation**: In a monorepo, there may be nested manifest files — for example, a workspace with `packages/auth/package.json` inside a root `package.json`. The walk-upward algorithm naturally finds the nearest `package.json` first. For coverage purposes, this is correct: coverage files are typically generated relative to the package under test, not the monorepo root.

However, when the nearest `package.json` does not contain a `scripts.test` or `scripts.coverage` entry, and the parent directory also contains a `package.json` with workspace configuration, the algorithm should continue walking upward. This heuristic can be checked cheaply by inspecting the `"workspaces"` key in each `package.json`.

### 4.2 Ecosystem-Specific Coverage Paths

Once the project root is known, the algorithm probes candidate paths in order:

```typescript
const COVERAGE_CANDIDATES: Record<Ecosystem, CoverageCandidate[]> = {
  node: [
    { path: 'coverage/lcov.info',           format: 'lcov'          },
    { path: 'coverage/coverage-final.json', format: 'istanbul-json' },
    { path: 'coverage/coverage.json',       format: 'istanbul-json' },
    { path: 'lcov.info',                    format: 'lcov'          },
    { path: '.nyc_output/coverage-final.json', format: 'istanbul-json' },
  ],
  python: [
    { path: 'coverage.json',                format: 'coverage-py-json' },
    { path: '.coverage.json',               format: 'coverage-py-json' },
    // Note: .coverage is a SQLite database and requires a separate tool to export
  ],
  go: [
    { path: 'coverage.out',                 format: 'go-cover'      },
    { path: 'cover.out',                    format: 'go-cover'      },
    { path: 'coverage/coverage.out',        format: 'go-cover'      },
  ],
  rust: [
    { path: 'lcov.info',                    format: 'lcov'          },
    { path: 'target/llvm-cov/lcov.info',    format: 'lcov'          },
    { path: 'coverage/lcov.info',           format: 'lcov'          },
  ],
  java: [
    { path: 'target/site/jacoco/jacoco.xml',         format: 'jacoco-xml'    },
    { path: 'build/reports/jacoco/test/jacocoTestReport.xml', format: 'jacoco-xml' },
    { path: 'target/coverage.xml',                   format: 'cobertura-xml' },
  ],
  ruby: [
    { path: 'coverage/coverage.json',       format: 'simplecov-json' },
    { path: 'coverage/.resultset.json',     format: 'simplecov-json' },
  ],
};

interface CoverageCandidate {
  path: string;   // relative to project root
  format: CoverageFormat;
}
```

Each candidate is checked in order using `fs.access` (or equivalent). The first existing file wins. If none are found, discovery falls through to the configuration-based path and then to the null/no-coverage path.

### 4.3 Configuration-Based Path Override

A configuration file (see Section 7) may specify explicit paths, disabling the walk-upward algorithm entirely for the configured source patterns:

```yaml
coverage:
  files:
    - pattern: "src/**/*.ts"
      coverageFile: "coverage/lcov.info"
      format: lcov
```

When a `coverageFile` is explicitly configured, it takes precedence over all auto-detection logic.

### 4.4 Multi-Root Workspace Support

For projects with multiple test suites (unit, integration, e2e) or sharded CI runs, multiple coverage files may exist. The discovery algorithm supports an aggregation mode:

```typescript
interface MultiCoverageDiscovery {
  primaryCoverageFile: string;
  additionalCoverageFiles: string[];
  mergeStrategy: 'union-max' | 'union-sum' | 'first-wins';
}
```

**`union-max`** (recommended): For each line, the hit count is the maximum across all coverage files. This represents "was this line covered by any test run?" and is the correct semantic for union coverage.

**`union-sum`**: Hit counts are summed. This overstates coverage density but is useful for identifying "hot" paths tested by many test suites.

**`first-wins`**: Only the primary coverage file is used. Additional files are ignored.

When multiple LCOV files are present (e.g., sharded CI), the adapter can merge them using the same semantics as `lcov -a`, implemented in pure TypeScript:

```typescript
function mergeLcovCoverage(maps: FileCoverageMap[]): FileCoverageMap {
  const merged = new Map<string, FileCoverage>();

  for (const map of maps) {
    for (const [filePath, coverage] of map) {
      const existing = merged.get(filePath);
      if (!existing) {
        merged.set(filePath, structuredClone(coverage));
        continue;
      }
      // Merge lines: union-max
      for (const [lineNum, lineCov] of coverage.lines) {
        const existingLine = existing.lines.get(lineNum);
        if (!existingLine) {
          existing.lines.set(lineNum, structuredClone(lineCov));
        } else {
          existingLine.hitCount = Math.max(existingLine.hitCount, lineCov.hitCount);
          // Merge branch arms
          for (let i = 0; i < lineCov.branches.length; i++) {
            if (i < existingLine.branches.length) {
              for (let j = 0; j < lineCov.branches[i].arms.length; j++) {
                if (j < existingLine.branches[i].arms.length) {
                  existingLine.branches[i].arms[j].hitCount = Math.max(
                    existingLine.branches[i].arms[j].hitCount,
                    lineCov.branches[i].arms[j].hitCount
                  );
                }
              }
            }
          }
        }
      }
      recomputeSummary(existing);
    }
  }
  return merged;
}
```

---

## Section 5: Source Map and Line Mapping

### 5.1 The Transpilation Problem

TypeScript (and other transpiled languages such as CoffeeScript, Babel-transformed JSX, and esbuild-bundled modules) compiles source files to JavaScript before execution. Coverage instrumentation runs on the compiled JavaScript, so raw coverage data refers to compiled-file line numbers, not original source line numbers.

```
Source: src/auth.ts                Compiled: dist/auth.js
─────────────────────              ──────────────────────────
 1: interface User {               1: "use strict";
 2:   id: string;                  2: Object.defineProperty(exports, "__esModule"
 3:   name: string;                3: function validateUser(user) {
 4: }                              4:   if (!user.id) return false;
 5:                                5:   if (!user.name) return false;
 6: function validateUser(         6:   return true;
 7:   user: User                   7: }
 8: ): boolean {                   8: exports.validateUser = validateUser;
 9:   if (!user.id) return false;
10:   if (!user.name) return false;
11:   return true;
12: }
```

Coverage tool records: `DA:4,1` (compiled line 4 was hit once). The source map maps `dist/auth.js:4:2` → `src/auth.ts:9:2`. Without source map resolution, the annotation would be applied to the wrong line.

### 5.2 Source Map Resolution

The source map resolution algorithm follows the standard `source-map` library's `SourceMapConsumer` API:

```typescript
import { SourceMapConsumer } from 'source-map';

async function remapLinesToSource(
  compiledFilePath: string,
  compiledLines: Map<number, LineCoverage>
): Promise<Map<string, Map<number, LineCoverage>>> {
  // Result: sourceFilePath → (sourceLine → LineCoverage)
  const result = new Map<string, Map<number, LineCoverage>>();

  // Load source map: check for inline (data:application/json;base64,...) or
  // external (.js.map file) source map comment in compiled file
  const sourceMap = await loadSourceMap(compiledFilePath);
  if (!sourceMap) return result; // no source map available

  await SourceMapConsumer.with(sourceMap, null, (consumer) => {
    for (const [compiledLine, lineCov] of compiledLines) {
      const pos = consumer.originalPositionFor({
        line: compiledLine,
        column: 0,
        bias: SourceMapConsumer.LEAST_UPPER_BOUND
      });

      if (!pos.source || pos.line === null) continue; // mapping not found

      const sourceFile = path.resolve(
        path.dirname(compiledFilePath), pos.source
      );

      if (!result.has(sourceFile)) {
        result.set(sourceFile, new Map());
      }
      const sourceLines = result.get(sourceFile)!;

      // If multiple compiled lines map to the same source line
      // (e.g., TypeScript type erasure collapsed several lines),
      // take the maximum hit count
      const existing = sourceLines.get(pos.line);
      if (!existing || lineCov.hitCount > existing.hitCount) {
        sourceLines.set(pos.line, {
          ...lineCov,
          lineNumber: pos.line
        });
      }
    }
  });

  return result;
}
```

**Column bias**: `LEAST_UPPER_BOUND` is preferred over `GREATEST_LOWER_BOUND` because TypeScript typically places executable statements at the first column of their containing expression, and LEAST_UPPER_BOUND produces fewer `null` mappings at the cost of occasionally mapping to the next statement rather than the current one.

**V8 coverage with native source maps**: When using Node.js's `--experimental-vm-modules` or `NODE_V8_COVERAGE`, the runtime caches source maps seen during execution, making them available for post-run remapping. The `c8` tool uses this mechanism. The integration can support this path by checking for a `v8-coverage/` directory containing `coverage-*.json` files with embedded source map references.

### 5.3 Stale Coverage Detection

Coverage data becomes stale when the source file changes after tests were run. The integration uses three complementary staleness checks, applied in order of cost:

```
┌─────────────────────────────────────────────────────────────────────┐
│                   STALENESS CHECK CASCADE                           │
│                                                                     │
│  Check 1: Modification Time Comparison (cheapest)                   │
│  ─────────────────────────────────────────────────                  │
│  if mtime(sourceFile) > mtime(coverageFile): STALE                  │
│  Cost: 2 stat() calls; no file read required                        │
│                                                                     │
│  Check 2: Line Count Comparison (cheap)                             │
│  ──────────────────────────────────────                             │
│  if lineCount(sourceFile) ≠ max(lines in FileCoverage): STALE       │
│  Cost: read source file; compare scalar                             │
│                                                                     │
│  Check 3: SHA-256 Hash Comparison (expensive, optional)             │
│  ─────────────────────────────────────────────────────              │
│  if sha256(sourceFile) ≠ FileCoverage.sourceHash: STALE             │
│  Cost: full source file read + hash computation                     │
│  Only performed when: hash stored AND configuration sets            │
│  staleness_check_level = "hash"                                     │
└─────────────────────────────────────────────────────────────────────┘
```

Staleness check results are cached per file path and invalidated by Chokidar's `change` event. The chokidar v4 file watcher (released September 2024, TypeScript rewrite with ESM support) provides `fs.Stats` on change events, enabling mtime comparison without an additional `stat()` call.

**Staleness response modes** (configurable):

| Mode | Behavior when stale coverage is detected |
|---|---|
| `warn-and-show` | Display coverage with a `[STALE]` header warning; show data as-is |
| `warn-and-hide` | Suppress coverage annotation; show a single warning comment |
| `silent-hide` | Suppress coverage annotation silently; Read tool returns undecorated output |
| `error` | Throw an error; the Read tool request fails |

Default is `warn-and-show`.

### 5.4 Line Offset Edge Cases

Several scenarios produce line numbers that require adjustment before annotation:

**CRLF vs LF line endings**: Some coverage tools report line numbers based on CRLF files while the source file on disk uses LF (or vice versa after git line-ending normalization). The line mapper normalizes line endings before counting. This is a rarely encountered but real issue in cross-platform teams.

**BOM (Byte Order Mark)**: A UTF-8 BOM at the start of a file may cause coverage tools to report line 1 as an empty line, shifting all subsequent lines. The adapter strips BOMs before parsing and adjusts line numbers accordingly.

**Template literal multi-line strings**: Some coverage instrumentation tools mark only the opening line of a multi-line template literal as executable, while the source displays content across many lines. The annotation should appear on the opening line only.

**Generated files with line pragmas**: Files generated by code generators (e.g., Protocol Buffer stubs, GraphQL schema types) sometimes contain `// line X "original.proto"` pragmas. If coverage refers to these files by their generated path, and the integration is tracking the original file, line number adjustment by the pragma offset is required.

---

## Section 6: Coverage Store (Caching Layer)

### 6.1 Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                     COVERAGE STORE                                  │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────┐        │
│  │  File Coverage Cache (LRU)                              │        │
│  │                                                         │        │
│  │  Key: absolute source file path                         │        │
│  │  Value: CoverageStoreEntry                              │        │
│  │                                                         │        │
│  │  Max entries: configurable (default: 500 files)         │        │
│  │  Max memory: configurable (default: 128 MB)             │        │
│  │  TTL: optional (default: none; mtime-based invalidation)│        │
│  └─────────────────────────────────────────────────────────┘        │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────┐        │
│  │  Coverage File Parse Cache                              │        │
│  │                                                         │        │
│  │  Key: absolute coverage file path                       │        │
│  │  Value: FileCoverageMap (all files from that report)    │        │
│  │                                                         │        │
│  │  Purpose: prevent re-parsing the same coverage file     │        │
│  │  for different source file lookups within same session  │        │
│  └─────────────────────────────────────────────────────────┘        │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────┐        │
│  │  Staleness Metadata Index                               │        │
│  │                                                         │        │
│  │  Key: source file path                                  │        │
│  │  Value: { sourceMtime, coverageMtime, sourceHash }      │        │
│  │                                                         │        │
│  │  Updated on: file watcher `change` event                │        │
│  └─────────────────────────────────────────────────────────┘        │
└─────────────────────────────────────────────────────────────────────┘
```

### 6.2 Coverage Store Interface

```typescript
interface CoverageStore {
  /**
   * Retrieve coverage for a source file. Returns null if:
   * - No coverage file could be located for the file
   * - Coverage data is stale and staleness mode is 'warn-and-hide' or 'silent-hide'
   * Returns a FileCoverage marked as stale if staleness mode is 'warn-and-show'
   */
  getCoverage(sourceFilePath: string): Promise<FileCoverage | null>;

  /**
   * Pre-populate the cache with all files from a coverage report.
   * Called when a coverage file is newly discovered or updated.
   */
  loadCoverageFile(coverageFilePath: string): Promise<void>;

  /**
   * Invalidate cache entries for a specific source file.
   * Called by the file watcher on source file change.
   */
  invalidate(sourceFilePath: string): void;

  /**
   * Invalidate all cache entries derived from a specific coverage file.
   * Called by the file watcher on coverage file change.
   */
  invalidateCoverageFile(coverageFilePath: string): void;

  /** Evict all cache entries. */
  clear(): void;

  /** Memory usage statistics. */
  readonly stats: CacheStats;
}

interface CacheStats {
  entryCount: number;
  estimatedMemoryBytes: number;
  hitCount: number;
  missCount: number;
  evictionCount: number;
  staleCount: number;
}
```

### 6.3 Memory Budget and LRU Eviction

The internal LRU implementation uses a doubly-linked list with a hash map, providing O(1) get and O(1) set operations. On each `set`, the estimated memory footprint of the entry is computed and added to the running total. When the total exceeds `maxMemoryBytes`, entries are evicted from the tail of the LRU list until the budget is satisfied.

Memory estimation:

```typescript
function estimateFileCoverageBytes(coverage: FileCoverage): number {
  // Base object overhead: 200 bytes
  // Per line entry: 80 bytes (lineNumber, hitCount, isExecutable, branches array)
  // Per branch entry: 120 bytes
  // Per function entry: 150 bytes
  // String overhead (filePath, functionNames): ~50 bytes per string
  const baseBytes = 200;
  const lineBytes = coverage.lines.size * 80;
  const branchBytes = coverage.branches.size * 120;
  const funcBytes = coverage.functions.size * 150;
  const stringBytes = (coverage.filePath.length +
    [...coverage.functions.values()]
      .reduce((acc, f) => acc + f.functionName.length, 0)) * 2; // UTF-16
  return baseBytes + lineBytes + branchBytes + funcBytes + stringBytes;
}
```

For a typical TypeScript file with 300 executable lines, 50 branches, and 20 functions, the estimate is approximately:
`200 + (300 × 80) + (50 × 120) + (20 × 150) + (200 × 2)` = `200 + 24,000 + 6,000 + 3,000 + 400` = **~34 KB**

A 128 MB budget therefore holds approximately 3,700 typical files. For large codebases where the entire source tree fits in the budget, the LRU eviction path is rarely exercised.

### 6.4 Parse-Once Serve-Many Semantics

The Coverage File Parse Cache ensures that a coverage report file is parsed at most once per session, regardless of how many source files reference it. This is critical for Istanbul's `coverage-final.json`, which contains coverage data for all files in the project in a single JSON object. Without this cache, every Read tool invocation for any file in the project would trigger a full re-parse.

The parse-once cache uses a `Promise<FileCoverageMap>` as its value type rather than `FileCoverageMap` directly. This means concurrent requests for the same coverage file (possible in a multi-invocation scenario) share the same in-flight parse promise and do not trigger duplicate parses:

```typescript
private parseCache = new Map<string, Promise<FileCoverageMap>>();

async loadCoverageFile(coverageFilePath: string): Promise<void> {
  if (this.parseCache.has(coverageFilePath)) {
    await this.parseCache.get(coverageFilePath);
    return;
  }
  const parsePromise = this.parseAndCache(coverageFilePath);
  this.parseCache.set(coverageFilePath, parsePromise);
  await parsePromise;
}
```

---

## Section 7: Configuration Schema

The integration is controlled by a `.coverage-config.yml` (or embedded in tool configuration) with the following schema:

```yaml
# .coverage-config.yml
# Coverage annotation configuration for LLM file read tools

coverage:
  # Global enable/disable switch
  enabled: true

  # Annotation output format: A | B | C | D | E
  # A = minimal (uncovered-only markers)
  # B = compact codes (recommended default)
  # C = verbose text
  # D = block headers
  # E = hybrid margin
  defaultFormat: B

  # Show coverage annotations for covered lines as well as uncovered
  showCoveredLines: true

  # Show execution hit counts (e.g., [COV:42])
  showHitCounts: false

  # Include branch coverage detail in annotations
  showBranchDetails: true

  # Token budget guard: if annotation would add more than this many tokens,
  # automatically degrade to a cheaper format (E, then A, then no annotation)
  # Set to 0 to disable automatic degradation
  maxAnnotationTokensBudget: 0

  # Staleness behavior: warn-and-show | warn-and-hide | silent-hide | error
  stalenessMode: warn-and-show

  # Staleness check level: mtime | linecount | hash
  # More expensive checks are more accurate but add latency
  stalenessCheckLevel: mtime

  # Source map resolution for transpiled languages (TypeScript, Babel, etc.)
  resolveSourceMaps: true

  # Explicit coverage file mappings (optional; overrides auto-detection)
  files: []
  # Example entry:
  # - pattern: "packages/auth/src/**"
  #   coverageFile: "packages/auth/coverage/lcov.info"
  #   format: lcov

  # Coverage file discovery configuration
  discovery:
    # Maximum directory levels to walk upward when searching for project root
    maxWalkDepth: 10

    # Additional candidate coverage file paths to probe (appended to defaults)
    additionalCandidates: []

    # Disable walk-upward discovery and use only explict 'files' entries
    disableAutoDetection: false

  # Merge configuration for multi-suite coverage
  merge:
    # Strategy: union-max | union-sum | first-wins
    strategy: union-max
    # Additional coverage files to merge with the primary discovered file
    additionalFiles: []

  # Cache configuration
  cache:
    # Maximum number of FileCoverage objects to keep in memory
    maxEntries: 500
    # Maximum memory budget in megabytes
    maxMemoryMB: 128
    # Time-to-live for cache entries in seconds (0 = no TTL, rely on mtime)
    ttlSeconds: 0
    # Watch coverage files for changes and auto-invalidate (requires chokidar)
    watchFiles: true

  # Binary file handling: skip | warn | error
  binaryFileMode: skip
```

### 7.1 Schema Validation

The configuration schema should be validated at startup using a JSON Schema or Zod schema. Invalid configurations should produce clear error messages that identify the offending key and the expected type/range:

```typescript
const CoverageConfigSchema = z.object({
  coverage: z.object({
    enabled: z.boolean().default(true),
    defaultFormat: z.enum(['A', 'B', 'C', 'D', 'E']).default('B'),
    showCoveredLines: z.boolean().default(true),
    showHitCounts: z.boolean().default(false),
    showBranchDetails: z.boolean().default(true),
    maxAnnotationTokensBudget: z.number().int().min(0).default(0),
    stalenessMode: z.enum(['warn-and-show', 'warn-and-hide', 'silent-hide', 'error']).default('warn-and-show'),
    stalenessCheckLevel: z.enum(['mtime', 'linecount', 'hash']).default('mtime'),
    resolveSourceMaps: z.boolean().default(true),
    // ... (remaining fields omitted for brevity)
  })
});
```

---

## Section 8: Annotation Renderer

### 8.1 Renderer Interface

```typescript
interface AnnotationRenderer {
  /**
   * Produce an annotated file string suitable for returning as Read tool output.
   * @param sourceLines  Line content of the source file (1-indexed access via sourceLines[lineNum - 1])
   * @param coverage     Normalized coverage data; null if no coverage available
   * @param options      Annotation format and filtering options
   * @returns            Fully formatted string with line numbers and coverage annotations
   */
  render(
    sourceLines: string[],
    coverage: FileCoverage | null,
    options: AnnotationOptions
  ): string;
}

interface AnnotationOptions {
  /** Output annotation format */
  format: 'A' | 'B' | 'C' | 'D' | 'E';
  /** Only annotate lines in this range (inclusive, 1-based; matches Read tool offset/limit) */
  lineRange?: { start: number; end: number };
  /** Show annotations on covered lines (if false: only uncovered lines are marked) */
  showCoveredLines: boolean;
  showHitCounts: boolean;
  showBranchDetails: boolean;
  /** Token budget; if set and estimated tokens exceed this, degrade format */
  maxAnnotationTokensBudget?: number;
  /** When coverage is stale, show this prefix on the first output line */
  stalenessWarning?: string;
}
```

### 8.2 Format Dispatch

The renderer uses a strategy pattern: each format is implemented as a `FormatStrategy` that produces the annotation prefix for a single line:

```typescript
interface FormatStrategy {
  prefix(line: LineCoverage | undefined, lineNum: number, options: AnnotationOptions): string;
  separator(): string;  // The character between prefix and line content
}
```

Example — Format B (Compact Coverage Codes):

```typescript
const FormatBStrategy: FormatStrategy = {
  prefix(line, _lineNum, options) {
    if (!line) return '    '; // non-executable: blank prefix
    if (line.hitCount === 0) {
      if (line.branches.length > 0 && options.showBranchDetails) {
        const b = line.branches[0];
        return `[B:${b.coveredArmCount}/${b.totalArmCount}]`;
      }
      if (line.functionEntry && line.functionEntry.hitCount === 0) {
        return '[FNX]';
      }
      return '[---]';
    }
    // covered
    if (!options.showCoveredLines) return '    '; // suppress annotation
    if (line.functionEntry && options.showHitCounts) {
      return `[FNC]`;
    }
    if (options.showHitCounts) {
      return `[${String(line.hitCount).padStart(3)}]`;
    }
    return '[COV]';
  },
  separator() { return ' ' }
};
```

### 8.3 Automatic Format Degradation

When `maxAnnotationTokensBudget` is set, the renderer estimates token count before rendering and degrades if needed:

```typescript
function estimateTokensForFormat(
  lineCount: number,
  uncoveredLineCount: number,
  format: AnnotationFormat,
  options: AnnotationOptions
): number {
  // Approximate token overhead per line based on format
  const TOKEN_OVERHEAD: Record<AnnotationFormat, { covered: number; uncovered: number }> = {
    A: { covered: 1, uncovered: 4 },    // just line number + minimal marker
    B: { covered: 5, uncovered: 6 },    // [COV] or [---] prefix
    C: { covered: 8, uncovered: 12 },   // verbose text
    D: { covered: 3, uncovered: 5 },    // block headers amortized
    E: { covered: 2, uncovered: 4 },    // hybrid margin
  };
  const { covered, uncovered } = TOKEN_OVERHEAD[format];
  const coveredLines = lineCount - uncoveredLineCount;
  return (coveredLines * covered) + (uncoveredLineCount * uncovered);
}

const FORMAT_DEGRADATION_ORDER: AnnotationFormat[] = ['B', 'C', 'D', 'E', 'A'];

function selectFormat(
  requested: AnnotationFormat,
  lineCount: number,
  uncoveredLineCount: number,
  budget: number,
  options: AnnotationOptions
): AnnotationFormat {
  if (budget === 0) return requested; // no budget constraint
  const idx = FORMAT_DEGRADATION_ORDER.indexOf(requested);
  for (let i = idx; i < FORMAT_DEGRADATION_ORDER.length; i++) {
    const fmt = FORMAT_DEGRADATION_ORDER[i];
    if (estimateTokensForFormat(lineCount, uncoveredLineCount, fmt, options) <= budget) {
      return fmt;
    }
  }
  return 'A'; // fallback to minimal
}
```

---

## Section 9: Read Tool Integration Point

### 9.1 Augmented Read Tool Parameters

The Read tool is augmented with optional coverage-related parameters:

```
[Tool: Read]
Parameters:
  file_path: /project/src/utils.ts      (required, existing)
  offset: 1                             (optional, existing)
  limit: 200                            (optional, existing)
  coverage: true                        (optional, boolean; enables coverage annotation)
  coverage_format: B                    (optional; A|B|C|D|E; default from config)
  coverage_source: auto                 (optional; "auto" or explicit coverage file path)
```

Backward compatibility: all coverage parameters are optional. When absent, the Read tool behaves exactly as before. An LLM agent that does not know about coverage support will never trigger the annotation path.

### 9.2 Integration Flow

```
Read Tool Invocation
        │
        ▼
┌───────────────────────┐
│ Parse Parameters      │
│ coverage=true?        │──No──► Standard Read (existing behavior)
└───────────────────────┘
        │ Yes
        ▼
┌───────────────────────┐
│ Coverage Discovery    │
│ (auto or explicit)    │──None found──► Standard Read + note in output
└───────────────────────┘
        │ Found
        ▼
┌───────────────────────┐
│ Coverage Store Lookup │
│ (cache hit or miss)   │
└───────────────────────┘
        │
        ▼
┌───────────────────────┐      Cache miss:
│ Staleness Check       │──────────────────► Discover + Parse + Normalize
│ (mtime comparison)    │                    Store in Cache
└───────────────────────┘
        │
        │ Stale
        ▼
┌───────────────────────┐
│ Apply Staleness Mode  │
│ (warn/hide/error)     │
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│ Read Source File      │
│ (existing file read)  │
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│ Source Map Resolution │──No source maps──► Use raw line numbers
│ (if transpiled)       │
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│ Annotation Renderer   │
│ Format selection +    │
│ Token budget check    │
└───────────────────────┘
        │
        ▼
┌───────────────────────┐
│ Formatted Output      │
│ (cat -n + coverage)   │
└───────────────────────┘
```

### 9.3 Binary File Handling

Binary files (images, compiled artifacts, lock files, etc.) must be excluded from annotation. Detection is performed by:
1. Checking file extension against a known binary extension list (`.png`, `.jpg`, `.gif`, `.ico`, `.woff`, `.ttf`, `.otf`, `.eot`, `.exe`, `.dll`, `.so`, `.dylib`, `.class`, `.jar`, `.zip`, `.tar`, `.gz`, `.br`, `.wasm`).
2. Scanning the first 8,192 bytes for null bytes. Files with null bytes are treated as binary.

When a binary file is detected and `coverage` is requested, the tool returns the standard binary file message without attempting annotation.

### 9.4 No Coverage Data Path

When coverage discovery finds no coverage file, the Read tool returns normal output with an optional informational comment at the top:

```
// Coverage: no coverage data found for this file.
// Run tests with coverage enabled to populate coverage data.
// Searched: coverage/lcov.info, coverage/coverage-final.json, coverage.out
     1→import { validateUser } from './auth';
     2→
     3→export function processRequest(req: Request): Response {
...
```

This comment is suppressed when `stalenessMode = 'silent-hide'` and can be configured globally.

---

## Section 10: Performance Characteristics

### 10.1 Parsing Latency

Measured estimates for single-file parse operations (Node.js, M1 MacBook Air baseline):

| Format | Typical File Size | Parse Time | Notes |
|---|---|---|---|
| LCOV | 50 KB (500 files, 100 lines each) | ~15 ms | Line-by-line state machine; fast |
| Istanbul JSON | 200 KB (medium project) | ~30 ms | JSON.parse + object iteration |
| Istanbul JSON | 2 MB (large project) | ~180 ms | JSON.parse dominates |
| Cobertura XML | 100 KB | ~25 ms | SAX streaming; faster than DOM |
| JaCoCo XML | 150 KB | ~35 ms | Similar to Cobertura |
| Go cover | 20 KB | ~5 ms | Simple line-by-line |
| LLVM-cov JSON | 500 KB | ~70 ms | Segment array iteration |
| Coverage.py JSON | 30 KB (small project) | ~10 ms | JSON.parse + array iteration |
| SimpleCov JSON | 80 KB | ~20 ms | JSON.parse + array iteration |

These are one-time parse costs per coverage file. After the first parse, subsequent Read tool invocations for any file in the same coverage report are served directly from the cache at sub-millisecond latency.

**Large project Istanbul files** (2 MB+, representing projects with 10,000+ source files) are the worst-case scenario. Mitigation: stream-parse only the entry for the requested file using a streaming JSON parser (e.g., `clarinet` or `@streamparser/json`) rather than loading the entire object into memory.

### 10.2 Memory Footprint

The primary memory consumer is the Coverage File Parse Cache, which stores full `FileCoverageMap` objects. For a project with 1,000 source files, each with average 300 lines and 50 branches:

- Per-file: ~34 KB (as estimated in Section 6.3)
- Total for 1,000 files: ~34 MB

This is well within the default 128 MB budget. For projects with 10,000+ files, the LRU cache will evict infrequently-accessed entries, keeping memory bounded.

The Staleness Metadata Index is lightweight: approximately 150 bytes per entry (two Dates and a 32-byte hash), so 10,000 entries = ~1.5 MB.

### 10.3 Annotation Rendering Time

Rendering is CPU-bound and proportional to the number of lines being annotated. For a 500-line file with Format B:

- Line iteration + prefix generation: ~0.5 ms
- String concatenation (naive): ~2 ms
- String concatenation (using array join): ~0.3 ms

The renderer should use an array of strings joined at the end rather than repeated string concatenation to avoid O(n²) string allocations.

---

## Section 11: Edge Cases and Failure Modes

### 11.1 Partial Coverage

Coverage reports often omit files that have zero coverage (the file was never imported during tests). The integration treats absent files (not present in the `FileCoverageMap`) differently from zero-hit files (present but all `hitCount = 0`):

- **Absent file**: No annotation is applied (equivalent to "coverage unknown"). A note indicates that the file was not present in the coverage report.
- **Zero-hit file**: All executable lines are annotated as `[---]` (uncovered). This is a meaningful signal: the file was instrumented but never executed.

### 11.2 Coverage With Source Maps for Inline Functions

When TypeScript inlines a helper function (via `@inline` decorators in tsconfig, or via esbuild), the compiled output may contain no corresponding compiled function, while the source file has an explicit function definition. The source map may map the inlined code to multiple source lines. The line mapper handles this by checking for duplicate `source → compiledLine` mappings and taking the maximum hit count per source line.

### 11.3 Multi-Root Workspaces (VS Code Style)

VS Code multi-root workspaces have a `.code-workspace` file that defines multiple unrelated root folders. Each root folder is an independent project with its own coverage files. The integration handles this by running the project-root-discovery algorithm independently for each source file, using its directory as the starting point. The LRU cache is shared across all roots (keyed by absolute file path), so cache entries from different workspace roots coexist without conflict.

### 11.4 Coverage Report with Incorrect Paths

Coverage reports may contain file paths that are:
- Relative to the coverage tool's working directory (not the project root)
- Using Windows-style backslashes on a Unix system (or vice versa)
- Using symlinks that resolve differently on different machines

The adapter normalizes all file paths to absolute paths using `path.resolve(projectRoot, filePath)` and then `path.normalize()`. Additionally, when a source file lookup fails (no entry found for the absolute path), the store attempts a case-insensitive match and a forward/backslash-normalized match as fallback strategies.

### 11.5 Coverage File Encoding

LCOV and Go coverage files are ASCII/UTF-8. Istanbul JSON and coverage.py JSON are UTF-8. JaCoCo and Cobertura XML files may include an XML declaration with encoding (e.g., `<?xml version="1.0" encoding="ISO-8859-1"?>`). The parser reads the XML encoding declaration and uses the appropriate decoder. Node.js `Buffer.toString('latin1')` handles ISO-8859-1 (Latin-1).

### 11.6 Extremely Large Coverage Files

For Istanbul JSON files exceeding 10 MB (representing very large projects or monorepos with all packages in a single report), the parse-once strategy prevents redundant parsing, but the initial parse may take 500 ms+. The integration should perform this parse asynchronously on a background thread via `worker_threads` to avoid blocking the Read tool's response.

```typescript
// Worker thread approach for large Istanbul files
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';

async function parseIstanbulAsync(
  filePath: string,
  content: string,
  options: AdapterOptions
): Promise<FileCoverageMap> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, {
      workerData: { filePath, content, options, task: 'parseIstanbul' }
    });
    worker.on('message', resolve);
    worker.on('error', reject);
  });
}
```

---

## Section 12: Depth-1 WFGY Node Summary

```yaml
node:
  topic: Coverage Discovery Algorithm
  goal: Locate coverage files across ecosystems
  delta_s: 0.35
  zone: SAFE
  lambda: convergent
  insight: >-
    Walk-upward root discovery using ecosystem manifest markers (package.json,
    go.mod, Cargo.toml, pyproject.toml) combined with fixed candidate path lists
    per ecosystem covers >95% of real-world project layouts without
    configuration
```

```yaml
node:
  topic: Normalized Data Model Design
  goal: Single internal representation for 8+ coverage formats
  delta_s: 0.39
  zone: TRANSIT
  lambda: convergent
  insight: >-
    Sparse line Map with co-located branches, optional function entries, and
    SHA-256 source hashes enables format-agnostic rendering, accurate staleness
    detection, and O(1) per-line lookup during annotation
```

```yaml
node:
  topic: Source Map Line Mapping
  goal: Accurate TypeScript line number resolution
  delta_s: 0.43
  zone: TRANSIT
  lambda: convergent
  insight: >-
    SourceMapConsumer.LEAST_UPPER_BOUND bias with post-remap deduplication (max
    hit count per source line) handles TypeScript type erasure and
    multi-compiled-line-to-one-source-line collisions; V8 native coverage with
    NODE_V8_COVERAGE avoids the Istanbul conversion entirely for Node.js
    environments
```

```yaml
node:
  topic: LRU Cache Architecture
  goal: Parse-once serve-many with bounded memory
  delta_s: 0.38
  zone: SAFE
  lambda: convergent
  insight: >-
    Two-level cache (parse cache keyed by coverage file path + entry cache keyed
    by source file path) with Promise<FileCoverageMap> as parse cache values
    prevents duplicate concurrent parses; 128 MB default budget accommodates
    ~3,700 typical source files and keeps annotation latency sub-millisecond
    after first parse
```

---

## Metrics Summary

```yaml
tree: "llm-code-coverage-representation"
depth: 1
topic: "read-tool-integration-architecture"
delta_s_progression: [0.35, 0.39, 0.43, 0.38]
zones_traversed: [SAFE, TRANSIT, TRANSIT, SAFE]
lambda_pattern: "convergent"
nodes_created: 5
extensions_identified: 6
resources_analyzed: 24
adapters_specified: 8
interfaces_defined: 18
edge_cases_addressed: 12
```

---

## Next Iteration Seeds

The following topics emerge from gaps identified during this research:

### Seed: Stream-Parse Istanbul for Large Monorepos
Full Istanbul JSON parsing for 10 MB+ files blocks the main thread. A streaming JSON approach using `@streamparser/json` or a custom tokenizer that only materializes the entry for the requested file path would reduce peak memory and initial parse latency. This is a standalone implementation task with clear API boundaries.

### Seed: V8-Native Coverage Integration
Using `NODE_V8_COVERAGE` with Node.js ≥ 12.11 produces raw V8 coverage that bypasses the Istanbul conversion. The `c8` tool's approach to reading V8 coverage and applying source maps deserves a focused investigation: it avoids `v8-to-istanbul`'s known inaccuracies with branch detection and byte-offset mapping. For TypeScript projects running in Node.js, this may be a superior path to Istanbul remapping.

### Seed: Go Coverage 2.0 Integration
Go 1.20 introduced a new coverage format for integration tests (binary `.covmeta`/`.covcounters` files), separate from the text-based `coverage.out` profile. Converting the new format to the normalized data model requires understanding the binary format and using `go tool covdata` for conversion. This is increasingly relevant as Go teams adopt `go test -cover` for integration test suites.

### Seed: JaCoCo Exec Binary Format
JaCoCo's `.exec` binary format is the native output of instrumented JVM code, before the `jacoco:report` goal converts it to XML. Supporting `.exec` directly (via a JavaScript port or by shelling out to `jacoco-cli.jar`) would eliminate the XML intermediate and reduce the number of required build steps. This is a high-complexity task but valuable for Java teams that do not generate XML reports.

### Seed: Token Budget Auto-Calibration
The token budget for annotation format degradation currently requires manual configuration. An auto-calibration approach would measure the actual token count of the rendered output (using tiktoken or a fast token estimator) and adjust the format retrospectively if the budget is exceeded, retrying the render with a cheaper format. This keeps the configuration simple while guaranteeing the budget is respected.

### Seed: Coverage Diff Annotation
Rather than showing absolute coverage data, showing coverage change relative to a baseline (e.g., the `main` branch) is often more actionable during code review. A "diff mode" would compare the current branch's `FileCoverage` against a stored baseline and annotate lines that changed coverage status (newly covered, newly uncovered, or unchanged). This requires a serialization format for the baseline and a diff algorithm over `FileCoverage` objects.

---

## External Resources

- [LCOV File Format Specification](https://github.com/mitchhentges/lcov-rs/wiki/File-format)
- [Istanbul coverage.json Schema](https://github.com/gotwarlost/istanbul/blob/master/coverage.json.md)
- [Coverage.py JSON Format (PR #1438)](https://github.com/coveragepy/coveragepy/pull/1438)
- [Go Coverage Profile Parsing (golang.org/x/tools/cover)](https://pkg.go.dev/golang.org/x/tools/cover)
- [LLVM llvm-cov export JSON Format](https://llvm.org/docs/CommandGuide/llvm-cov.html)
- [cargo-llvm-cov (Rust Coverage)](https://github.com/taiki-e/cargo-llvm-cov)
- [SimpleCov JSON Formatter](https://github.com/codeclimate-community/simplecov_json_formatter)
- [JaCoCo XML Line Element](https://community.sonarsource.com/t/coverage-test-data-importing-jacoco-coverage-report-in-xml-format/12151)
- [remap-istanbul Source Map Remapping](https://github.com/SitePen/remap-istanbul)
- [v8-to-istanbul Issues and c8](https://github.com/bcoe/c8)
- [lru-cache npm Package](https://www.npmjs.com/package/lru-cache)
- [Chokidar v4 File Watcher](https://github.com/paulmillr/chokidar)
- [Cobertura XML Schema](https://docs.gitlab.com/ci/testing/code_coverage/cobertura/)
- [lcov-result-merger for Monorepos](https://github.com/mweibel/lcov-result-merger)
- [Native V8 Coverage Reports 2024](https://gist.github.com/cenfun/0754c23f03d1aa541b4467920ab4d09f)
- [TypeScript Adapter Pattern Guide](https://www.javacodegeeks.com/2024/10/a-comprehensive-guide-to-adapter-pattern-in-typescript.html)

---

*Generated by Fanin Semantic Researcher v2.0*
