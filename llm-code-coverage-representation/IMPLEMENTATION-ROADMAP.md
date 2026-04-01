# LNCAF Implementation Roadmap

```yaml
node:
  topic: Implementation Roadmap
  goal: Actionable 18-week checklist for LNCAF coverage annotation system
  delta_s: 0.35
  zone: SAFE
  lambda: convergent
  insight: >-
    Four phases progressively unlock value: MVP (Istanbul + Format G) delivers
    immediate coverage visibility for the JS/TS ecosystem; each subsequent phase
    expands format, language, and density support without architectural redesign
```

---

## Prerequisites

Before starting Phase 1, ensure the following are in place:

- [ ] **Node.js 18+** runtime environment (for TypeScript interfaces and async pipeline)
- [ ] **TypeScript 5.0+** project scaffolding with strict mode enabled
- [ ] **Test infrastructure**: Vitest configured with Istanbul JSON output (`coverage-final.json`)
- [ ] **Read tool access**: Ability to augment the Read tool's output pipeline (hook point identified)
- [ ] **Sample coverage data**: At least 3 real-world TypeScript projects with existing Vitest coverage output for integration testing
- [ ] **Type definitions committed**: The 32-interface type hierarchy from the research (see `CLUSTER-2-integration-efficiency.md` Section 2.2) transcribed into a `src/types.ts` file
- [ ] **Architecture decision**: Confirm the Read tool hook mechanism -- parameter-based (`coverage=true`) vs. configuration-based (`.coverage-config.yml`)

---

## Phase 1: MVP (Weeks 1-4, ~1,200 LOC)

**Goal**: A developer runs `Read file_path=src/service.ts coverage=true` and receives annotated output with `.` markers on uncovered lines, `?` on partial branches, and `|` on covered lines. Istanbul JSON is the only supported input format. Format G (uncovered-only single-character gutter) is the only output format.

### Tasks

- [ ] **1.1 Istanbul JSON Parser Adapter** (~350 LOC)
  - Parse `coverage-final.json` file structure
  - Extract `l` (line hash) field for per-line hit counts
  - Extract `b` (branch counts) and `branchMap` for branch data with type labels ("if", "switch", "cond-expr")
  - Extract `fnMap` and `f` for function entry/call counts
  - Populate `FileCoverage` universal core fields: `hitCount`, `isExecutable`, `branchData`, `functionEntry`
  - Populate `IstanbulExtension` discriminated union variant
  - Handle edge cases: empty coverage files, missing files in coverage map, files with zero executable lines
  - Output: `FileCoverageMap` (Map of source file path to `FileCoverage`)

- [ ] **1.2 FileCoverage Normalized Data Model** (~200 LOC, may overlap with types prerequisite)
  - Implement core interfaces: `LineCoverage`, `BranchData`, `FunctionEntry`, `FileSummary`, `FileCoverage`
  - Implement `CoverageSource` with `language`, `tool`, `sourceFormat` fields
  - Implement `FileCoverageMap` as `Map<string, FileCoverage>`
  - Implement `FileSummary` calculation from line-level data (coverage percentages, totals)
  - Unit tests: round-trip from Istanbul JSON to `FileCoverage` and verify all fields

- [ ] **1.3 Format G (Uncovered-Only) Annotator** (~100 LOC)
  - Implement `FormatStrategy` interface with `prefix(line, lineNum, options): string` method
  - Format G strategy: `.` prefix on uncovered executable lines, space on all other lines
  - Prepend compact legend: `// cov: | covered  . uncovered  ? partial branch`
  - Preserve the Read tool's existing `cat -n` output structure (line numbers, arrow separator)
  - Gutter marker is the first character, before line number padding
  - Unit tests: given source lines + `FileCoverage`, verify annotated output matches expected format

- [ ] **1.4 Read Tool Integration Hook** (~150 LOC)
  - Add `coverage` parameter to Read tool invocation (boolean or path)
  - When `coverage=true`: trigger coverage discovery, parse, annotate pipeline before returning output
  - When `coverage=/path/to/coverage.json`: use explicit coverage file path
  - When `coverage` is absent or false: return standard unannotated output (no behavior change)
  - Error handling: coverage file not found (warn, return unannotated), parse failure (warn, return unannotated)

