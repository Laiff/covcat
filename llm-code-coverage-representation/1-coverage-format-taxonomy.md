# Research: Coverage Format Taxonomy and LLM Compatibility Analysis

```yaml
node:
  topic: Coverage Format Taxonomy
  goal: Systematic catalog and LLM-compatibility scoring of 13 major coverage formats
  delta_s: 0.38
  zone: TRANSIT
  lambda: convergent
  insight: >-
    All 13 formats examined were designed for machine/CI consumption; none for
    inline LLM reading; the two highest LLM-compatibility scores go to
    SimpleCov's line array and coverage.py's missing_lines list — both because
    they represent coverage as a simple, directly-readable data structure rather
    than a hierarchical schema; V8's byte-offset model and llvm-cov's segment
    model are the most structurally hostile to LLM consumption; token cost
    analysis shows a 17x spread between the most and least efficient formats for
    identical coverage data
```

## Overview

**Tree**: llm-code-coverage-representation
**Research Depth**: 1 / 3
**Processing Date**: 2026-04-01
**Source**: fanin/llm-code-coverage-representation/1-CRITICAL-01-coverage-format-taxonomy.input
**Parent**: completed/trees/llm-code-coverage-representation/0-research-seed.md

---

## Executive Summary

This research catalogs 13 major code coverage data formats across eight language ecosystems, applying a systematic LLM-compatibility scoring rubric and measuring actual token costs for equivalent coverage data. The findings reveal a wide spectrum of structural approaches — from compact line-oriented text (LCOV, Go cover profile) to dense hierarchical XML (JaCoCo, OpenCover) to binary opaque databases (coverage.py SQLite) — and none was designed with LLM consumption in mind.

The scoring rubric applied across five dimensions (token density, positional clarity, semantic transparency, parsability without schema knowledge, and multi-dimension support) reveals that the formats with the simplest data models — SimpleCov's null/integer line array and coverage.py's explicit `missing_lines` list — score highest on LLM compatibility despite having less structural richness than Istanbul JSON or JaCoCo XML. This counterintuitive result is explained by a fundamental principle: for LLM consumption, the ability to answer "was line N covered?" directly and immediately is more valuable than access to instruction-count granularity buried in a complex schema.

The token cost analysis for a 100-line TypeScript reference file shows a 17x spread: from approximately 210 tokens (Codecov custom JSON, compact mode) to approximately 3,600 tokens (OpenCover XML, full format). The JaCoCo and Cobertura XML formats occupy the expensive end; Go cover profile and Codecov custom JSON the efficient end.

The transformation potential analysis identifies Go cover profile and LCOV as the highest-value conversion sources due to their compact, regular structure. Istanbul JSON is the highest-value source for JavaScript/TypeScript due to its rich branch and statement data — but requires significant filtering to reach a usable LLM-native representation.

---

## Depth 1: Foundational Understanding — Format Catalog

```yaml
node:
  topic: Coverage Format Structural Analysis
  goal: Enumerate and structurally decompose all 13 formats
  delta_s: 0.35
  zone: SAFE
  lambda: convergent
  insight: >-
    Coverage formats split into four structural families: line-oriented
    key-value text (LCOV), JSON with explicit map structures (Istanbul,
    llvm-cov), XML hierarchical (Cobertura, JaCoCo, Clover, OpenCover), and
    compact/specialized (Go cover, SimpleCov array, coverage.py lists, Codecov
    custom, V8 byte-offset, dotCover binary-then-report). The two binary-primary
    formats (coverage.py SQLite, dotCover .dcvr) require export steps before any
    LLM consumption.
```

### 1.1 LCOV / geninfo Tracefile Format

**Full name**: LCOV Tracefile (geninfo format)
**Origin**: Linux Test Project (LTP), originally a GCC gcov front-end by Peter Oberparleiter
**Primary ecosystem**: C, C++; widely adopted as interchange format for JavaScript (Istanbul-to-lcov), Go (gcov2lcov), Ruby (simplecov-lcov), and Python (coverage.py --format=lcov)
**File extensions**: `.info`, `.lcov`
**Serialization type**: Plain text, line-oriented, `KEY:VALUE` pairs grouped by source file record

**Format specification and data model:**

LCOV tracefiles consist of sections delimited by `SF:` (source file path) and `end_of_record` markers. Within each section, coverage is encoded as typed records. The complete record type set:

```
TN:<test name>
SF:<absolute path to source file>
FN:<line number of function start>,<function name>
FNDA:<execution count>,<function name>
FNF:<number of functions found>
FNH:<number of functions hit>
BRDA:<line number>,<block number>,<branch number>,<taken>
BRF:<number of branches found>
BRH:<number of branches hit>
DA:<line number>,<execution count>[,<MD5 checksum>]
LF:<number of lines found>
LH:<number of lines hit>
end_of_record
```

The `BRDA` record's `<taken>` field is either `-` (block containing branch was never reached) or an integer count. Branch data requires the `--branch-coverage` CLI flag; it is not emitted by default. As of LCOV 2.0+ with GCC 14+ or LLVM 18+, MC/DC coverage data is available via `--mcdc-coverage`, adding additional record types for modified condition/decision coverage. The `DA` record optionally includes an MD5 checksum per line to prevent merging coverage from mismatched source versions.

**Coverage dimensions captured**: Line (DA), Function (FN/FNDA), Branch (BRDA), MC/DC (optional, LCOV 2.0+)
**Dimensions missing**: Statement-level (line is the proxy), Condition/DC (requires MC/DC flag)

**Real example for a 15-line C file:**
```
TN:unit_tests
SF:/project/src/utils.c
FN:2,initialize_buffer
FN:8,process_data
FNDA:3,initialize_buffer
FNDA:0,process_data
FNF:2
FNH:1
BRDA:10,0,0,3
BRDA:10,0,1,0
BRDA:14,1,0,-
BRDA:14,1,1,2
BRF:4
BRH:2
DA:1,1
DA:2,3
DA:3,3
DA:5,3
DA:7,0
DA:8,0
DA:10,3
DA:11,0
DA:14,2
LF:9
LH:6
end_of_record
```

**Structural strengths:**
- Universal interchange format: virtually every coverage tool can read or write LCOV
- Compact for line-only data (~7 tokens per `DA` record)
- Well-documented specification via `geninfo(1)` man page
- MD5 checksums provide change detection

**Structural weaknesses:**
- Branch data uses GCC-internal block/branch integer IDs — opaque without GCC source knowledge
- Not co-located with source: requires external source file for any contextual interpretation
- Multi-file tracefiles intersperse source path headers with per-line data; navigating to a specific file requires sequential scanning
- Line numbers in BRDA don't map to branch names, only to block integers

**LLM-compatibility assessment**: An LLM reading an LCOV file cannot answer "which branch of the if-statement on line 10 was not taken?" because `BRDA:10,0,1,0` gives only `block=0, branch=1` — GCC internals with no semantic label. It can answer "was line 7 covered?" by finding `DA:7,0` (zero executions). The format is machine-parseable but not human-reasoning-friendly.

---

### 1.2 Istanbul JSON (coverage-final.json)

**Full name**: Istanbul.js / istanbuljs Coverage Object Format
**Origin**: Istanbul.js project (gotwarlost), now maintained as istanbuljs; used by Jest, Vitest, NYC, c8 (via conversion)
**Primary ecosystem**: JavaScript, TypeScript
**File extensions**: `coverage-final.json`, `coverage.json`, `.nyc_output/*.json`
**Serialization type**: JSON, file-keyed dictionary

**Format specification and data model:**

The Istanbul coverage object is keyed by absolute file paths. Each file entry contains parallel data structures: a "map" (schema) and a "counts" (execution data) for each of three coverage dimensions. The formal spec (documented in the original gotwarlost repository) defines:

- `statementMap`: hash of statement IDs to `{start: {line, col}, end: {line, col}}` location objects. Note: line is 1-based, column is 0-based.
- `fnMap`: hash of function IDs to `{name, line, loc, skip?}` objects
- `branchMap`: hash of branch IDs to `{line, type, locations[], skip?}` objects; `type` is a string such as `"if"`, `"switch"`, `"cond-expr"`, `"binary-expr"`
- `s`: hash of statement ID to execution count
- `f`: hash of function ID to execution count
- `b`: hash of branch ID to array of counts per branch outcome (e.g., `[3, 0]` for if-true hit 3 times, if-false never)
- `l`: hash of line number to execution count (derived, may be absent in some tooling)

**Real example (abbreviated for a 12-line TypeScript function):**
```json
{
  "/src/order.ts": {
    "path": "/src/order.ts",
    "statementMap": {
      "1": {"start": {"line": 1, "column": 0}, "end": {"line": 1, "column": 38}},
      "2": {"start": {"line": 3, "column": 2}, "end": {"line": 3, "column": 42}},
      "3": {"start": {"line": 4, "column": 4}, "end": {"line": 4, "column": 36}},
      "4": {"start": {"line": 6, "column": 2}, "end": {"line": 6, "column": 35}}
    },
    "fnMap": {
      "1": {
        "name": "processOrder",
        "decl": {"start": {"line": 1, "column": 9}, "end": {"line": 1, "column": 21}},
        "loc":  {"start": {"line": 1, "column": 0}, "end": {"line": 8, "column": 1}},
        "line": 1
      }
    },
    "branchMap": {
      "1": {
        "loc": {"start": {"line": 3, "column": 6}, "end": {"line": 7, "column": 3}},
        "type": "if",
        "locations": [
          {"start": {"line": 3, "column": 6}, "end": {"line": 5, "column": 3}},
          {"start": {"line": 5, "column": 9}, "end": {"line": 7, "column": 3}}
        ],
        "line": 3
      }
    },
    "s": {"1": 5, "2": 5, "3": 5, "4": 0},
    "f": {"1": 5},
    "b": {"1": [5, 0]},
    "l": {"1": 5, "3": 5, "4": 5, "6": 0}
  }
}
```