- [ ] **1.5 Basic Coverage Discovery** (~150 LOC)
  - Walk upward from the source file's directory to find project root via `package.json`
  - Probe candidate coverage file paths in priority order:
    1. `coverage/coverage-final.json` (Jest default)
    2. `coverage/coverage-summary.json` (NYC default)
    3. `.nyc_output/coverage-final.json`
    4. `coverage/lcov.info` (placeholder for Phase 2)
  - Return first match or null
  - Configuration override: explicit path in `.coverage-config.yml` takes precedence

- [ ] **1.6 Basic LRU Coverage Store** (~200 LOC)
  - Single-level cache keyed by coverage file path, storing `Promise<FileCoverageMap>`
  - Prevent duplicate concurrent parses (return existing Promise for in-flight parse)
  - `getCoverage(sourceFilePath)` returns `FileCoverage | null` from cached map
  - Mtime-based staleness: compare coverage file mtime vs. cached timestamp
  - Default: 500 entries, 128MB memory budget estimation (200 + lines*80 + branches*120 bytes per entry)
  - `invalidate(path)` and `clear()` methods

- [ ] **1.7 Smoke Tests with Real Coverage Output** (~200 LOC fixtures + tests)
  - Fixture: 3 real TypeScript files (50, 200, 500 lines) with known coverage from Jest/Vitest
  - Fixture: corresponding `coverage-final.json` files
  - Integration test: Read tool call with `coverage=true` produces correctly annotated output
  - Verify: uncovered lines have `.` gutter, covered lines have `|`, partial branches have `?`
  - Verify: legend is prepended
  - Verify: line numbers and content are unchanged from baseline Read output
  - Performance: parse latency < 30ms for 200KB Istanbul JSON fixture

### Phase 1 Acceptance Criteria

- [ ] `Read file_path=src/service.ts coverage=true` returns annotated output with correct gutter markers
- [ ] Parse latency under 30ms for a 200KB Istanbul JSON file
- [ ] Cache hit returns coverage in under 1ms
- [ ] Stale coverage detected when source file mtime > coverage file mtime
- [ ] Missing coverage file produces a warning, not an error, and returns unannotated output
- [ ] All unit and integration tests pass

---

## Phase 2: Multi-Format (Weeks 5-8, ~1,440 LOC)

**Goal**: Support LCOV, Cobertura XML, Go cover profile, and JaCoCo XML input formats. Add Format B (Standard) output. Auto-detect coverage format. Resolve TypeScript source maps.

### Tasks

- [ ] **2.1 LCOV Parser Adapter** (~250 LOC)
  - State machine parser for LCOV tracefiles (`SF:`, `DA:`, `BRDA:`, `FN:`, `FNDA:`, `end_of_record`)
  - Map `DA:line,count` to `LineCoverage.hitCount`
  - Map `BRDA:line,block,branch,taken` to `BranchData` (ratio-only; directional data unavailable from LCOV)
  - Map `FN:line,name` + `FNDA:count,name` to `FunctionEntry`
  - Handle multi-file tracefiles (multiple `SF:` records)
  - Edge cases: `-` taken value (never-reached branch), missing `BRF`/`BRH` records

- [ ] **2.2 Cobertura XML Parser Adapter** (~200 LOC)
  - SAX streaming parser for `<coverage>` -> `<packages>` -> `<package>` -> `<classes>` -> `<class>` -> `<lines>` -> `<line>`
  - Extract `hits` attribute for line coverage
  - Extract `condition-coverage` string (e.g., "50% (1/2)") for branch data
  - Map to universal core `LineCoverage` and `BranchData`
  - Edge cases: missing `condition-coverage`, `branch="false"` lines

- [ ] **2.3 Go Cover Profile Parser Adapter** (~200 LOC)
  - Parse `mode: set|count|atomic` header
  - Parse `file:startLine.startCol,endLine.endCol numStatements hitCount` entries
  - Interpolate block ranges to per-line hit counts (a block covering lines 5-10 with count 3 means all 6 lines have hitCount 3)
  - Populate `GoCoverExtension` with mode and block data
  - No branch data: set `hasBranches = false` on all lines
  - Edge cases: overlapping blocks, files not found in coverage

- [ ] **2.4 JaCoCo XML Parser Adapter** (~250 LOC)
  - SAX streaming parser for `<report>` -> `<package>` -> `<class>` -> `<method>` -> `<counter>` and `<sourcefile>` -> `<line>`
  - Extract `mi` (missed instructions), `ci` (covered instructions) for line coverage
  - Extract `mb` (missed branches), `cb` (covered branches) for branch data
  - Populate `JaCoCoExtension` with instruction counts and synthetic flag
  - Handle synthetic methods via class-level metadata
  - Edge cases: inner classes, lambda methods, enum constructors

- [ ] **2.5 Format Auto-Detection** (~120 LOC)
  - 8-rule priority-ordered detection reading file extension + first 512 bytes of content
  - Priority 10: LCOV (`SF:` in first 512 bytes)
  - Priority 15: Istanbul JSON (`"s":` or `"statementMap":` key pattern)
  - Priority 20: coverage.py JSON (`"meta":` + `"executed_lines":`)
  - Priority 25: SimpleCov JSON (`"timestamp":` + `"covered_percent":`)
  - Priority 30: LLVM-cov JSON (`"segments":`)
  - Priority 35: Cobertura XML (`<coverage` with `line-rate`)
  - Priority 36: JaCoCo XML (`<report` with `name`)
  - Priority 40: Go cover profile (`mode:` header)
  - First match wins. Return `CoverageFormat` enum value.

- [ ] **2.6 Format B (Standard) Annotator** (~80 LOC)
  - Implement Standard tier `FormatStrategy`:
    - `|` gutter for covered lines
    - `.` gutter for uncovered lines
    - `?` gutter for partial branches with `[branch: description]` suffix
    - `[FN+]`/`[FN-]` bracket prefix on function entry lines
  - Prepend Standard header block with filename, collection date, line/branch coverage ratios
  - Generate directional branch descriptions from `branchData.uncoveredBranchDescriptions` when available
  - Fall back to ratio-only `[branch: x/y taken]` when directional data is null

- [ ] **2.7 Stale Coverage Detection** (~100 LOC)
  - Implement three-tier staleness cascade:
    1. Mtime comparison: 2 `stat()` calls, compare source mtime vs. coverage collection time
    2. Line count comparison: read source, compare line count vs. coverage data line count
    3. SHA-256 hash comparison: full read + hash vs. stored `sourceHash`
  - Configurable response modes: `warn-and-show` (default), `warn-and-hide`, `silent-hide`, `error`
  - Prepend warning to annotated output when stale: `// WARNING: Coverage data may be stale (source modified after coverage collection)`

- [ ] **2.8 Source Map Resolution** (~200 LOC)
  - Integrate `SourceMapConsumer` (from `source-map` npm package)
  - For `.js` files with `//# sourceMappingURL=` reference, load and apply source map
  - Remap compiled-file line numbers to original TypeScript source coordinates using `LEAST_UPPER_BOUND` bias
  - Handle inline source maps (`data:application/json;base64,...`)
  - Edge cases: missing source maps (fall through to compiled-file coverage), multi-file source maps

### Phase 2 Acceptance Criteria

- [ ] Auto-detection correctly identifies format for all 5 supported types (Istanbul, LCOV, Cobertura, JaCoCo, Go)
- [ ] LCOV tracefile with 500 files parsed in under 20ms
- [ ] Go coverage profiles correctly interpolated to per-line data
- [ ] JaCoCo synthetic methods suppressed from annotation output
- [ ] Source map resolution correctly remaps compiled JS line numbers to TS source lines
- [ ] Stale coverage warning appears when source file is newer than coverage data
- [ ] Format B output includes directional branch descriptions from Istanbul branchMap types

---

## Phase 3: Multi-Language (Weeks 9-14, ~1,900 LOC)

**Goal**: Full cross-language support. Remaining adapters (coverage.py, llvm-cov, SimpleCov). Language-specific annotation rules for 8 languages. Synthetic line suppression. Coverage merge for sharded CI.

### Tasks