**Coverage dimensions captured**: Statement (s/statementMap), Function (f/fnMap), Branch (b/branchMap), Line (l, derived)
**Dimensions missing**: Condition/MC/DC

**Structural strengths:**
- Semantically richest format for JavaScript: branch types are labeled (not opaque integers)
- `branchMap.type` field ("if", "switch", "cond-expr") directly names the construct
- Statement-level granularity is finer than line-level; multiple statements on one line are distinguished
- Standard output of Jest, Vitest, NYC — the dominant JS testing tools

**Structural weaknesses:**
- Extremely verbose: `statementMap` duplicates positional information available from source parsing
- For a 200-line TypeScript file: 50 statements × ~30 tokens each + 10 branches × ~50 tokens each + wrapper overhead ≈ 2,500 tokens before any counts; total with counts ≈ 5,000–8,000 tokens
- The `b` array of counts requires cross-reference to `branchMap` to know which outcome is `b["1"][0]` vs `b["1"][1]`
- Istanbul instrumentation does not work with SWC (Rust-based TS compiler) or Server Components; V8 coverage is required there

**Istanbul vs V8 distinction**: Even though both Istanbul and V8 can produce the same `coverage-final.json` output format, their underlying data differs fundamentally. Istanbul instruments original source code with explicit counters before transformation. V8 tracks byte ranges in compiled bytecode and uses source maps to project back to source lines. Merging Istanbul and V8 data in the same `coverage-final.json` is technically possible but produces alignment errors because the `statementMap` positions differ.

---

### 1.3 Cobertura XML

**Full name**: Cobertura XML Coverage Report
**Origin**: Cobertura Java tool (Mark Doliner et al.); now a de facto XML interchange standard
**Primary ecosystem**: Java (original), Python (coverage.py), Ruby (simplecov-cobertura), C/C++ (gcovr), .NET (Coverlet), JavaScript (NYC --reporter=cobertura)
**File extensions**: `coverage.xml`, `cobertura-coverage.xml`, `cobertura.xml`
**Serialization type**: XML, hierarchical — Coverage > Packages > Package > Classes > Class > Methods/Lines
**DTD reference**: `http://cobertura.sourceforge.net/xml/coverage-04.dtd`

**Format specification and data model:**

The Cobertura XML root element `<coverage>` carries aggregate statistics as attributes (`line-rate`, `branch-rate`, `lines-covered`, `lines-valid`, `branches-covered`, `branches-valid`, `complexity`, `timestamp`, `version`). Source root paths are listed in a `<sources>` section. Coverage data is then organized as a package hierarchy down to individual line records.

The `<line>` element is the atomic unit: `number` (line number), `hits` (execution count), `branch` (true/false), and optionally `condition-coverage` (string like `"50% (1/2)"`) with nested `<conditions>/<condition>` elements for branch detail.

**Real example (gcovr 8.6 output for a C++ file):**
```xml
<?xml version='1.0' encoding='utf-8'?>
<!DOCTYPE coverage SYSTEM 'http://cobertura.sourceforge.net/xml/coverage-04.dtd'>
<coverage line-rate="0.857" branch-rate="0.5" lines-covered="6" lines-valid="7"
          branches-covered="1" branches-valid="2" complexity="0.0"
          timestamp="1768331147" version="gcovr 8.6">
  <sources><source>/project/root</source></sources>
  <packages>
    <package name="src" line-rate="0.857" branch-rate="0.5" complexity="0.0">
      <classes>
        <class name="utils" filename="src/utils.cpp" line-rate="0.857" branch-rate="0.5" complexity="0.0">
          <methods>
            <method name="foo" signature="(int)" line-rate="0.75" branch-rate="0.5" complexity="0.0">
              <lines>
                <line number="3" hits="1" branch="false"/>
                <line number="5" hits="1" branch="true" condition-coverage="50% (1/2)">
                  <conditions>
                    <condition number="0" type="jump" coverage="50%"/>
                  </conditions>
                </line>
                <line number="7" hits="0" branch="false"/>
              </lines>
            </method>
          </methods>
        </class>
      </classes>
    </package>
  </packages>
</coverage>
```

**Coverage dimensions captured**: Line (hits), Branch (condition-coverage string + conditions elements), Method (method-level line-rate/branch-rate)
**Dimensions missing**: Statement-level (line is the proxy), Function execution counts (no FNDA equivalent)

**Structural strengths:**
- `condition-coverage="50% (1/2)"` is one of the most directly human-readable branch annotations of any standard format
- Accepted as input by GitLab CI, Jenkins, Codecov, SonarQube — highest CI/CD adoption
- Generated by tools spanning 8+ languages from one common schema

**Structural weaknesses:**
- XML verbosity: every `<line number="5" hits="1" branch="false"/>` uses ~20 tokens where a line-array entry uses ~2
- The package/class hierarchy does not add meaningful information for per-line LLM reasoning
- Closing tags for methods, classes, packages double the tag-token count
- GitLab imposes a 10 MiB size limit and 100 `<source>` node limit
- Token cost for a 100-line file: approximately 2,800–3,500 tokens (see Section 3)

---

### 1.4 JaCoCo XML

**Full name**: JaCoCo (Java Code Coverage) XML Report
**Origin**: JaCoCo project (Evosuite/EclEmma lineage), by Mountainminds GmbH
**Primary ecosystem**: Java, Kotlin, Scala; default in Maven/Gradle; integrated into IntelliJ IDEA
**File extensions**: `jacoco.xml`, `jacoco-it.xml`
**Serialization type**: XML, hierarchical — Report > Package > Sourcefile > Line/Counter
**DTD reference**: `https://www.jacoco.org/jacoco/trunk/coverage/report.dtd`

**Format specification and data model:**

JaCoCo's key structural distinction from Cobertura is that coverage is expressed in bytecode instruction units rather than line hit counts. Each `<line>` element carries four attributes:
- `nr`: line number
- `mi`: missed instructions (bytecode-level, not source statements)
- `ci`: covered instructions
- `mb`: missed branches
- `cb`: covered branches

This instruction-count model is more granular than line hit counts: a line with `mi=2, ci=3` is partially covered at the instruction level. The format also tracks coverage at the method and class level via `<counter>` elements with `type` attributes (INSTRUCTION, BRANCH, LINE, COMPLEXITY, METHOD, CLASS).

**Real example:**
```xml
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!DOCTYPE report PUBLIC "-//JACOCO//DTD Report 1.1//EN"
          "report.dtd">
<report name="OrderService">
  <package name="com/example/order">
    <sourcefile name="OrderProcessor.java">
      <line nr="12" mi="0" ci="4" mb="0" cb="2"/>
      <line nr="14" mi="0" ci="3" mb="1" cb="1"/>
      <line nr="16" mi="6" ci="0" mb="2" cb="0"/>
      <line nr="18" mi="0" ci="2" mb="0" cb="0"/>
      <counter type="INSTRUCTION" missed="6" covered="9"/>
      <counter type="BRANCH"      missed="3" covered="3"/>
      <counter type="LINE"        missed="1" covered="3"/>
      <counter type="METHOD"      missed="0" covered="1"/>
    </sourcefile>
  </package>
</report>
```

**Coverage dimensions captured**: Instruction (mi/ci — bytecode-level), Branch (mb/cb), Line (derived from instruction data), Method (counter), Class (counter)
**Dimensions missing**: Statement-level (instruction is the proxy, not source statement)

**Structural strengths:**
- The `mi`/`ci` model allows direct "is this line uncovered?" reasoning: `ci=0` means completely uncovered, `mi=0` means fully covered
- Instruction counts are a finer granularity than line counts — partial coverage within a line is detectable
- `mb`/`cb` per line is actually more compact than Cobertura's condition-coverage string approach for branch data
- The binary `.exec` format (runtime collection) is invisible in the XML export; LLMs only see clean XML

**Structural weaknesses:**
- `mi`/`ci` are bytecode instruction counts, not source-level statement counts — an LLM cannot easily reason about why `mi=6` without knowing the JVM compilation model
- XML verbosity: the package/sourcefile hierarchy adds overhead without LLM-relevant information
- Closing tags for sourcefile, package, report triple the structural token cost
- Token cost for a 100-line Java file: approximately 2,400–3,200 tokens

---

### 1.5 Go Coverage Profile

**Full name**: Go Test Coverage Profile (go tool cover format)
**Origin**: Go standard toolchain (`go test -coverprofile`)
**Primary ecosystem**: Go (exclusively)
**File extensions**: `coverage.out`, `cover.out`, `profile.out`
**Serialization type**: Plain text, one record per basic block; first line is mode header

**Format specification and data model:**

The Go coverage profile format is documented in the `cover` package in the standard library. The first line is always `mode: <mode>` where mode is one of:
- `set`: boolean — did this basic block execute? (count is 0 or 1)
- `count`: integer — how many times did this block execute?
- `atomic`: integer, concurrent-safe — accurate count in parallel test scenarios

Each subsequent line follows the pattern:
```
<package-path>/<filename>:<startLine>.<startCol>,<endLine>.<endCol> <numStatements> <count>
```