- [ ] **3.1 coverage.py JSON Adapter** (~250 LOC)
  - Parse `coverage.json` format (`meta`, `files`, `executed_lines`, `missing_lines`, `excluded_lines`)
  - Map `missing_lines` directly to `.` gutter markers
  - Map `missing_branches` arc pairs `[[from, to]]` to directional branch descriptions
  - Populate `CoveragePyExtension` with arc data and pragma flags
  - Handle `pragma: no cover` (suppress entire line/block) and `pragma: no branch` (suppress branch annotation only)
  - Negative `toLine` values: -1 = return, -2 = exception exit

- [ ] **3.2 llvm-cov JSON Adapter** (~400 LOC)
  - Parse LLVM-cov export JSON: `data[].files[].segments[]` array
  - Implement segment state machine: each segment `[line, col, count, hasCount, isRegionEntry, isGapRegion]` tracks coverage state changes
  - Convert segment model to per-line `LineCoverage` (take maximum count for any segment covering a line)
  - Extract branch data from `branches` array when present
  - Populate `LlvmCovExtension` with regions and generic instantiation data
  - Handle `isGapRegion` (suppress from annotation), `isRegionEntry` (boundary markers)
  - Handle Rust and Swift differences: Rust has branch data, Swift does not

- [ ] **3.3 SimpleCov JSON Adapter** (~150 LOC)
  - Parse SimpleCov JSON result format: `coverage` -> `{filename}` -> `lines` array (count per line, null for non-executable)
  - Map null entries to `isExecutable: false`
  - For SimpleCov 0.18+: extract `branches` hash with type/branchId/startPos/endPos/paths structure
  - Populate `SimpleCovExtension` with branch data and oneshot flag
  - Handle oneshot mode: hitCount is boolean (0 or 1 only)

- [ ] **3.4 Coverlet JSON Adapter** (~250 LOC)
  - Parse Coverlet JSON format for C# coverage data
  - Extract sequence points and branch points
  - Map to universal core with `CoverletExtension`
  - Handle `CompilerGenerated` attribute for synthetic line suppression

- [ ] **3.5 Language Extension Mechanism** (~150 LOC)
  - Registry pattern: `registerLanguageRules(language: Language, rules: LanguageRules)`
  - `LanguageRules` interface: `shouldSuppressLine(line, ext)`, `formatBranchDescription(branch, ext)`, `adjustAnnotation(annotation, line, ext)`
  - Default rule set for unknown languages (universal rules only)
  - Rules loaded based on `CoverageSource.language` field

- [ ] **3.6 Cross-Language Annotation Rules Engine** (~300 LOC)
  - **JS/TS rules**: Suppress synthetic async state machine branches; annotate `??`, `?.`, default params as `[B:1/2]`; `isExecutable: false` for interfaces, type aliases, `declare` statements
  - **Python rules**: Preserve indentation in prefix placement; use arc-based descriptions for branches; auto-suppress `while True:` exit branch; suppress `pragma: no cover` lines
  - **Go rules**: OMIT branch ratios entirely (no native branch data available); highlight `if err != nil` blocks as test gaps; note `set` vs `count` mode in verbose output
  - **Rust rules**: Per-arm annotation on `match` expressions; suppress macro sub-region coverage; show generic instantiation counts from `LlvmCovExtension`
  - **Java rules**: Suppress synthetic bytecode lines (lambda bridges, inner class accessors, String switch duplicates); show partial instruction coverage from `JaCoCoExtension`
  - **C# rules**: Auto-suppress `MoveNext()` async state machine; annotate `?.` and `??` operators as `[B:1/2]`
  - **Ruby rules**: Guard clause annotation with path names from SimpleCov paths array; safe navigation `&.` tracking; note oneshot mode
  - **Swift rules**: OMIT branch ratios (no branch coverage support); use `[region: ...]` descriptors instead of `[branch: ...]`

- [ ] **3.7 Synthetic Line Suppression** (~80 LOC)
  - Check `functionEntry.isSynthetic` flag on function entry lines
  - Check extension-level flags: `IstanbulExtension` (async state machine), `JaCoCoExtension.isSynthetic`, `CoverletExtension.isCompilerGenerated`, `CoveragePyExtension.pragma === 'no-cover'`
  - Suppressed lines receive no annotation (rendered as non-executable with space gutter)

- [ ] **3.8 Multi-Coverage Merging** (~150 LOC)
  - `union-max` strategy: for each line, take the maximum hitCount across all coverage files
  - `union-sum` strategy: for each line, sum hitCounts (for aggregating multiple test suites)
  - `first-wins` strategy: use the first coverage file found (fastest, for development)
  - Merge `BranchData`: take maximum covered branches, sum uncovered descriptions
  - Handle sharded CI coverage: multiple `coverage-final.json` files from parallel test runs

- [ ] **3.9 File Watcher Integration** (~100 LOC)
  - Watch coverage file paths for changes using `chokidar` (or native `fs.watch`)
  - On coverage file change: invalidate cache entry, trigger re-parse on next access
  - On source file change: mark coverage entry as potentially stale
  - Configurable: `cache.watchFiles: true|false` (default true)

### Phase 3 Acceptance Criteria

- [ ] All 8 coverage formats parsed and normalized to unified `FileCoverage` model
- [ ] Language-specific extensions populated for all 7 extension variants
- [ ] Rust `match` arm coverage visible at arm level in annotation output
- [ ] Python indentation preserved in annotated output
- [ ] Java synthetic bytecode lines suppressed from annotation
- [ ] Swift annotation omits branch ratios, uses `[region: ...]` descriptors
- [ ] Go annotation omits branch ratios entirely
- [ ] `pragma: no cover` lines in Python are suppressed
- [ ] Multi-coverage merge correctly produces union-max across 3 sharded coverage files

---

## Phase 4: Adaptive Density (Weeks 15-18, ~1,120 LOC)

**Goal**: Budget-aware format selection. Auto-density strategies. Format auto-degradation. Coverage diff for iterative workflows. Complete configuration schema.

### Tasks

- [ ] **4.1 Token Budget Calculator** (~120 LOC)
  - Per-format overhead estimation using calibrated constants:
    - Format G: `uncovered_lines * 1.0` tokens
    - Format A: `total_lines * 1.2` tokens
    - Format B/Standard: `total_lines * 1.6 + partial_branch_lines * 6.0` tokens
    - Format E/Verbose: `total_lines * 5.5 + functions * 30` tokens
  - Input: file line count, coverage percentage, branch line count
  - Output: estimated token overhead per format
  - `fitsWithinBudget(format, fileStats, maxBudget): boolean`

- [ ] **4.2 Auto-Density Algorithm** (~80 LOC)
  - File-size-based format selection:
    - 0-150 lines: Standard tier (Format B-equivalent)
    - 151-400 lines: Standard tier (Format E-equivalent hybrid margin)
    - 401-800 lines: Compact tier (Format A-equivalent)
    - 801-1200 lines: Compact uncovered-only (Format G)
    - >1200 lines: Summary-only (Format F)
  - Breakpoints configurable via `.coverage-config.yml`
  - Override: explicit format in configuration always takes precedence

- [ ] **4.3 Format Tier Auto-Degradation** (~60 LOC)
  - When rendering at selected tier would exceed `maxAnnotationTokensBudget`:
    - Verbose -> Standard -> Compact -> Summary
  - Two-pass approach: estimate first, degrade if over budget, render once
  - Log degradation events for debugging: `"Degraded from Standard to Compact: 1,200 tokens over budget"`

- [ ] **4.4 Region-Based Density** (~200 LOC)
  - Per-function annotation density classification:
    - Functions with 0% coverage: Format B (full detail)
    - Functions with 1-50% coverage: Format B (full detail)
    - Functions with 51-85% coverage: Format A (compact)
    - Functions with 86-100% coverage: No per-line annotation (header summary only)
  - Insert function boundary markers in output
  - Consistent within each function region (no mid-function format switching)

- [ ] **4.5 Coverage Merge (Unit + Integration)** (~200 LOC)
  - Detect multiple coverage files in a project (e.g., `coverage-unit/` and `coverage-integration/`)
  - Merge using configured strategy (union-max, union-sum, first-wins)
  - Present merged view as single `FileCoverage` to the renderer
  - Optionally annotate coverage source: `|u+i` (covered by both unit and integration) vs `|u` (unit only) -- verbose mode only