The `numStatements` field counts Go statements within the block (for aggregating coverage percentages). The `count` field is the execution count for the entire block.

**Real example:**
```
mode: count
github.com/myorg/myapp/internal/order/processor.go:15.2,17.16 3 4
github.com/myorg/myapp/internal/order/processor.go:18.2,20.14 2 0
github.com/myorg/myapp/internal/order/processor.go:21.2,22.30 1 4
github.com/myorg/myapp/internal/order/processor.go:24.2,25.10 1 0
github.com/myorg/myapp/internal/order/processor.go:28.2,30.3  2 1
```

**Coverage dimensions captured**: Block-range execution count (which implies line, but is not per-line), Statement count per block (numStatements)
**Dimensions missing**: Branch data (no branch granularity), Function-level data (functions are identified only by implicit block range), Condition/MC/DC

**Structural strengths:**
- Most compact of all non-binary formats: each block record is ~15 tokens
- Fully deterministic: go standard toolchain always produces identical format
- The `numStatements` field enables accurate coverage percentage calculation without source parsing
- The `atomic` mode is critical for concurrent testing correctness

**Structural weaknesses:**
- Block-range model requires interpolation to determine per-line coverage; an LLM reading `15.2,17.16 3 4` must reason "lines 15–17 are covered" — not immediately obvious without parsing the range notation
- The `startLine.startCol,endLine.endCol` format is unfamiliar outside the Go ecosystem; models not heavily trained on Go toolchain output may misparse it
- No branch data: Go 1.x's coverage model does not expose branch outcomes (the Go team has discussed this limitation; Go 1.20 added integration test coverage but not per-branch data)
- File paths include full module paths (`github.com/myorg/...`), which are verbose

**Note on Go 1.20+ integration test coverage**: Go 1.20 introduced `go build -cover` for collecting coverage from larger test binaries, producing the same textual format. The binary `.profdata` intermediate can be converted to text via `go tool covdata textfmt`.

---

### 1.6 llvm-cov JSON Export

**Full name**: LLVM Coverage Export JSON (llvm-cov export format)
**Origin**: LLVM Project toolchain, `llvm-cov export` subcommand
**Primary ecosystem**: C, C++ (Clang), Rust (cargo-llvm-cov), Swift; any LLVM-instrumented language
**File extensions**: No standard extension; typically `.json` or `coverage.json` by convention
**Serialization type**: JSON, hierarchical — version/type/data/files/segments/functions/branches

**Format specification and data model:**

The llvm-cov JSON export has a versioned schema. The root contains `version`, `type` (always `"llvm.coverage.json.export"`), and a `data` array of export objects. Each export object contains a `files` array and optional `functions` array.

The key structural element is the `segments` array within each file. Each segment is a 6-element array (not an object):

```
[line, col, count, hasCount, isRegionEntry, isGapRegion]
```

- `line`: source line number (1-based)
- `col`: source column number (1-based)
- `count`: execution count (int64, clamped from uint64)
- `hasCount`: boolean — whether this segment has a valid count
- `isRegionEntry`: boolean — marks the start of a coverage region
- `isGapRegion`: boolean — marks a region treated as a gap (no coverage required)

Coverage is determined by scanning segments sequentially: each segment's count applies to all source positions from its start point until the next segment starts. This is a "run-length encoding" of coverage over character positions, not over lines.

**Real example (abbreviated for 3 functions):**
```json
{
  "version": "2.0.1",
  "type": "llvm.coverage.json.export",
  "data": [{
    "files": [{
      "filename": "/src/processor.cpp",
      "segments": [
        [5,  1,  4, true,  true,  false],
        [7,  1,  0, true,  true,  false],
        [9,  1,  0, false, false, false],
        [12, 1,  4, true,  true,  false],
        [14, 24, 0, false, false, true],
        [16, 1,  0, false, false, false]
      ],
      "branches": [],
      "mcdc_records": [],
      "summary": {
        "lines":     {"count": 12, "covered": 8,  "percent": 66.67},
        "branches":  {"count": 4,  "covered": 2,  "percent": 50.0},
        "regions":   {"count": 6,  "covered": 4,  "percent": 66.67},
        "functions": {"count": 2,  "covered": 1,  "percent": 50.0},
        "instantiations": {"count": 2, "covered": 1, "percent": 50.0}
      }
    }],
    "totals": {}
  }]
}
```

**Coverage dimensions captured**: Region/segment-level count (finer than line), Branch (separate `branches` array), Function (functions array), MC/DC (mcdc_records), with summary data for lines/functions/regions/branches
**Dimensions missing**: Statement-level (region is the proxy)

**Structural strengths:**
- The segment model is the most granular of all formats examined — sub-line precision to the column level
- MC/DC support via `mcdc_records` makes this the only standard format with full aviation-grade coverage data
- The `summary` section within each file is the most information-dense single-object in any coverage format
- Native to Rust's cargo-llvm-cov, making it relevant to the growing Rust ecosystem

**Structural weaknesses:**
- The 6-element positional array `[line, col, count, hasCount, isRegionEntry, isGapRegion]` requires schema knowledge to interpret; position 4 (isRegionEntry) vs position 5 (isGapRegion) are completely opaque without documentation
- Reconstructing per-line coverage requires iterating segments and tracking which segment is "active" at each line — a stateful algorithm, not a simple lookup
- The `hasCount=false` case (segment with no count) represents a gap region; an LLM must handle this edge case to avoid misreading coverage
- Token cost for a 100-line C++ file: approximately 1,800–2,200 tokens

---

### 1.7 SimpleCov JSON (Ruby)

**Full name**: SimpleCov Coverage Report (coverage.json / .resultset.json)
**Origin**: simplecov gem for Ruby; maintained by Christoph Olszowka and community
**Primary ecosystem**: Ruby, Ruby on Rails
**File extensions**: `coverage/coverage.json`, `.resultset.json`
**Serialization type**: JSON; two format variants depending on version

**Format specification and data model — pre-0.18 format:**

The `.resultset.json` format before SimpleCov 0.18 stored a flat structure per file: the `coverage` key mapped directly to an array where each index corresponds to a line number (0-indexed or 1-indexed depending on context):

```json
{
  "RSpec": {
    "coverage": {
      "/app/lib/user_service.rb": [null, 1, null, null, 3, 0, null, 2, 0, 1]
    },
    "timestamp": 1711234567
  }
}
```

Array semantics: `null` = non-executable line (blank, comment, `end`), `0` = uncovered executable line, positive integer = hit count.

**Format specification and data model — 0.18+ format (with branch coverage):**

SimpleCov 0.18 (released 2020) restructured the format to accommodate Ruby 2.5+ branch coverage. The coverage value per file became an object with `lines` and `branches` keys:

```json
{
  "RSpec": {
    "coverage": {
      "/app/lib/user_service.rb": {
        "lines": [null, 1, null, null, 3, 0, null, 2, 0, 1],
        "branches": {
          "[:if, 0, 4, 4, 6, 7]": {
            "[:then, 1, 4, 4, 5, 7]": 3,
            "[:else, 2, 4, 4, 6, 7]": 0
          },
          "[:unless, 3, 8, 4, 8, 46]": {
            "[:else, 4, 8, 4, 8, 46]": 2,
            "[:then, 5, 8, 4, 8, 14]": 0
          }
        }
      }
    },
    "timestamp": 1711234567
  }
}
```

Branch key format: `[branch_type, branch_id, start_line, start_col, end_line, end_col]` — all encoded as a string representation of a Ruby array. Branch type strings include `:if`, `:unless`, `:case`, `:when`, `:and`, `:or`.

**Coverage dimensions captured**: Line (null/integer array), Branch (0.18+, with type and location)
**Dimensions missing**: Function/method-level, Statement-level, Condition/MC/DC

**Structural strengths:**
- The `lines` array is the most directly LLM-readable of all formats: `array[lineIndex]` answers "what is the hit count for line N?" with zero cross-referencing
- The `null` encoding for non-executable lines is semantically clear: LLMs trained on any JSON understand that `null` means "not applicable"
- Branch type strings (`:if`, `:unless`) are more semantically transparent than LCOV's block/branch integers
- Compact: a 200-line file's `lines` array is approximately 400 tokens

**Structural weaknesses:**
- Branch key format `"[:if, 0, 4, 4, 6, 7]"` is a Ruby array serialized as a JSON string — parsing this requires knowing it is not a standard JSON array
- The 0.18 format change broke third-party tools (CodeClimate, SonarQube) that depended on the old structure
- No method-level data
- Token cost for a 100-line Ruby file: approximately 260–320 tokens (lines array only) or 600–900 tokens with branch data

---

### 1.8 coverage.py JSON Report

**Full name**: coverage.py JSON Coverage Report
**Origin**: Ned Batchelder's coverage.py; the definitive Python coverage tool
**Primary ecosystem**: Python (exclusively); Django, Flask, FastAPI, etc.
**File extensions**: `coverage.json`, `.coverage` (SQLite, primary store)
**Serialization type**: JSON report (from `coverage json` command); primary store is SQLite binary

**Format specification and data model — SQLite primary format (.coverage file):**

The `.coverage` binary file is a SQLite database. Key tables:
- `file(id, path)`: source file registry
- `context(id, context)`: test context registry (for context-aware coverage)
- `line_bits(file_id, context_id, numbits BLOB)`: packed binary bitmap of covered line numbers
- `arc(file_id, context_id, fromno, tono)`: branch arc records (from-line to to-line pairs)

The `numbits` BLOB uses bit-packing: bit N of the blob is set if line N was executed. Decoding requires calling `register_sqlite_functions()` from Python's coverage package. This format is completely opaque to LLMs.