- [ ] **4.6 Format F Strategy (Summary-Only)** (~100 LOC)
  - Summary block with RLE-compressed uncovered line ranges:
    ```
    /* COV: src/large-module.ts | lines: 847/1200 (71%) | branches: 34/89 (38%)
       Uncovered: 45-52, 78-85, 123, 189-210, 334-340, 567-612
       Uncovered functions: processPayment, handleRefund, validateToken
    */
    ```
  - No per-line annotation
  - Token overhead: <2.5% for any file size

- [ ] **4.7 Delta Encoding** (~200 LOC)
  - Store previous session's `FileCoverage` snapshot
  - Compute diff: lines that changed coverage status (covered->uncovered, uncovered->covered, new lines)
  - Delta annotation mode: mark only changed lines with `[+COV]` (newly covered) or `[-COV]` (lost coverage) or `[NEW]` (new line)
  - Reduces re-annotation overhead by 70%+ on iterative test-write cycles
  - Reset delta baseline on explicit command or after N iterations

- [ ] **4.8 Configuration Schema** (~150 LOC)
  - Complete `.coverage-config.yml` schema with Zod validation:
    ```yaml
    coverage:
      enabled: true
      defaultFormat: G
      showCoveredLines: true
      showHitCounts: false
      showBranchDetails: true
      maxAnnotationTokensBudget: 0
      stalenessMode: warn-and-show
      stalenessCheckLevel: mtime
      resolveSourceMaps: true
      adaptiveDensity:
        enabled: false
        strategy: auto-density
        autoDensityBreakpoints: { small: 150, medium: 400, large: 800, xlarge: 1200 }
      discovery:
        maxWalkDepth: 10
        additionalCandidates: []
      merge:
        strategy: union-max
      cache:
        maxEntries: 500
        maxMemoryMB: 128
        watchFiles: true
    ```
  - Validate on startup with clear error messages for invalid values
  - Merge configuration cascade: defaults -> project `.coverage-config.yml` -> explicit parameters

### Phase 4 Acceptance Criteria

- [ ] Budget-aware selection never exceeds configured token budget
- [ ] Auto-density correctly selects Format F for files over 1,200 lines
- [ ] Auto-degradation steps down from Standard to Compact when budget exceeded
- [ ] Region-based density applies different formats to different functions within one file
- [ ] Delta encoding reduces annotation token count by 70%+ on second pass
- [ ] Configuration validates at startup with clear error messages for invalid values
- [ ] Format F produces summary-only output with RLE-compressed uncovered ranges

---

## Validation Checklist

After each phase, validate:

### Functional Validation

- [ ] **Correctness**: Annotated output matches expected format for all supported coverage formats
- [ ] **Round-trip accuracy**: Every `LineCoverage.hitCount` in the data model corresponds to the correct source line
- [ ] **Gutter marker accuracy**: `|` on covered, `.` on uncovered, `?` on partial, space on non-executable -- no misclassifications
- [ ] **Branch direction accuracy**: `[branch: ...]` descriptions match actual untaken branch paths (verify against Istanbul `branchMap.type`)
- [ ] **Legend presence**: Every annotated output starts with a legend block (Compact header or Standard/Verbose header)
- [ ] **Baseline preservation**: Read tool output without coverage is identical to pre-implementation output

### Performance Validation

- [ ] Parse latency under SLA targets (see Phase acceptance criteria)
- [ ] Cache hit returns in under 1ms
- [ ] Annotation rendering under 1ms for 500-line file, under 5ms for 1000-line file
- [ ] Memory usage stays under 132MB total runtime budget
- [ ] No main-thread blocking for coverage files under 10MB

### Edge Case Validation

- [ ] Empty source file: returns empty annotated output with header only
- [ ] Source file not in coverage data: returns unannotated output with warning
- [ ] Coverage file not found: returns unannotated output with warning (not error)
- [ ] Corrupted coverage file: returns unannotated output with error message
- [ ] Binary file detection: skips annotation, returns standard Read output
- [ ] Very large file (>2000 lines): auto-selects appropriate format tier

---

## Risk Register