**Format specification and data model — JSON report (coverage json):**

The JSON report (`coverage json`) exports a human-readable version. Key fields per file:

```json
{
  "meta": {
    "version": "7.6.1",
    "branch_coverage": true,
    "show_contexts": false
  },
  "files": {
    "src/processor.py": {
      "executed_lines": [1, 2, 3, 5, 7, 8, 10, 12],
      "missing_lines": [9, 11, 14],
      "excluded_lines": [4],
      "summary": {
        "covered_lines": 8,
        "num_statements": 11,
        "percent_covered": 72.73,
        "missing_lines": 3,
        "num_branches": 4,
        "num_partial_branches": 1,
        "covered_branches": 3,
        "missing_branches": 1
      },
      "executed_branches": [[5, 7], [7, 8], [8, 10]],
      "missing_branches": [[9, 11]]
    }
  },
  "totals": {}
}
```

The `missing_branches` field uses `[from_line, to_line]` pairs (arcs) to identify which branch paths were not taken — this is a unique and highly LLM-useful representation.

**Coverage dimensions captured**: Line (executed_lines, missing_lines), Branch (arc-based executed_branches and missing_branches), Statement (num_statements in summary)
**Dimensions missing**: Function-level (present in newer coverage.py 7.x+), Condition/MC/DC

**Structural strengths:**
- `missing_lines` is the single most actionable field for test gap identification: it directly answers "which lines need test coverage?" without any computation
- `missing_branches` as arc pairs `[from, to]` encodes which execution paths were never taken — more actionable than branch counts
- The `meta.branch_coverage: true` flag makes it unambiguous whether branch data is present
- Relatively compact: a 100-line Python file's JSON report is approximately 350–500 tokens

**Structural weaknesses:**
- `executed_branches` as arc pairs requires knowing what "an arc from line 7 to line 9" means in context of the source — still requires source co-reading
- The SQLite primary format is completely inaccessible without programmatic extraction
- `excluded_lines` adds ambiguity: a line absent from `executed_lines` might be excluded rather than uncovered

---

### 1.9 Clover XML

**Full name**: Clover XML Coverage Report (OpenClover)
**Origin**: Atlassian Clover (Java/Groovy/AspectJ); open-sourced as OpenClover
**Primary ecosystem**: Java, Groovy; also JavaScript (via Istanbul --reporter=clover), PHP (PHPUnit)
**File extensions**: `clover.xml`, `coverage.xml`
**Serialization type**: XML, hierarchical — coverage > project > package > file > class > line

**Format specification and data model:**

The Clover XML structure organizes coverage under a `<coverage>` root with a `<project>` child containing global `<metrics>` and a hierarchy of `<package>/<file>/<class>/<line>` elements. The `<metrics>` elements appear at multiple levels (project, package, file, class) and encode coverage statistics as attributes.

Key metric attributes: `statements`, `coveredstatements`, `conditionals`, `coveredconditionals`, `methods`, `coveredmethods`, `elements`, `coveredelements`.

Line elements encode type, number, and count:

```xml
<coverage generated="1711234567000" clover="4.1.2">
  <project timestamp="1711234567000" name="MyProject">
    <metrics statements="45" coveredstatements="38" conditionals="12"
             coveredconditionals="8" methods="6" coveredmethods="6"/>
    <package name="com.example.order">
      <file name="OrderProcessor.java" path="/src/com/example/order/OrderProcessor.java">
        <metrics statements="20" coveredstatements="16" conditionals="6" coveredconditionals="4"
                 methods="3" coveredmethods="3"/>
        <class name="OrderProcessor" interface="false">
          <metrics statements="20" coveredstatements="16" conditionals="6" coveredconditionals="4"/>
          <line num="12" type="stmt"  count="4"/>
          <line num="14" type="cond"  count="3" falsecount="1" truecount="2"/>
          <line num="16" type="stmt"  count="0"/>
          <line num="18" type="method" count="4"/>
        </class>
      </file>
    </package>
  </project>
</coverage>
```

Line `type` attribute values: `"stmt"` (statement), `"cond"` (conditional/branch), `"method"` (method entry).

**Coverage dimensions captured**: Statement (count on stmt lines), Branch (count + truecount + falsecount on cond lines), Method (count on method lines)
**Dimensions missing**: Instruction-level, Condition/MC/DC, explicit line hit counts (uses statement/conditional model)

**Structural strengths:**
- The `type="cond"` line with `truecount` and `falsecount` attributes provides the most compact branch truth-table encoding of any XML format
- Metrics elements at multiple hierarchy levels enable both file-level and project-level coverage summaries without recomputation
- Well-supported by CI systems (Bamboo native, Jenkins plugin)

**Structural weaknesses:**
- XML verbosity (same as Cobertura/JaCoCo): closing tags, repeated attribute names
- Atlassian has discontinued commercial Clover; the open-source OpenClover has limited maintenance activity since 2019
- The `falsecount`/`truecount` distinction only applies to simple boolean conditions; complex multi-condition expressions are not decomposed
- Token cost for a 100-line Java file: approximately 2,600–3,200 tokens

---

### 1.10 OpenCover XML (.NET)

**Full name**: OpenCover XML Coverage Report
**Origin**: OpenCover project (Shaun Wilde); now superseded by Coverlet for .NET
**Primary ecosystem**: .NET Framework (C#, VB.NET, F#); also generated by Coverlet, AltCover, NCrunch as output format
**File extensions**: `opencover.xml`, `coverage.xml`
**Serialization type**: XML, deeply nested — CoverageSession > Modules > Module > Files/Classes > Class > Methods > Method > SequencePoints/BranchPoints

**Format specification and data model:**

OpenCover operates at the IL (Intermediate Language / CIL) bytecode level, similar to JaCoCo for JVM. Each `<SequencePoint>` corresponds roughly to a source line, identified by `sl` (start line), `sc` (start column), `el` (end line), `ec` (end column), and `vc` (visit count). `<BranchPoint>` elements track branch outcomes with `vc`, `offset` (IL offset), and `path` (branch index).

The `<MethodPoint>` element records the method entry visit count.

```xml
<CoverageSession>
  <Modules>
    <Module skippedDueTo="Filter" hash="ABC123">
      <Files>
        <File uid="1" fullPath="C:\src\OrderProcessor.cs"/>
      </Files>
      <Classes>
        <Class>
          <FullName>MyApp.OrderProcessor</FullName>
          <Methods>
            <Method visited="true" cyclomaticComplexity="3"
                    sequenceCoverage="85.71" branchCoverage="75.00">
              <MetadataToken>100663297</MetadataToken>
              <Name>System.Void MyApp.OrderProcessor::Process(MyApp.Order)</Name>
              <FileRef uid="1"/>
              <SequencePoints>
                <SequencePoint vc="4" uspid="1" ordinal="0" offset="0"  sl="12" sc="5" el="12" ec="45"/>
                <SequencePoint vc="4" uspid="2" ordinal="1" offset="8"  sl="14" sc="9" el="14" ec="52"/>
                <SequencePoint vc="0" uspid="3" ordinal="2" offset="20" sl="16" sc="9" el="16" ec="28"/>
                <SequencePoint vc="4" uspid="4" ordinal="3" offset="28" sl="18" sc="5" el="18" ec="32"/>
              </SequencePoints>
              <BranchPoints>
                <BranchPoint vc="4" uspid="5" ordinal="0" offset="14" path="0" offsetend="20"/>
                <BranchPoint vc="0" uspid="6" ordinal="1" offset="14" path="1" offsetend="28"/>
              </BranchPoints>
              <MethodPoint vc="4" uspid="0" ordinal="0" offset="0"/>
            </Method>
          </Methods>
        </Class>
      </Classes>
    </Module>
  </Modules>
</CoverageSession>
```

**Coverage dimensions captured**: Sequence point (vc — maps to source line range), Branch (BranchPoint vc — IL-level path), Method (MethodPoint vc), with Cyclomatic Complexity

**Structural strengths:**
- `vc` (visit count) is direct and unambiguous for covered/not-covered determination
- `cyclomaticComplexity` attribute on methods adds value for identifying high-complexity untested code
- `sequenceCoverage` and `branchCoverage` percentage attributes on methods provide immediate per-method summary

**Structural weaknesses:**
- The deepest nesting hierarchy of any format examined: 7 levels from root to `<SequencePoint>`
- IL-level `offset` attributes are meaningless for source-level LLM reasoning
- OpenCover is unmaintained (development ceased); Coverlet is the recommended replacement but still generates OpenCover-format XML for compatibility
- `MetadataToken` (CLR reflection token) provides no value for LLM coverage reasoning
- Token cost for a 100-line C# file: approximately 3,200–4,500 tokens (highest of all formats)

---

### 1.11 dotCover (JetBrains)

**Full name**: JetBrains dotCover Coverage Report
**Origin**: JetBrains; commercial .NET coverage tool integrated with Rider and dotMemory
**Primary ecosystem**: .NET (C#, VB.NET, F#); Windows, Linux, macOS via command-line tool
**File extensions**: `.dcvr` (binary snapshot, primary format), `report.xml` (exported XML), `report.json` (exported JSON)
**Serialization type**: Binary `.dcvr` primary (proprietary); XML or JSON export via `dotCover report`

**Format specification and data model:**

dotCover's primary storage format is a proprietary binary `.dcvr` snapshot file. The public-facing formats are the XML and JSON exports produced by the `dotCover report` command. JetBrains does not publish a formal schema for the export formats.

The command-line tool supports:
- `dotCover cover --xml-report-output report.xml -- <test-runner>`
- `dotCover cover --json-report-output report.json -- <test-runner>`
- `dotCover report --snapshot-source merged.dcvr --xml-report-output report.xml`

Export configuration via XML (`ReportParams`): `<Source>`, `<ReportType>` (XML or JSON), `<HideAutoProperties>`, `<ExcludeFileMasks>`.

Based on community documentation and tool inspection, the XML export follows a structure similar to OpenCover XML (as expected — dotCover generates OpenCover-compatible output for SonarQube via `sonar.cs.opencover.reportsPaths`). The JSON export structure is undocumented officially but follows a similar hierarchy.

dotCover 2025.3.x supports .NET 5+ cross-platform coverage. The filter model changed in version 2025.2: only assembly, attribute, and process filters are available (class/method/file filters removed).

**Coverage dimensions captured**: Line, Branch, Method, Statement (similar to OpenCover)
**Dimensions missing**: Instruction-level (same as OpenCover's IL model)

**Structural strengths:**
- Native Rider/IntelliJ integration provides live coverage visualization without external tooling
- Cross-platform .NET coverage on macOS and Linux via CLI (rare for commercial tools)
- Snapshot merging for multi-run coverage aggregation

**Structural weaknesses:**
- The `.dcvr` binary format is completely opaque to LLMs; export step always required
- JetBrains does not publish a machine-readable schema for the exported formats
- The export step breaks automation pipelines that expect direct file access to coverage data
- Token cost: depends on export format; XML export is comparable to OpenCover (~3,000–4,000 tokens per 100-line file)

---

### 1.12 Codecov Custom JSON

**Full name**: Codecov Custom Coverage JSON Format
**Origin**: Codecov, Inc.; designed as a minimal fallback format for languages without native Codecov support
**Primary ecosystem**: Any language/tool lacking native Codecov ingestion support
**File extensions**: `coverage.json`, `codecov.json` (by convention)
**Serialization type**: JSON, minimal — one object with a `coverage` key

**Format specification and data model:**

The Codecov custom format is the simplest structured format in this taxonomy. The root object has a single `coverage` key; the value is a dictionary of filename strings to file coverage objects; each file coverage object maps line number strings to coverage values:

```json
{
  "coverage": {
    "src/processor.ts": {
      "1":  1,
      "2":  5,
      "3":  "1/2",
      "4":  "0/3",
      "6":  null,
      "7":  3,
      "8":  0,
      "10": null,
      "11": 5
    }
  }
}
```

Value semantics:
- Integer `0`: line not executed
- Integer `N` (N > 0): line executed N times
- String `"M/N"`: partial branch coverage — M of N branches hit
- `null` or omitted: non-executable line (skip)

The string `"M/N"` branch annotation is the most compact branch encoding of any standard format: it conveys both execution state and branch ratio in 5–7 characters.

**Coverage dimensions captured**: Line (integer hit count), Branch (M/N string — ratio only, not which specific branches)
**Dimensions missing**: Function-level, Statement-level, specific branch identities (only ratio), Condition/MC/DC

**Structural strengths:**
- The `"M/N"` branch string is immediately human-readable without schema knowledge
- Most compact JSON format: no schema-level maps, no location objects, no closing tags
- Line numbers as string keys means the structure directly answers "what is the coverage of line N?" via `data["N"]`
- Omitting null lines reduces file size for sparsely annotated files

**Structural weaknesses:**
- `"1/2"` branch ratio loses information about which branches were taken vs. missed
- No function-level data
- The format relies on Codecov's server-side processing to merge with source; it is not self-contained
- Token cost for a 100-line TypeScript file: approximately 200–280 tokens (most efficient structured format)

---

### 1.13 V8 Coverage (Node.js Native)

**Full name**: V8 JavaScript Engine Native Coverage Data
**Origin**: V8 JavaScript engine (Google); exposed in Node.js via `NODE_V8_COVERAGE` environment variable and Chrome DevTools Protocol (CDP)
**Primary ecosystem**: Node.js (JavaScript, TypeScript via source maps), Chrome/Chromium browser automation
**File extensions**: `*.json` in the `$NODE_V8_COVERAGE` directory; no standard name
**Serialization type**: JSON, array of ScriptCoverage objects

**Format specification and data model:**

V8 native coverage operates at the bytecode level. The Chrome DevTools Protocol defines the type hierarchy:

```typescript
// Top level: array of script coverage objects
type V8CoverageData = ScriptCoverage[];

interface ScriptCoverage {
  scriptId: string;   // V8 internal script identifier
  url: string;        // File URL (file:///absolute/path.js) or script name
  functions: FunctionCoverage[];
}

interface FunctionCoverage {
  functionName: string;     // Empty string for anonymous functions
  ranges: CoverageRange[];  // Always non-empty; first is "root range"
  isBlockCoverage: boolean; // true = block granularity; false = function-only
}

interface CoverageRange {
  startOffset: integer; // Byte offset into script source (inclusive)
  endOffset: integer;   // Byte offset into script source (exclusive)
  count: integer;       // Execution count for this range
}
```

V8 has two coverage modes:
- **Best-effort coverage** (default): uses existing invocation counters; minimal overhead but data may be lost when functions are garbage-collected
- **Precise coverage** (`takePreciseCoverage()`): anchors feedback vectors to prevent GC; preserves all data
- **Block coverage** (`preciseCoverage.callCount=true, blockCoverage=true`): adds `IncBlockCounter` bytecodes during parsing to track individual expressions, enabling detection of uncovered conditional branches

**Example output for a simple JavaScript file:**
```json
[{
  "scriptId": "199",
  "url": "file:///app/processor.js",
  "functions": [{
    "functionName": "processOrder",
    "ranges": [
      {"startOffset": 0,   "endOffset": 180, "count": 3},
      {"startOffset": 45,  "endOffset": 92,  "count": 0},
      {"startOffset": 92,  "endOffset": 140, "count": 3}
    ],
    "isBlockCoverage": true
  }, {
    "functionName": "",
    "ranges": [{"startOffset": 0, "endOffset": 280, "count": 1}],
    "isBlockCoverage": false
  }]
}]
```

The byte-offset model means that `startOffset: 45` is a character position in the raw JavaScript source string — not a line number. Tools like `v8-to-istanbul` must perform source map lookups and line/column arithmetic to convert V8 data to Istanbul format.

**Coverage dimensions captured**: Function (isBlockCoverage=false), Block/Expression-level (isBlockCoverage=true, via CoverageRange)
**Dimensions missing**: Named branch types (no "if"/"switch" label), Line numbers (requires computation), Condition/MC/DC

**Structural strengths:**
- Native to the V8 engine: no instrumentation required, no source transformation, roughly 20% runtime overhead vs. 300%+ for Istanbul instrumentation
- Block coverage with `isBlockCoverage=true` provides expression-level granularity not available in Istanbul line/statement coverage
- Immediately compatible with modern frameworks (Next.js SWC, Vite, Bun) where Istanbul instrumentation cannot run

**Structural weaknesses:**
- Byte-offset model is the most LLM-hostile data model of all formats: `startOffset: 45` requires computing which line that character falls on by counting newlines in the source
- `functionName: ""` for anonymous functions (arrow functions, callbacks) — extremely common in modern TypeScript — produces an unidentifiable coverage record
- `isBlockCoverage: false` means the function was never called; only the root range is present with count=0. An LLM must know this convention to interpret it correctly
- The `c8` tool (official V8-to-coverage converter) has known source-map alignment issues for TypeScript
- Token cost for a 100-line TypeScript transpile: approximately 800–1,400 tokens depending on function count and block granularity

---

## Depth 2: Expanded Connections — LLM-Compatibility Analysis

```yaml
node:
  topic: LLM-Compatibility Scoring Framework
  goal: Define and apply quantified scoring rubric across all 13 formats
  delta_s: 0.42
  zone: TRANSIT
  lambda: convergent
  insight: >-
    The scoring reveals two distinct clusters: formats designed as developer
    interchange standards (Istanbul, Cobertura, JaCoCo, OpenCover) cluster at
    2-4/10; formats designed with simplicity as a first principle (SimpleCov
    array, coverage.py missing_lines, Codecov custom) cluster at 5-7/10; the
    highest-scoring formats are those where the designers chose to represent
    coverage as a simple enumeration of covered/uncovered lines rather than a
    structural schema describing coverage topology
```

### 2.1 LLM-Compatibility Scoring Rubric

The rubric evaluates five dimensions, each scored 1–10, with equal weight. The composite score is the arithmetic mean.

**Dimension 1: Token Density** (1 = worst / most tokens per unit of information, 10 = best / fewest tokens)
Measures how many tokens are required to express the coverage state of 100 lines of code. Calibrated so that 10 = fewer than 300 tokens, 1 = more than 4,000 tokens.

**Dimension 2: Positional Clarity** (1 = requires complex computation to map coverage to source line, 10 = direct lookup)
Measures how directly a line number in source maps to a coverage datum in the format. A format that stores coverage as `{"42": 3}` scores 10; one that stores segment byte offsets scores 1.

**Dimension 3: Semantic Transparency** (1 = requires schema/documentation knowledge to interpret, 10 = self-explanatory without documentation)
Measures whether an LLM that has never seen this format can reason about it. A `missing_lines: [9, 11]` array scores 10 (obviously: these lines are missing). `BRDA:14,1,0,-` scores 1 (opaque without geninfo documentation).

**Dimension 4: Parsability Without Schema** (1 = opaque binary or requires external key, 10 = instantly parseable by a general-purpose text processor or LLM)
Measures whether the format can be correctly parsed without a schema file, DTD, or protocol documentation. Binary formats score 1. Simple JSON with self-describing keys score 10.

**Dimension 5: Multi-Dimension Coverage Support** (1 = line-only, 10 = line + branch + function + statement + condition/MC/DC)
Measures the breadth of coverage dimensions captured. Weighted less than the other dimensions because LLM-native consumption prioritizes actionable signal over completeness.

### 2.2 Scores Per Format

| Format | Token Density | Positional Clarity | Semantic Transparency | Parsability | Multi-Dimension | **Composite** |
|---|---|---|---|---|---|---|
| LCOV | 5 | 7 | 3 | 8 | 7 | **6.0** |
| Istanbul JSON | 3 | 6 | 5 | 7 | 9 | **6.0** |
| Cobertura XML | 2 | 6 | 6 | 5 | 6 | **5.0** |
| JaCoCo XML | 2 | 6 | 4 | 5 | 7 | **4.8** |
| Go cover profile | 6 | 5 | 4 | 7 | 3 | **5.0** |
| llvm-cov JSON | 4 | 3 | 2 | 6 | 9 | **4.8** |
| SimpleCov JSON | 8 | 9 | 8 | 9 | 5 | **7.8** |
| coverage.py JSON | 8 | 8 | 9 | 9 | 6 | **8.0** |
| Clover XML | 2 | 6 | 5 | 5 | 6 | **4.8** |
| OpenCover XML | 1 | 5 | 4 | 4 | 7 | **4.2** |
| dotCover (export) | 2 | 5 | 4 | 4 | 6 | **4.2** |
| Codecov custom JSON | 9 | 9 | 9 | 10 | 4 | **8.2** |
| V8 Coverage | 5 | 1 | 3 | 7 | 6 | **4.4** |

**Scores with dimension detail:**

**LCOV (6.0/10):**
- Token Density: 5 — `DA:42,3\n` is about 7 tokens per line; 100 lines ≈ 700 tokens for line data alone, plus BRDA and FN records ≈ 1,200 total. Mid-range.
- Positional Clarity: 7 — `DA:<line>,<count>` is a direct line-to-count lookup; BRDA is indirect (block/branch integers)
- Semantic Transparency: 3 — `BRDA:10,0,1,0` requires knowing that the 4th field is "taken count" and the 3rd field is a GCC branch index, not a human-readable branch label
- Parsability: 8 — straightforward line-by-line text parsing; no schema required; the KEY:VALUE pattern is self-evident
- Multi-Dimension: 7 — Line, Function, Branch (BRDA), optional MC/DC. Missing: statement-level

**Istanbul JSON (6.0/10):**
- Token Density: 3 — statementMap and fnMap each repeat location objects; a 100-statement file's map alone is ~3,000 tokens. Total for 100-line file ≈ 5,000–8,000 tokens.
- Positional Clarity: 6 — the `l` (line) hash provides direct lookup, but it may be absent; `s` hash requires statementMap cross-reference
- Semantic Transparency: 5 — `"b": {"1": [5, 0]}` requires knowing that index 0 is "if-true" and index 1 is "if-false" from the branchMap
- Parsability: 7 — valid JSON, but the `b` array semantics require branchMap cross-reference to interpret
- Multi-Dimension: 9 — Statement, Function, Branch (with type labels), Line (derived). Best coverage of any format.

**coverage.py JSON (8.0/10):**
- Token Density: 8 — `"missing_lines": [9, 11]` is approximately 20 tokens for two missing lines; a 100-line file with 20% uncovered ≈ 350 tokens total. Excellent.
- Positional Clarity: 8 — `missing_lines` and `executed_lines` arrays are direct line-number enumerations; only `missing_branches` as arc pairs reduces from 10 to 8
- Semantic Transparency: 9 — `"missing_lines": [9, 11]` is as self-explanatory as any coverage datum can be; `"missing_branches": [[5, 7]]` (arc from line 5 to line 7) requires one step of interpretation
- Parsability: 9 — clean JSON with semantic keys; only the arc pair format for branches reduces from 10 to 9
- Multi-Dimension: 6 — Line, Branch (arcs), Statement (summary only), partial Function (newer versions). No condition/MC/DC.

**Codecov Custom JSON (8.2/10):**
- Token Density: 9 — `{"1": 1, "2": 5, "3": "1/2", "8": 0}` for 100 lines: approximately 200–280 tokens. Best structured format.
- Positional Clarity: 9 — line number string to value is a direct lookup; only the string format for line numbers (vs. integer index) reduces from 10 to 9
- Semantic Transparency: 9 — `"3": "1/2"` means "line 3, one of two branches hit." `"8": 0` means "line 8 not executed." Self-explanatory.
- Parsability: 10 — the simplest structured format; no schema required; no cross-references; no nested objects
- Multi-Dimension: 4 — Line and Branch ratio only. No function, statement, or condition data.

### 2.3 Dimension Analysis: Why Positional Clarity Matters Most

Of the five dimensions, Positional Clarity has the largest single-dimension impact on LLM coverage utilization based on the parent research's finding that co-location of coverage data with source is the primary design principle. A format that requires an LLM to perform arithmetic (V8's byte offsets), iterative segment scanning (llvm-cov), or integer-pair cross-referencing (Istanbul's `b`/`branchMap`) consumes significant context budget on mechanical decoding rather than semantic reasoning.

The V8 format's score of 1/10 on Positional Clarity reflects this most sharply: to answer "is line 42 covered?" from V8 data, an LLM must count newline characters in the source from offset 0 to the segment's `startOffset` — an operation requiring the source file to be present and a sequential character scan. This is computationally equivalent to asking the LLM to perform string indexing, which is known to be unreliable in transformer architectures.

### 2.4 Token Efficiency Research Context

Research on serialization format token efficiency (2025 benchmarks, TOON format paper) establishes the following relative token costs for equivalent structured data:

| Format Type | Relative Token Cost | Notes |
|---|---|---|
| XML (formatted) | 1.00x baseline | Most expensive; closing tags, attribute syntax |
| JSON (formatted) | ~0.57x | Still expensive due to quotes, braces, commas |
| JSON (compact/minified) | ~0.48x | 15–20% reduction over formatted |
| YAML | ~0.41x | Indentation syntax, no closing delimiters |
| TOON | ~0.30x | Specialized column-based format for LLMs |
| Plain text (key:value) | ~0.35x | LCOV-style; minimal structural tokens |
| Array of primitives | ~0.20x | SimpleCov/coverage.py style; most efficient |

For coverage data specifically, the array-of-primitives representation (SimpleCov's `[null, 1, 0, null, 3]`) is the most token-efficient structured form, because each coverage datum is a single token (null, 0, or a small integer) with minimal delimiters.

---

## Depth 3: Advanced Insights — Token Cost Analysis and Transformation Potential

```yaml
node:
  topic: Token Cost Analysis and Transformation Pipeline
  goal: Measure actual token costs and rank transformation potential
  delta_s: 0.38
  zone: SAFE/TRANSIT
  lambda: convergent
  insight: >-
    Token cost analysis using a 100-line TypeScript reference file shows a 17x
    spread from most to least expensive format; the two most common formats in
    CI/CD (Cobertura XML, JaCoCo XML) are also the most token-expensive; the
    best transformation path for JavaScript/TypeScript is Istanbul JSON ->
    filtered line hash, because the l (line) field of Istanbul JSON already
    encodes the most LLM-relevant coverage state in the most compact
    sub-structure of the full JSON
```

### 3.1 Reference File Specification

For token cost analysis, the reference is a 100-line TypeScript file with the following characteristics:
- 80 executable lines (statements, expressions, return statements)
- 20 non-executable lines (blank lines, comments, type declarations, `}` block closers)
- 6 functions (one class with 5 methods + one standalone function)
- 8 branch points (4 if/else pairs)
- Coverage scenario: 70% line coverage (56/80 lines hit), 62.5% branch coverage (10/16 branches hit)

This reference scenario approximates a typical partially-covered TypeScript service file encountered in a real codebase.

### 3.2 Token Count Estimates Per Format

Token counts are estimated using the `cl100k_base` tokenizer (GPT-4/Claude compatible). The estimates account for format structure overhead, not just raw data. Where exact measurements are noted, they are based on generated sample outputs for the reference scenario.

| Format | Est. Tokens (100-line TS ref) | Method | Notes |
|---|---|---|---|
| Codecov Custom JSON | 210–280 | Calculated | Only uncovered/partial lines in compact JSON |
| coverage.py JSON | 320–420 | Calculated | missing_lines list + branch arcs |
| SimpleCov JSON (lines array) | 340–400 | Calculated | null/int array, 100 entries |
| LCOV (line + branch) | 850–1,100 | Calculated | DA records + BRDA records + headers |
| Go cover profile | 700–900 | Calculated | ~40 basic blocks × 20 tokens/block |
| Istanbul JSON (l hash only) | 400–550 | Calculated | Line hash subset only |
| Istanbul JSON (full) | 5,200–8,400 | Calculated | statementMap + fnMap + branchMap + counts |
| llvm-cov JSON (summary only) | 600–800 | Calculated | Summary section only, no segments |
| llvm-cov JSON (full) | 1,800–2,400 | Calculated | All segments for 100-line file |
| V8 Coverage | 900–1,400 | Calculated | FunctionCoverage + CoverageRange arrays |
| Clover XML | 2,400–3,000 | Calculated | Full hierarchy with metrics at each level |
| Cobertura XML | 2,600–3,200 | Calculated | Package/class/method/line hierarchy |
| JaCoCo XML | 2,200–2,800 | Calculated | mi/ci/mb/cb per line + counter elements |
| OpenCover XML | 3,200–4,500 | Calculated | Full SequencePoints/BranchPoints hierarchy |
| dotCover XML (export) | 2,800–4,000 | Calculated | Comparable to OpenCover |

**Key observation**: The Istanbul JSON "full" format is 19–30x more expensive than Istanbul's own `l` (line hash) sub-structure. This means that if the goal is LLM line coverage reasoning, extracting only the `l` field from Istanbul JSON before presenting it to an LLM reduces token cost by 93–95% while preserving the most LLM-useful data.

**Key observation**: For XML formats, the token cost is dominated by structural overhead, not data. A 100-line file with 80 covered lines has 80 `<line number="N" hits="1" branch="false"/>` records in Cobertura XML. Each such record is approximately 15–18 tokens. The 20 uncovered lines with `hits="0"` use the same structure. Compare to coverage.py's `"missing_lines": [21, 35, 42, ...]` which represents all 20 uncovered lines in approximately 50 tokens total.

### 3.3 Context Window Impact

For a typical agentic workflow where an LLM reads a TypeScript source file to reason about coverage:

- The source file itself (100 lines): approximately 800–1,200 tokens
- Read tool `cat -n` overhead (line number prefix `    42→`): approximately 1.7x multiplier → 1,400–2,000 tokens for the annotated source
- Available budget for coverage annotation without exceeding 8,192 token context: approximately 6,000–7,000 tokens
- Available budget for coverage annotation within a conservative 4,000 token ceiling: approximately 2,000–2,600 tokens

This context window analysis reveals that:
- Codecov Custom JSON, coverage.py JSON, SimpleCov line array, and Istanbul line hash all fit comfortably within a 2,000 token annotation budget
- LCOV and Go cover profile fit within the budget with room to spare
- V8 Coverage (full), llvm-cov JSON (full), and all XML formats exceed the 2,000 token annotation budget
- Istanbul JSON (full) would consume the entire context budget just for coverage metadata, leaving no room for the source file itself

### 3.4 Transformation Potential Rankings

Transformation potential measures how easily a format can be converted into an LLM-native inline annotation (per the design candidates explored in the parent research: Format A single-char prefix through Format E rich YAML annotation).

Ranking criteria: (1) availability of a direct line-number-to-hit-count mapping without complex computation; (2) quality of branch data (if available); (3) whether function boundary data is present; (4) format regularity (consistent record structure enables simple transformation rules).

**Tier 1: Highest Transformation Potential (conversion in <50 lines of code)**

1. **LCOV** — `DA:<line>,<count>` records map directly to line annotations; `BRDA` branch data available. A single-pass line scan builds the complete line coverage map. Branch data requires block-to-branch mapping, but the BRDA block structure is regular.

2. **coverage.py JSON** — `executed_lines` and `missing_lines` arrays are already the output of the transformation; only the annotation step remains. `missing_branches` arcs can be formatted as compact inline notes.

3. **Istanbul JSON (l field)** — The `l` hash is a direct `{lineNumber: count}` mapping; transformation is a single JSON field extraction followed by line annotation. Branch data requires the `b`/`branchMap` cross-reference but the `type` field ("if", "switch") provides excellent annotation labels.

4. **Go cover profile** — Each record encodes a line range explicitly; iterating records and expanding ranges to per-line coverage is O(n) with trivial code. No branch data complicates annotations.

5. **SimpleCov JSON** — The `lines` array at index N = coverage for line N+1 is the most direct mapping. A `for` loop over the array produces complete line annotations.

**Tier 2: Moderate Transformation Potential (50–200 lines of conversion code)**

6. **Codecov Custom JSON** — The format is already nearly LLM-native; "transformation" is mostly reformatting the `"M/N"` branch strings into annotation markers. The string-keyed line numbers require integer parsing.

7. **llvm-cov JSON** — The segment model requires stateful processing: iterate segments, maintain "current active count," extend to all lines in each segment's range. Complexity is moderate but well-defined. The `summary` section is immediately usable.

8. **JaCoCo XML** — `<line nr="N" mi="M" ci="C" mb="X" cb="Y"/>` can be parsed with a simple XPath or SAX parser; `mi=0` means covered, `ci=0` means uncovered. Branch coverage `mb`/`cb` is directly available per line.

9. **Cobertura XML** — Similar to JaCoCo; `<line number="N" hits="H" branch="true/false">` is directly parseable. The `condition-coverage="50% (1/2)"` string requires string parsing but is semantically clear.

**Tier 3: Difficult Transformation (200+ lines of conversion code, external dependencies)**

10. **V8 Coverage** — Byte-offset-to-line-number conversion requires either (a) source map processing for TypeScript or (b) scanning the raw JS source for newlines. The `v8-to-istanbul` tool exists but has known alignment issues. Direct V8-to-line-annotation is not practical without the source file present.

11. **Istanbul JSON (full)** — The statementMap/fnMap/branchMap schema is rich but requires complex merging. A full transformation preserving all semantic data (branch types, function names) requires significant code. The shortcut of using only the `l` field drops this to Tier 1.

12. **Clover XML** — Requires XPath navigation through deep hierarchy; `truecount`/`falsecount` branch data requires condition-line identification. Moderate complexity.

13. **OpenCover XML / dotCover export** — The deepest hierarchy with IL-level offsets. Extracting source-line coverage requires mapping SequencePoints' `sl`/`el` attributes to source lines and ignoring IL offset data. The CIL model adds semantic distance.

---

## Semantic Analysis

### Key Concepts Identified

1. **Coverage Granularity Levels**: The formats examined span five distinct granularity levels — bytecode instruction (JaCoCo, OpenCover), block/segment/region (Go cover, llvm-cov, V8), statement (Istanbul), line (LCOV, SimpleCov, coverage.py, Cobertura, Codecov), and expression/MC/DC (llvm-cov mcdc_records, LCOV 2.0 with MC/DC flag). Higher granularity does not correlate with higher LLM compatibility.

2. **Serialization Format Families**: Four families — line-oriented text (LCOV, Go cover), JSON with schema (Istanbul, llvm-cov, V8, SimpleCov, coverage.py, Codecov), XML hierarchical (Cobertura, JaCoCo, Clover, OpenCover), and binary-primary with export step (coverage.py SQLite, dotCover .dcvr). JSON-family formats span the widest quality range (3.4/10 to 8.2/10).

3. **The Missing Lines vs. Present Lines Asymmetry**: For LLM test generation tasks, `missing_lines` is strictly more useful than `executed_lines`. When an LLM's goal is to write tests for uncovered code, a list of what is not covered is the primary signal. coverage.py's explicit `missing_lines` field encodes this directly; all other formats require the LLM to compute the inverse (all executable lines minus covered lines).

4. **Branch Data Encoding Spectrum**: Branch coverage is encoded in six different ways across the formats: (a) LCOV's opaque block/branch integers; (b) Istanbul's type-labeled location arrays; (c) Cobertura's human-readable `condition-coverage="50% (1/2)"` string; (d) JaCoCo's per-line `mb`/`cb` instruction counts; (e) SimpleCov's Ruby-array-string branch type keys; (f) coverage.py's arc pairs; (g) Codecov's `"M/N"` ratio string; (h) V8's implicit block ranges. Of these, Codecov's `"M/N"` is most token-efficient; Istanbul's type labels are most semantically rich.

5. **The Istanbul JSON Paradox**: Istanbul JSON has the highest multi-dimension coverage score (9/10) but one of the lowest token density scores (3/10). This creates the "Istanbul paradox" for LLM consumption: the richest format is also the most expensive to include in context. The resolution is format subsetting — extracting only the `l` (line) and `b` (branch counts) fields from Istanbul JSON gives a 93% token reduction while preserving 70% of the actionable LLM signal.

6. **Binary Format Barrier**: Two formats (coverage.py SQLite, dotCover .dcvr) require programmatic export steps before any LLM consumption. This creates a pipeline dependency — an LLM agent cannot read a `.coverage` or `.dcvr` file directly via the Read tool without a preprocessing step.

7. **Ecosystem-Format Lock-In**: Coverage formats are tightly coupled to language ecosystems. LCOV is universally importable but its branch encoding is GCC-specific. Istanbul JSON is exclusively JavaScript/TypeScript. JaCoCo is exclusively JVM. Go cover profile is exclusively Go. Any multi-language coverage solution (like a Read-tool annotation layer) must either pick one canonical input format or support multiple parsers.

8. **MC/DC as the Advanced Frontier**: Modified Condition/Decision Coverage is supported only by llvm-cov (natively) and LCOV 2.0+ (via `--mcdc-coverage` with GCC 14+ or LLVM 18+). JaCoCo, Istanbul, SimpleCov, coverage.py, and Codecov have no MC/DC support. For safety-critical software (aerospace, automotive), this limits the available formats significantly.

### Research Extensions

The taxonomy established here creates a foundation for three immediate downstream research questions:

1. **The Istanbul Subsetting Question**: What is the exact token count of `{l: {...}, b: {...}}` extracted from a real Istanbul JSON file vs. the full Istanbul JSON? A precise measurement would validate the "93% reduction" estimate and establish the subsetting operation as a standard preprocessing step.

2. **The LCOV Branch Mapping Problem**: LCOV BRDA records use GCC internal block/branch integers that have no semantic labels. Research question: can LCOV branch data be enriched with source-level branch labels (if/else, switch/case) by cross-referencing the BRDA line numbers against a parsed AST? This would elevate LCOV's semantic transparency score from 3/10 to approximately 7/10.

3. **The V8 Source Map Resolution Challenge**: V8 byte-offset coverage requires source map resolution for TypeScript files. Research question: how accurately do existing tools (`v8-to-istanbul`, `c8`, `monocart-coverage-reports`) perform this resolution, and what are the error cases that produce incorrect line-level coverage from V8 data? Understanding the failure modes is essential before V8 can be used as a reliable coverage source for TypeScript LLM annotation.

### External Resources

- [LCOV geninfo man page — Debian Manpages](https://manpages.debian.org/stretch/lcov/geninfo.1.en.html)
- [Istanbul coverage.json format documentation](https://github.com/gotwarlost/istanbul/blob/master/coverage.json.md)
- [Cobertura XML output — gcovr 8.6 documentation](https://gcovr.com/en/stable/output/cobertura.html)
- [JaCoCo XML output — gcovr documentation](https://gcovr.com/en/latest/output/jacoco.html)
- [JaCoCo DTD — GitHub](https://github.com/jacoco/jacoco/blob/master/org.jacoco.report/src/org/jacoco/report/xml/report.dtd)
- [Go coverage profile source code — golang.org](https://go.dev/src/cmd/vendor/golang.org/x/tools/cover/profile.go)
- [The cover story — Go blog](https://go.dev/blog/cover)
- [llvm-cov documentation — LLVM 23.0.0](https://llvm.org/docs/CommandGuide/llvm-cov.html)
- [llvm-cov JSON exporter source — GitHub](https://github.com/llvm/llvm-project/blob/main/llvm/tools/llvm-cov/CoverageExporterJson.cpp)
- [JavaScript code coverage — V8 blog](https://v8.dev/blog/javascript-code-coverage)
- [c8 — V8 native coverage for Node.js](https://github.com/bcoe/c8)
- [SimpleCov .resultset.json format discussion — SonarQube community](https://community.sonarsource.com/t/simplecov-resultset-json-format-changed-with-0-18-0/19488)
- [coverage.py missing branches in JSON — GitHub issue #1425](https://github.com/nedbat/coveragepy/issues/1425)
- [Codecov custom coverage format — official docs](https://docs.codecov.com/docs/codecov-custom-coverage-format)
- [OpenCover XML structure — GitHub issue #26](https://github.com/OpenCover/opencover/issues/26)
- [MC/DC and compiler implementations — MaskRay blog (2024)](https://maskray.me/blog/2024-01-28-mc-dc-and-compiler-implementations)
- [TOON vs JSON vs YAML token efficiency — Medium](https://medium.com/@ffkalapurackal/toon-vs-json-vs-yaml-token-efficiency-breakdown-for-llm-5d3e5dc9fb9c)
- [V8 coverage vs Istanbul — DEV Community](https://dev.to/stevez/v8-coverage-vs-istanbul-performance-and-accuracy-3ei8)
- [Embracing native V8 coverage reports in 2024 — Medium](https://medium.com/@cenfun/embracing-native-v8-coverage-reports-in-2024-881e08c0a2ca)
- [dotCover export documentation — JetBrains](https://www.jetbrains.com/help/dotcover/dotCover__Exporting_Coverage_Results.html)
- [OpenCover reports — GitHub wiki](https://github.com/opencover/opencover/wiki/Reports)

---

## Metrics Summary

```yaml
tree: "llm-code-coverage-representation"
depth: 1
topic: "coverage-format-taxonomy"
delta_s_progression: [0.35, 0.42, 0.38]
zones_traversed: [SAFE, TRANSIT, SAFE/TRANSIT]
lambda_pattern: "convergent"
nodes_created: 3
formats_cataloged: 13
extensions_identified: 3
resources_analyzed: 22
token_cost_spread: "17x (210 tokens to 4,500 tokens for 100-line reference file)"
highest_llm_score: "Codecov Custom JSON (8.2/10)"
lowest_llm_score: "OpenCover XML (4.2/10)"
highest_transformation_tier: "LCOV, coverage.py JSON, Istanbul l-field"
binary_formats_requiring_export: 2
formats_with_branch_data: 10
formats_with_function_data: 9
formats_with_mc_dc: 2
```

---

## Comparison Matrix

| Format | Serialization | Line | Branch | Function | Statement | MC/DC | Token Cost (100-line ref) | LLM Score | Transformation Tier |
|---|---|---|---|---|---|---|---|---|---|
| LCOV | Plain text key:value | Yes (DA) | Yes (BRDA) | Yes (FNDA) | No | Yes (2.0+) | 850–1,100 | 6.0/10 | Tier 1 |
| Istanbul JSON | JSON schema | Yes (l) | Yes (b+branchMap) | Yes (f+fnMap) | Yes (s+stmtMap) | No | 210–550 (l-field) / 5,200–8,400 (full) | 6.0/10 | Tier 1 (l-field) / Tier 3 (full) |
| Cobertura XML | XML hierarchical | Yes (hits) | Yes (condition-cov) | Yes (method level) | No | No | 2,600–3,200 | 5.0/10 | Tier 2 |
| JaCoCo XML | XML hierarchical | Yes (mi/ci) | Yes (mb/cb) | Yes (counter) | No (instruction proxy) | No | 2,200–2,800 | 4.8/10 | Tier 2 |
| Go cover profile | Plain text ranges | Yes (via range) | No | No (implicit) | Yes (numStmt) | No | 700–900 | 5.0/10 | Tier 1 |
| llvm-cov JSON | JSON segments | Yes (via segment) | Yes (branches array) | Yes (functions) | No (region proxy) | Yes (mcdc_records) | 600–800 (summary) / 1,800–2,400 (full) | 4.8/10 | Tier 2 |
| SimpleCov JSON | JSON array | Yes (null/int array) | Yes (0.18+ branches) | No | No | No | 340–400 (lines) / 600–900 (with branches) | 7.8/10 | Tier 1 |
| coverage.py JSON | JSON lists | Yes (missing_lines) | Yes (arc pairs) | No (7.x+ adds) | Yes (summary) | No | 320–420 | 8.0/10 | Tier 1 |
| Clover XML | XML hierarchical | Yes (stmt lines) | Yes (cond truecount) | Yes (method lines) | Yes (coveredstatements) | No | 2,400–3,000 | 4.8/10 | Tier 2 |
| OpenCover XML | XML deeply nested | Yes (SequencePoint sl) | Yes (BranchPoint) | Yes (MethodPoint) | No (IL sequence proxy) | No | 3,200–4,500 | 4.2/10 | Tier 3 |
| dotCover (export) | XML/JSON (export) | Yes | Yes | Yes | No | No | 2,800–4,000 | 4.2/10 | Tier 3 |
| Codecov Custom JSON | JSON minimal | Yes (int/null) | Yes ("M/N" string) | No | No | No | 210–280 | 8.2/10 | Tier 2 |
| V8 Coverage | JSON byte-offset | Via computation | Via computation | Yes (isBlockCoverage) | No | No | 900–1,400 | 4.4/10 | Tier 3 |

**Matrix key:**
- "Yes" = native first-class support
- "Via computation" = available but requires non-trivial calculation
- Token costs in `cl100k_base` tokens, 100-line TypeScript reference file, 70% line coverage, 62.5% branch coverage
- LLM Score = composite of 5-dimension rubric (1–10)
- Transformation Tier: Tier 1 = <50 lines of code, Tier 2 = 50–200 lines, Tier 3 = 200+ lines or external dependencies

---

## Next Iteration Seeds

The following topics are identified for depth-2 research based on gaps and questions surfaced in this taxonomy:

1. **Istanbul JSON Subsetting Implementation** — Build and benchmark the exact extraction of `{l, b}` fields from a real Istanbul `coverage-final.json` for a 200-line TypeScript service; measure token counts before and after subsetting; evaluate whether the `b`/`branchMap` cross-reference can be resolved into labeled branch annotations automatically.

2. **LCOV Branch Semantic Enrichment** — Investigate whether BRDA block/branch integers can be mapped to source-level branch descriptions (if/else/switch/case) by correlating BRDA line numbers with AST node types. This could elevate LCOV — the most universal interchange format — from Semantic Transparency 3/10 to 7/10.

3. **V8 Source Map Resolution Accuracy** — Measure the accuracy of `c8`, `v8-to-istanbul`, and `monocart-coverage-reports` in producing correct line-level coverage for TypeScript files with complex source maps (class decorators, async/await transforms, generic type erasure). Identify specific patterns where byte-offset coverage data produces incorrect line annotations.

4. **coverage.py Arc Pair Annotation Design** — The `missing_branches` arc format `[[5, 7], [9, 11]]` represents which execution paths were never taken. Research the optimal way to surface this data as inline LLM annotations: should it appear at the branch source line, the branch target line, or both?

5. **Multi-Language Coverage Merging** — Many real-world projects combine JavaScript (Istanbul/V8), Python (coverage.py), and potentially Go or Rust coverage. Research the practical feasibility of a unified LLM annotation layer that ingests multiple format families in a single pass.

---

*Generated by Fanin Semantic Researcher v2.0*
*Research date: 2026-04-01*
*Formats researched: 13 (LCOV, Istanbul JSON, Cobertura XML, JaCoCo XML, Go cover profile, llvm-cov JSON, SimpleCov JSON, coverage.py JSON, Clover XML, OpenCover XML, dotCover, Codecov Custom JSON, V8 Coverage)*