| # | Risk | Probability | Impact | Mitigation |
|---|------|------------|--------|------------|
| R1 | Istanbul JSON schema changes between major NYC/Jest versions | LOW | MEDIUM | Pin to known schema; adapter validates structure before parsing |
| R2 | Source map resolution fails for complex build chains (Webpack, esbuild, SWC) | MEDIUM | MEDIUM | Graceful fallback: use compiled-file coverage when source map fails |
| R3 | Token overhead estimates diverge from actual tokenizer output | MEDIUM | LOW | Phase 4 adds `js-tiktoken` validation pass; estimates are conservative |
| R4 | LRU cache memory estimation inaccurate for large projects | LOW | MEDIUM | Configurable `maxMemoryMB`; add periodic actual-vs-estimated memory audit |
| R5 | Go block-to-line interpolation produces incorrect per-line data for complex control flow | MEDIUM | LOW | Validate against `go tool cover -html` output; document known limitations |
| R6 | LCOV branch IDs are opaque and directional enrichment via AST is infeasible | LOW | MEDIUM | Accept ratio-only fallback for LCOV; prioritize Istanbul/coverage.py for directional data |
| R7 | Competing format emerges from Codecov AI or GitHub Copilot | MEDIUM | HIGH | Publish LNCAF spec openly; design adapter layer to import/export alternative formats |
| R8 | Context window expansion (>1M tokens) reduces the value of token-efficient annotation | LOW | LOW | Token efficiency remains valuable for reasoning quality even with large windows; context rot still applies |
| R9 | JaCoCo XML files exceed 50MB in enterprise Java projects | LOW | HIGH | SAX streaming parser prevents full DOM load; consider file-level filtering before parse |
| R10 | Read tool integration point changes upstream | MEDIUM | HIGH | Minimize hook surface area; use a single entry point function that can be relocated |

---

## Success Criteria

### Technical Success

- [ ] A developer can type `Read file_path=src/service.ts coverage=true` and receive correctly annotated output within 50ms of first invocation, under 5ms on cache hit
- [ ] Annotation output for a 500-line TypeScript file at 70% coverage adds fewer than 900 tokens (Standard tier)
- [ ] All 8 supported coverage formats produce correct, consistent `FileCoverage` data models
- [ ] Cross-language annotation rules produce idiomatic output for all 8 supported languages
- [ ] Budget-aware format selection never exceeds the configured token budget

### GRACE Metrics (Measure After Deployment)

- [ ] **G (Gap Identification)**: >= 4.0/5.0 -- LLM identifies 90%+ of annotated coverage gaps
- [ ] **R (Reference Accuracy)**: >= 4.5/5.0 -- <2% false references to covered lines as uncovered
- [ ] **A (Actionability)**: >= 3.5/5.0 -- 80%+ of identified gaps include specific remediation guidance
- [ ] **C (Calibration)**: >= 3.5/5.0 -- Dead code claims include confidence levels and uncertainty hedging
- [ ] **E (Efficiency)**: >= 4.0/5.0 -- <10% of LLM output discusses irrelevant covered code
- [ ] **S (Soundness)**: >= 3.5/5.0 -- 80%+ of generated tests verifiably improve coverage on targeted lines

### Adoption Success

- [ ] At least one real-world project uses LNCAF annotations in daily development workflow
- [ ] Coverage-annotated Read output leads to measurably higher coverage improvement rates compared to unannotated baseline
- [ ] Format specification is stable enough that no breaking changes are needed for 6 months post-Phase 4

---

## Implementation Summary

| Phase | Duration | LOC | Key Deliverables |
|-------|----------|-----|-----------------|
| Phase 1: MVP | Weeks 1-4 | ~1,200 | Istanbul adapter, Format G, basic cache, Read hook |
| Phase 2: Multi-Format | Weeks 5-8 | ~1,440 | LCOV/Cobertura/Go/JaCoCo adapters, auto-detection, Format B, source maps |
| Phase 3: Multi-Language | Weeks 9-14 | ~1,900 | coverage.py/llvm-cov/SimpleCov adapters, 8 language rule sets, synthetic suppression, merge |
| Phase 4: Adaptive Density | Weeks 15-18 | ~1,120 | Token budget engine, auto-density, degradation, delta encoding, configuration |
| **Total** | **18 weeks** | **~5,660** | **Production-grade coverage annotation system** |

---

*Implementation roadmap derived from LNCAF research tree synthesis*
*See FINAL-SYNTHESIS.md for complete specification*
*See CLUSTER-2-integration-efficiency.md for full TypeScript interfaces and architecture details*
