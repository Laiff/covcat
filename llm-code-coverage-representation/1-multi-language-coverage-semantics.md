# Research: Multi-Language Coverage Semantics and Unified Representation

```yaml
node:
  topic: Multi-Language Coverage Semantics
  goal: Design unified LLM-native coverage abstraction across 8 language ecosystems
  delta_s: 0.36
  zone: TRANSIT
  lambda: divergent
  insight: >-
    Coverage semantics diverge at three levels: the measurement unit
    (instruction vs. statement vs. line vs. region), the branch model (arc-based
    vs. CFG edge vs. boolean pair vs. region segment), and the async/concurrency
    model (state machine artifacts vs. fiber suspension points vs. goroutine
    interleaving). A viable unified abstraction must normalize across these
    three axes without collapsing the distinctions that matter for LLM
    reasoning. The minimal viable abstraction is a per-line hit count plus a
    per-line branch ratio, with language-specific extension fields for the rest.
```

## Overview

**Tree**: llm-code-coverage-representation
**Research Depth**: 1 / 3
**Processing Date**: 2026-04-01
**Source**: fanin/llm-code-coverage-representation/1-MEDIUM-07-multi-language-coverage-semantics.input
**Parent**: completed/trees/llm-code-coverage-representation/0-research-seed.md

---

## Executive Summary

Code coverage is not a single concept. Across the eight language ecosystems examined here — JavaScript/TypeScript (Istanbul/c8), Python (coverage.py), Go (go cover), Rust (llvm-cov/tarpaulin), Java (JaCoCo), C# (Coverlet/OpenCover), Ruby (SimpleCov), and Swift (llvm-cov/Xcode) — the fundamental measurement unit differs, the definition of a branch differs, the handling of uncoverable non-executable lines differs, and the semantics of async, concurrent, and metaprogrammed code differ substantially.

These differences are not superficial. They propagate into every decision about how coverage data can be represented inline in source code for LLM consumption. A format designed for Istanbul's statement-level instrumentation will misrepresent Go's block-level semantics. A format calibrated to coverage.py's arc model will not cleanly represent JaCoCo's bytecode instruction model. A format that uses a single `branch: 1/2` ratio works for simple if/else structures but is semantically ambiguous for Rust pattern match arms with guards, Java switch expressions, or Ruby's guard clauses.

This research produces three deliverables:

1. A systematic comparison of coverage semantics across all eight ecosystems, identifying both universal dimensions and language-specific edge cases.
2. A universal coverage abstraction design — a TypeScript interface hierarchy representing the language-agnostic core plus a typed extension mechanism for language-specific features.
3. Annotation considerations for each language: what coverage artifacts arise from language-specific constructs, and how they should appear in LLM-readable inline format.

The central finding is that a two-tier abstraction is necessary and sufficient: a **universal tier** covering line hit count and branch ratio (applicable to all eight languages), and a **language-specific tier** carrying the richer semantics that only some tools emit. The universal tier alone supports the annotation formats (A through E) described in the depth-0 research. The language-specific tier enables more precise annotation for tools that provide it.

---

## Section 1: Coverage Semantics by Language

```yaml
node:
  topic: Coverage Semantics by Language
  goal: Characterize coverage model for each of 8 ecosystems
  delta_s: 0.35
  zone: SAFE
  lambda: divergent
  insight: >-
    The eight ecosystems divide into three fundamental measurement philosophies:
    source-level statement instrumentation (Istanbul, coverage.py, SimpleCov),
    bytecode/IR instruction instrumentation (JaCoCo, Coverlet/OpenCover), and
    region/block-based source instrumentation (Go, Rust/llvm-cov,
    Swift/llvm-cov). Each philosophy has distinct implications for how coverage
    maps to visible source lines.
```

### 1.1 JavaScript/TypeScript — Istanbul and V8/c8

**Primary tools**: Istanbul (instrumentation-based), V8/c8 (engine-native), cargo of `@vitest/coverage-istanbul` or `@vitest/coverage-v8` in Vitest; Jest uses Istanbul by default via `babel-jest` or `ts-jest`.

**Coverage model**: Istanbul instruments at the **AST node level** using Esprima/Babel parsing. It counts four distinct dimensions independently:

- **Statements** (`s` map): individual executable AST nodes, keyed by integer IDs. Not aligned to lines.
- **Functions** (`f` map): function declarations and expressions, including arrow functions, async functions, generator functions, and class methods.
- **Branches** (`b` map): each conditional structure tracked as an array of counts, one per branch path. Branch types include `if`, `switch` (one entry per case), `ternary`, `logical` (`&&`, `||`, `??`), and `default-arg` (ES6 default parameters).
- **Lines** (`l` map): derived from statement data; the line is considered covered if any statement on that line was executed.

The `branchMap` in Istanbul's `coverage-final.json` provides the semantic meaning for each branch entry. For a ternary expression `x ? a : b` on line 10, the `branchMap` entry gives type `"cond-expr"` and two locations: the consequent and the alternate. This is semantically richer than a bare `1/2` ratio — the LLM can know which arm of the ternary was never taken.

**V8/c8 differences**: V8's native coverage operates at the bytecode block level within V8's JIT compiler, then converts to Istanbul-compatible format via `v8-to-istanbul`. Historically this produced inaccurate branch coverage — V8 reported 100% branch coverage in some cases due to how the JIT compiles implicit else branches. As of Vitest v3.2.0 (late 2024), AST-based remapping resolves most of these discrepancies, producing coverage reports equivalent to Istanbul's for TypeScript files.

**Async/await semantics**: Istanbul instruments the transpiled output from TypeScript/Babel. When async/await is compiled to generator-based state machines (targeting ES5), Istanbul may report extra synthetic branches corresponding to the generated switch inside the state machine. When targeting ES2017+ natively, the `async function` is instrumented as a single function entry with branches only at explicit `if/switch` points inside the body. Coverage.py's problem of spurious async arcs is less severe in Istanbul because Babel's transpilation explicitly marks synthetic code.

**TypeScript-specific considerations**:
- Type annotations, interfaces, and `declare` statements are non-executable and should be marked non-executable in any unified model.
- Overloaded function signatures (multiple `function foo():` declarations) produce zero-count instrumentation that tools correctly mark as non-executable.
- Decorators (`@Injectable()`, `@Component()`) are executable and should be tracked.
- `!` non-null assertions are not separate statements and do not contribute separately to coverage.

**Generator coverage**: Each `yield` expression is an Istanbul statement. The function is tracked separately; entering the generator once does not guarantee all `yield` points are reached. Istanbul correctly treats each `yield` as a statement with its own counter.

**Logical operators**: `&&`, `||`, and `??` create Istanbul `logical` branches, tracking whether both the short-circuit path and the non-short-circuit path were taken. This is the most frequently missed coverage by developers — `config?.value ?? defaultValue` creates two branches the developer may not think to test.

### 1.2 Python — coverage.py

**Primary tool**: coverage.py (current: 7.13.4, April 2026).

**Coverage model**: coverage.py operates at two levels depending on configuration:

- **Statement coverage** (default): tracks which executable statements ran. In Python, a "statement" maps approximately to a line, but with notable exceptions: multiline string expressions, continuation lines, comprehensions on a single line that contain multiple logical branches.
- **Branch coverage** (enabled with `--branch`): uses an **arc-based model**. An arc is a pair `(source_line, destination_line)` representing a control flow transition. The static analyzer (`AstArcAnalyzer`) pre-computes all possible arcs in the code. At runtime, coverage.py records which arcs were actually executed. A "partial branch" is a line from which some possible destination arcs were never taken.

**Branch arc examples**:
```python
# Line 10: if condition:  -> can go to line 11 (true) or line 14 (false)
# If only arc (10, 11) was observed, arc (10, 14) is reported as "missing branch"
```

The arc model makes coverage.py's branch semantics richer than a simple `taken/not-taken` boolean for each branch. It can detect that a `while` loop's exit condition was never false (the loop never terminated naturally), expressed as the arc from the `while` line to the line after the loop was never taken.

**Non-executable line classification**: Python's `# pragma: no cover` marks regions as explicitly excluded. Blank lines, comment lines, docstrings (as expression statements, which are technically executable but commonly excluded), `pass` statements, and continuation lines receive special treatment.

**Async/await limitations**: coverage.py has a documented bug with async functions and arc tracking. In async functions, the `AstArcAnalyzer` generates an arc to the line containing `async def`, which can cause spurious "didn't return from function" missing branch reports. The underlying issue is that Python's `async def` compiles to coroutine objects with internal state machines, and the arc analyzer does not fully model coroutine suspension points.

**Practical impact**: For `async def` functions that contain `await` expressions, coverage.py may report a missing arc even when all lines are executed. The `# pragma: no branch` annotation suppresses this. This is a known limitation as of coverage.py 7.x and is tracked in multiple open issues.

**Comprehension coverage**: Python comprehensions (`[x for x in items if condition]`) create implicit branches (the `if condition` filter). coverage.py models these as arcs, but the branch information is not always surfaced cleanly in the JSON report format. The SQLite `.coverage` file contains the full arc data; the JSON `coverage.json` report surface level omits comprehension sub-branches.

**Partial branch semantics**: `while True:` loops receive `# pragma: no branch` automatically in some versions because it's impossible for the loop to take the "exit" branch without an explicit `break`. This is a special case where coverage.py recognizes structurally uncoverable branches and suppresses the warning.

**Context-aware coverage** (coverage.py 5.0+): coverage.py can attribute each arc to a test context (`--contexts` flag), enabling test-level coverage attribution. This is orthogonal to the annotation model but relevant for multi-test coverage aggregation.

### 1.3 Go — go cover

**Primary tool**: `go test -coverprofile=coverage.out` (standard toolchain). Additional tools: `gocov`, `gocovmerge`.

**Coverage model**: Go's coverage profile uses a **basic block model** at the source level. The cover tool rewrites source code before compilation, inserting counter increment statements at the entry of each basic block. The profile records one entry per basic block:

```
github.com/user/pkg/utils.go:12.5,15.16 3 0
```

Fields: `<file>:<startLine>.<startCol>,<endLine>.<endCol> <numStatements> <hitCount>`

The `numStatements` field counts the number of Go statements in the block. A block is a sequence of statements that execute together with no branches within them — bounded by `{`, `}`, `if`, `for`, `switch`, `select`, `case`, `default`, `return`, `goto`, function boundaries.

**Three coverage modes**:
- `set`: Boolean. Counter is set to 1 on first execution. Does not count multiple executions. Cheapest.
- `count`: Integer. Counter increments on each execution. Distinguishes hot paths from cold paths.
- `atomic`: Integer with `sync/atomic` operations. Required for concurrent programs where goroutines may update counters simultaneously. Most expensive.

**Branch semantics**: Go's native profile format **does not have a branch concept**. There is no `BRDA`-equivalent in a Go profile. A branch statement (`if`, `switch`, `select`) results in multiple basic blocks — one for each arm — each with its own counter. Branch coverage is inferred by checking whether the blocks for each arm of a branch were executed, not by a direct branch encoding.

This is a critical distinction for the unified model: Go's "branch coverage" is reconstructed by analyzing which block combinations were and were not executed, not read from an explicit branch field. Tools like `gocov` perform this reconstruction and produce branch-like output, but the raw profile does not include it.

**Generics (Go 1.18+)**: Generic functions create separate instantiations. Each type-parameterized instantiation of a generic function is treated as a separate code path by the cover tool. If `func Map[T any](s []T, f func(T) T)` is called with `int` and `string`, two separate block counter sets exist. The profile file includes separate entries per instantiation only in Go 1.20+ whole-program coverage mode; the older `go test -coverprofile` may conflate instantiations.

**Error pattern coverage**: Go's idiomatic `if err != nil { return err }` pattern creates a basic block for the error-return arm. This is one of the most frequently uncovered blocks in Go programs — if no test exercises the error path, the entire error-handling block shows as uncovered. For LLM annotation purposes, these uncovered blocks deserve special attention because they represent testable defensive code.

**Go 1.20+ whole-program coverage**: The `runtime/coverage` package enables coverage collection for programs that don't use `os.Exit` or tests — long-running servers, integration tests. This changes the semantics because coverage data accumulates across the lifetime of a process, not just a single test run.

**No expression-level coverage**: Unlike Istanbul's `&&`/`||` branch tracking, Go's coverage model does not track individual short-circuit expressions. `a && b && c` in a single condition block is covered or uncovered as a unit — there is no way to know from the Go profile that `b` was always true and `c` was never evaluated.

### 1.4 Rust — llvm-cov and tarpaulin

**Primary tools**: `cargo-llvm-cov` (recommended), `cargo-tarpaulin` (legacy, Linux x86_64 only).

**Coverage model (llvm-cov)**: Rust uses LLVM's source-based instrumentation (`-C instrument-coverage`). The fundamental unit is the **coverage region** — a contiguous span of source code, defined by a start position (line, column) and end position. Multiple regions can exist on a single source line. Regions correspond to LLVM's internal representation of basic blocks in the MIR (Mid-level Intermediate Representation), mapped back to source coordinates.

Four hierarchical coverage metrics are tracked:
- **Function coverage**: was the function entered at least once?
- **Instantiation coverage**: for generic functions and macros, was each instantiation entered? A generic `fn transform<T>` called with `i32`, `f64`, and `String` produces three instantiations, each tracked separately.
- **Line coverage**: was at least one region on this line executed?
- **Region coverage**: was this specific source region executed? Most granular.

**Match arm semantics**: Rust's `match` expression produces one region per match arm. Each arm that matches the value increments its counter; arms that never match have zero count regions. This is the most semantically precise coverage of match expressions across all eight languages surveyed. An LLM can see exactly which arms of a match were never exercised.

Example: for
```rust
match status {
    Status::Ok => handle_ok(),
    Status::Err(e) => handle_err(e),
    Status::Partial(n) => handle_partial(n),
}
```
Three separate regions exist. If only `Ok` and `Err` cases occur in tests, the `Partial` arm shows a zero-count region.

**Guard clauses**: Match arms with `if` guards (`Status::Ok if value > threshold =>`) create additional regions for the guard condition itself. The guard region and the arm body region are separate.

**Short-circuit operators**: `a && b` and `a || b` in Rust create multiple regions (one for `a`'s evaluation path, one for `b`'s evaluation path). This is equivalent to Istanbul's logical branch tracking.

**Macro expansion**: Rust macros expand at compile time and produce code that may or may not be visible at the source level. `llvm-cov` tracks coverage of expanded macro bodies when source mapping is available. `vec![]`, `println!()`, and user-defined procedural macros may show unexpected region counts.

**tarpaulin differences**: tarpaulin uses ptrace-based instrumentation (Linux x86_64 only). Its coverage model is closer to line-level coverage with less granularity than llvm-cov's region model. tarpaulin does not track match arm coverage separately — only whether the match expression line was executed. For LLM annotation purposes, llvm-cov output is significantly more informative for Rust code.

**Branch coverage in llvm-cov**: Branch coverage is optional and currently requires nightly Rust. When enabled, it adds a separate branch counter for each conditional decision point, independent of the region model. This can produce double-counting: an `if` expression produces both a region split and a branch entry.

**async/await in Rust**: Rust's async functions compile to state machines (similar to C#). Each `await` point is a state machine transition. llvm-cov instruments at the MIR level, which means it sees the desugared state machine. Coverage of async code may show regions for the internal `poll` dispatch logic that are not visible at the source level. This is largely handled correctly in recent rustc/llvm-cov versions, but edge cases persist for complex `async` lifetimes with multiple `await` points in loops.

### 1.5 Java — JaCoCo

**Primary tool**: JaCoCo (Java Code Coverage). Standard in Maven/Gradle; used by IntelliJ, SonarQube, Codecov, and most Java CI pipelines.

**Coverage model**: JaCoCo instruments Java bytecode, either at load-time (Java agent) or offline (class file transformation). The fundamental unit is the **Java bytecode instruction** — a single JVM opcode. This is the most fine-grained coverage measurement possible for JVM code.

JaCoCo tracks five counter types per reporting level:
- **Instructions (C0)**: count of individual JVM bytecode instructions executed. Independent of source formatting; always available even without debug information.
- **Branches (C1)**: count of bytecode-level branches. JaCoCo considers `if`, `switch`, and exception handler targets as branches. Exception handling edges are **not** counted as branches for coverage purposes — this is an explicit design decision.
- **Lines**: source-level derived from instruction coverage; requires debug information. A line is "covered" if at least one instruction on that line was executed, "partially covered" (yellow) if some instructions on that line were executed but not all.
- **Methods**: a method is considered executed if at least one instruction was executed.
- **Classes**: a class is considered executed if at least one method was executed.

**Bytecode artifacts — synthetic code**: Java's compiler generates synthetic bytecode for certain constructs that have no direct source-level representation. These include:
- Switch expressions (Java 14+): the compiler generates multiple `tableswitch` or `lookupswitch` instructions; coverage shows at the instruction level, not the expression level.
- Lambda expressions and method references: compiled as invokedynamic instructions plus synthetic bridge methods. JaCoCo instruments the lambda body but the `invokedynamic` dispatch is synthetic.
- String switch statements: compiled as two separate switch bytecode sequences (a hashCode comparison followed by a string equality switch); JaCoCo shows both as branches.

**Lambda and stream coverage**: Lambda bodies (`x -> x * 2`, `() -> result`) are tracked by JaCoCo. If a stream pipeline's lambda is never called, JaCoCo reports zero instruction coverage for that lambda body. This can produce surprising partial-branch reports on stream expressions: `list.stream().filter(x -> x > 0).count()` — if `filter` is called on an empty list, the lambda body never executes, producing a zero-instruction count.

**Java 21 features**: Sealed classes with `when` guards in pattern matching (`case Foo f when f.isValid()`) produce additional branch nodes. Record patterns (`case Point(int x, int y)`) expand to accessor calls that are instrumented independently.

**JaCoCo's `mi`/`ci`/`mb`/`cb` line encoding**: As documented in the depth-0 research, JaCoCo XML lines encode `mi` (missed instructions), `ci` (covered instructions), `mb` (missed branches), `cb` (covered branches) per line. The key insight for unified abstraction: `mi + ci = total instructions on that line`, and `mb + cb = total branches on that line`. A line where `mi > 0 && ci > 0` is partially covered at the instruction level — some instructions on that line were not reached.

**LLM annotation implication**: JaCoCo's partial-instruction coverage on a single line is a concept absent from most other languages' coverage models. In Istanbul, a statement is fully covered or not. In Go, a block is covered or not. In JaCoCo, individual instructions within a line can be in different coverage states. This should be represented in the unified model as a `partialInstructions` flag on a line coverage entry.

### 1.6 C# — Coverlet and OpenCover

**Primary tool (modern)**: Coverlet (cross-platform, actively maintained, part of .NET Foundation). OpenCover is Windows-only and no longer actively maintained as of 2024.

**Coverage model (Coverlet)**: Coverlet supports line, branch, and method coverage. Like JaCoCo, it operates on compiled binaries (IL bytecode for .NET), using the .NET profiler API or static IL rewriting. Output formats include JSON (native Coverlet), Cobertura XML, OpenCover XML, and LCOV.

**Sequence points vs. lines**: Coverlet's internal model uses **sequence points** — debug information breakpoints embedded by the C# compiler in the PDB file. A sequence point corresponds to a specific location in source code and a range of IL instructions. This is semantically equivalent to JaCoCo's instruction model but expressed through the PDB debug symbol file rather than bytecode annotations.

**Branch semantics**: Coverlet tracks branches as pairs of sequence points: the branch instruction IL location and its two possible targets. Each branch is a boolean: was the true path taken? Was the false path taken? This produces a `branchCoverage` field per file in Coverlet's JSON output, expressed as counts of `visitedBranchPoints` vs. `totalBranchPoints`.

**async/await state machine artifacts**: C#'s async/await compiles to a state machine class — the same architectural pattern as JavaScript's async/await transpilation but more pervasive. The compiler generates a `MoveNext()` method containing a large `switch` on the state machine's current state. This generated code is visible to Coverlet and creates synthetic branch points and sequence points.

Coverlet addresses this with automatic exclusion attributes: methods decorated with `[CompilerGenerated]` can be excluded. In practice, the async state machine dispatcher is marked `[CompilerGenerated]`, and Coverlet excludes it by default since version 3.x. However, the async method's actual body code (the code inside the `async` function before any `await`) is still instrumented correctly.

**LINQ coverage**: C#'s LINQ queries are syntactic sugar for chained method calls with lambda bodies. Each lambda in a LINQ chain is a separate method with its own sequence points. If a LINQ query's `Where` predicate is called with zero matching elements, the lambda body executes for each element but may never take the "return false" path — this produces partial branch coverage.

**null coalescing and null-conditional operators**: `x?.Property` and `x ?? defaultValue` create branches. The null-check branch (is `x` null?) is tracked. If tests only ever pass non-null values, the null-case path is uncovered.

**Coverlet vs. OpenCover**:
- OpenCover predates .NET Core and uses Windows-only profiler APIs. Its XML output uses a `SequencePoint` model with `vc` (visit count), `sl`/`el` (start/end line), `sc`/`ec` (start/end column), and `bec`/`bev` (branch endpoint count/visits).
- Coverlet is the modern successor, supporting all platforms. Its JSON format is simpler and more LLM-friendly than OpenCover's XML.

### 1.7 Ruby — SimpleCov

**Primary tool**: SimpleCov (wraps Ruby's built-in `Coverage` module).

**Coverage model**: SimpleCov uses Ruby's native `Coverage.start` API, which provides two modes:
- **Lines coverage** (default through Ruby 2.4): for each file, an array of integers where index corresponds to line number (1-indexed), value is the hit count, and `nil` means non-executable.
- **Branch coverage** (available Ruby 2.5+, SimpleCov 0.18.0+): separately enabled with `SimpleCov.enable_coverage :branch`.
- **Oneshot coverage** (Ruby 2.6+): boolean per line, faster than counting.

**Branch model**: Ruby's branch coverage tracks whether specific branch paths were taken in conditional constructs. Tracked branch types include: `if`, `unless`, `while`, `until`, `case`/`when`, `rescue`/`else`, method definitions with default arguments, ternary operators, and boolean short-circuit operators (`&&`, `||`, safe navigation `&.`).

The branch data structure in Ruby's `Coverage.result` for branch mode is:
```ruby
{"/path/file.rb" => {
  :branches => {
    [:if, 0, 10, 4, 14, 5] => {  # [type, id, start_line, start_col, end_line, end_col]
      [:then, 1, 11, 6, 12, 7] => 3,   # 3 times through then-branch
      [:else, 2, 13, 6, 14, 5] => 0    # else-branch never taken
    }
  }
}}
```

This is a direct structural equivalent to Istanbul's `branchMap` — both provide named branch paths with individual counts.

**SimpleCov 0.18.0+ resultset.json**: The newer branch coverage data appears in `.resultset.json` (not the simpler `coverage.json`). The `.resultset.json` format includes both line coverage arrays and branch coverage hashes per file.

**Guard clause coverage**: Ruby's guard clauses (`return if condition`) produce a branch for the condition. If tests never trigger the guard, the return path shows uncovered branch. SimpleCov's Undercover gem specifically highlights these uncovered guard clause branches in PR reviews.

**Eval method coverage**: SimpleCov can optionally track coverage inside `eval`-executed strings. This is rare in practice but relevant for metaprogramming-heavy code.

**Oneshot lines mode**: Introduced in Ruby 2.6, oneshot mode records whether a line was executed at least once (boolean) rather than counting. This is faster but provides less information than count mode. SimpleCov defaults to full count mode.

**No region-level coverage**: Unlike Rust's llvm-cov, Ruby's coverage does not track sub-line regions. An expression like `a = b || c` does not produce separate entries for `b`'s evaluation path and `c`'s evaluation path — only a line-level hit count.

### 1.8 Swift — llvm-cov via Xcode

**Primary tool**: LLVM-based coverage via Xcode's `xccov` / `llvm-cov`. Instrumented during compilation with `-profile-generate -profile-coverage-mapping`.

**Coverage model**: Swift uses LLVM's source-based instrumentation — the same underlying technology as Rust's `cargo-llvm-cov`. The data pipeline: compile with instrumentation -> run tests -> generate `.profraw` files -> `llvm-profdata merge` -> `.profdata` -> `llvm-cov report/show/export`.

**Three coverage levels in llvm-cov for Swift**:
- **Function coverage**: was the function body entered at all?
- **Line coverage**: was at least one region on this line executed?
- **Region coverage**: was this specific source region executed? (Most granular.)

**Critical limitation — no branch coverage**: A confirmed open issue in the Swift compiler (github.com/swiftlang/swift/issues/81730) documents that Swift does **not support generating branch coverage** data. `llvm-cov` reports 0% branch coverage for all Swift files. This is a fundamental limitation: pattern matching (`switch`/`case`), if/else, guard statements, and optional chaining cannot be analyzed for branch completeness through the standard toolchain.

**Implication for unified model**: Swift's coverage is region-based, not branch-based. The unified abstraction must handle the case where `branchData` is absent (Swift, Go in some modes) with a consistent null/absent representation rather than assuming all tools provide branch data.

**Xcode's `.xcresult` format**: Xcode stores coverage results in a binary `.xcresult` bundle. The `xccov` command-line tool extracts this to JSON. The JSON format includes function-level coverage and line-level coverage but not the raw region segments. For LLM purposes, the `xccov archive --export-package` command or `xcrun llvm-cov export` is needed to get region-level data.

**async/concurrency coverage**: Swift 6 introduces strict concurrency with actors and `async/await`. The coverage instrumentation operates at the MIR/IR level after async desugaring. Coverage of `async func` bodies is generally accurate for the lines within the body, but concurrent execution on different threads/tasks may produce coverage data that is collected via async-safe mechanisms. The DataDog `swift-code-coverage` library explicitly documents that `start`/`stop` methods for coverage collection are not thread-safe, indicating that concurrent coverage collection requires care.

**Pattern matching coverage**: Swift's `switch` expressions with value bindings (`case .loading(let progress)`) produce regions for each case arm. Since branch coverage is unsupported, there is no explicit branch data for these arms — only whether the arm's region was executed (region coverage). This means the unified model must distinguish between "no branches took path X" (explicit zero-count branch) vs. "region X was not executed" (zero-count region without branch semantics).

---

## Section 2: Universal vs. Language-Specific Dimensions

```yaml
node:
  topic: Universal vs. Language-Specific Dimensions
  goal: Identify what is common across all 8 languages and what is unique
  delta_s: 0.38
  zone: TRANSIT
  lambda: divergent
  insight: >-
    Three dimensions are universal: executable/non-executable line
    classification, per-line hit count (0 = uncovered), and branch presence
    flag. Four dimensions are language-specific: branch directionality (which
    arm was not taken), instruction-vs-statement partial coverage,
    region-vs-line granularity, and async/metaprogramming artifact suppression.
    The universal dimensions are sufficient for annotation Formats A-D;
    language-specific dimensions enable Format E and richer variants.
```

### 2.1 Universal Dimensions (All 8 Languages)

The following dimensions are computable from all eight coverage formats:

**Dimension 1: Executable vs. Non-Executable Line**

Every coverage format distinguishes between executable and non-executable lines, though the terminology varies:
- Istanbul: lines not in the `l` (line) map are non-executable
- coverage.py: lines with `null` in the line array (after conversion to JSON)
- Go: lines not covered by any basic block range
- Rust/llvm-cov: lines in no coverage region
- JaCoCo: lines with no `<line nr="...">` entry in the XML
- Coverlet: lines with no sequence point
- SimpleCov: `null` in the coverage array
- Swift/llvm-cov: lines in no coverage region

The unified model must carry an `isExecutable: boolean` flag per line.

**Dimension 2: Per-Line Hit Count**

Every format provides, or can derive, a per-line execution count:
- 0 = not executed (uncovered)
- Positive integer = execution count
- This maps to the `hitCount: number` field in the depth-0 `LineCoverage` interface.

Go's `set` mode only provides boolean coverage; the hit count is 1 for covered, 0 for uncovered. The unified model should represent this as `hitCount: 0 | 1` in set mode, but the interface accepts any non-negative integer.

**Dimension 3: Branch Presence Flag**

Every format can indicate whether a given line or region contains a branch construct, even if branch details are absent:
- Istanbul: lines where `branchMap` has an entry
- coverage.py: lines that are `src` nodes in the arc graph
- Go: basic blocks that are branch targets vs. branch sources
- Rust/llvm-cov: lines where region count changes (region boundaries = potential branches)
- JaCoCo: lines where `mb + cb > 0`
- Coverlet: lines with `branchPoint` entries
- SimpleCov: lines in the `.resultset.json` `branches` hash
- Swift/llvm-cov: lines with multiple regions

The unified model should carry a `hasBranches: boolean` flag, distinct from the branch coverage details.

**Dimension 4: Branch Ratio (Derived)**

When branch data is available, the ratio `coveredBranches / totalBranches` is universally computable. This is the `[B:x/y]` notation in Format B.

Languages/modes without branch data (Go's profile, Swift, Go coverage in `set` mode without reconstruction) must provide `branchData: null` in the unified model. The absence of branch data is semantically distinct from 0/0 branches (no branches on the line).

**Dimension 5: Function Entry Coverage**

All formats can identify function entry lines and their hit counts:
- Istanbul: `fnMap` gives function declaration lines and the `f` counter gives hit counts
- coverage.py: function definitions are executable statements with their own line coverage
- Go: the first basic block in each function
- Rust/llvm-cov: function coverage is a first-class metric
- JaCoCo: method coverage is explicit
- Coverlet: method coverage is tracked
- SimpleCov: function definitions are lines with hit counts; SimpleCov does not separately track function-level coverage
- Swift: function coverage is a first-class metric

The unified model should carry an optional `functionEntry` annotation on lines that start a function definition.

### 2.2 Language-Specific Dimensions

The following dimensions are available in some languages but not others:

| Dimension | Istanbul | coverage.py | Go | Rust | JaCoCo | Coverlet | SimpleCov | Swift |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Branch direction (which arm missed) | Yes | Yes | Reconstructed | Yes | Partial | Yes | Yes | No |
| Instruction-level partial coverage | No | No | No | No | Yes | Yes | No | No |
| Region-level (sub-line) coverage | No | No | No | Yes | No | No | No | Yes |
| Short-circuit operator branch | Yes | No | No | Yes | Partial | Partial | Partial | No |
| Async artifact suppression | Partial | Needs pragma | N/A | Partial | Auto | Auto | N/A | Limited |
| Generic instantiation coverage | No | N/A | Go 1.20+ | Yes | N/A | N/A | N/A | Yes |
| Macro/metaprogramming coverage | No | N/A | N/A | Yes | Synthetic | N/A | Eval optional | N/A |
| Test context attribution | Via Istanbul map | Yes (5.0+) | No | No | Via Jacoco contexts | No | Partial | No |

**Branch direction** (which specific arm was not taken) is the most semantically valuable language-specific dimension for LLM annotation. Istanbul's `branchMap`, coverage.py's arc model, JaCoCo's `mb/cb`, Coverlet's branch points, and SimpleCov's branch hash all provide named or structured directional branch data. Go and Swift do not.

**Instruction-level partial coverage** is unique to JaCoCo and Coverlet. A Java line like `new ArrayList<>(Arrays.asList(x, y, z))` could have some inner instructions covered (the `Arrays.asList` call) and some not (the `ArrayList` constructor's branches). JaCoCo surfaces this; no other tool does.

**Region-level coverage** is unique to Rust (llvm-cov) and Swift (llvm-cov). The depth-0 `FileCoverage` interface's `lines: Map<number, LineCoverage>` does not capture sub-line region data. The extension mechanism must accommodate this.

---

## Section 3: Unified Abstraction Design

```yaml
node:
  topic: Unified Abstraction Design
  goal: Define language-agnostic TypeScript interfaces with extension mechanism
  delta_s: 0.37
  zone: TRANSIT
  lambda: divergent
  insight: >-
    The abstraction must be a two-tier hierarchy: a universal Core layer
    sufficient for all annotation formats (Formats A-E from depth-0), and a
    language-specific Extension layer that attaches typed optional data without
    polluting the core. The Extension layer uses a discriminated union keyed by
    language identifier. Core and Extension are independently typed and
    independently nullable.
```

### 3.1 Universal Core Layer

The universal core covers the five dimensions that every language can provide.

```typescript
// ============================================================
// Universal Core Coverage Model
// Language-agnostic; applicable to all 8 tool ecosystems
// ============================================================

/**
 * Coverage status for a single source line.
 * This core interface is populated by every language adapter.
 * Language-specific extension data lives in the `ext` field.
 */
export interface LineCoverage {
  /** 1-indexed line number in the source file */
  lineNumber: number;

  /**
   * Number of times this line was executed during the test run.
   * 0 = not executed (uncovered)
   * Positive integer = execution count
   * NOTE: Go 'set' mode yields only 0 or 1, not actual counts.
   */
  hitCount: number;

  /**
   * Whether this line contains executable code.
   * false for: blank lines, comments, closing braces,
   *            type declarations (TypeScript), docstrings (Python),
   *            end/do/begin keywords (Ruby, Go), import statements
   *            that are purely hoisted (varies by language).
   * When false, hitCount should be 0 and branchData should be null.
   */
  isExecutable: boolean;

  /**
   * Whether this line contains a branch construct.
   * true if the line has any conditional branching point.
   * This is independent of whether branch details are available.
   * A line can have hasBranches=true but branchData=null (e.g., Swift,
   * Go when branch reconstruction is not performed).
   */
  hasBranches: boolean;

  /**
   * Branch coverage data for this line.
   * null when: (a) no branches on line, (b) tool does not provide branch data.
   * Distinguishing (a) from (b) requires hasBranches.
   * hasBranches=false && branchData=null -> no branches
   * hasBranches=true  && branchData=null -> branches present but data unavailable
   * hasBranches=true  && branchData != null -> full branch data available
   */
  branchData: BranchData | null;

  /**
   * Function entry annotation.
   * Present only on lines that are the declaration line of a function/method.
   * Captures function-level coverage independently of the line.
   */
  functionEntry: FunctionEntry | null;

  /**
   * Language-specific extension data.
   * Typed via discriminated union; null when not applicable.
   */
  ext: LanguageExtension | null;
}

/** Branch coverage data for a line. */
export interface BranchData {
  /**
   * Total number of branches on this line.
   * For Istanbul: count of entries in branchMap for this line.
   * For JaCoCo: mb + cb.
   * For Go: reconstructed from block adjacency.
   * For coverage.py: count of possible arcs from this line.
   */
  totalBranches: number;

  /** Number of branches that were taken at least once. */
  coveredBranches: number;

  /**
   * Textual description of specific branch paths that were not covered.
   * Optional: available when the tool provides named/directional branch data.
   * Examples:
   *   - Istanbul: "else branch never taken"
   *   - coverage.py: "exit to line 25 never taken"
   *   - JaCoCo: "false branch of instanceof check never taken"
   *   - SimpleCov: "else branch (lines 15-17) never taken"
   * null when the tool only provides counts, not direction (Go reconstruction,
   * some JaCoCo modes without source mapping).
   */
  uncoveredBranchDescriptions: string[] | null;
}

/** Function entry coverage data. */
export interface FunctionEntry {
  /** The name of the function or method (may be anonymous). */
  functionName: string | null;

  /**
   * Number of times the function was called.
   * 0 = function never called (entire function is effectively uncovered).
   */
  hitCount: number;

  /**
   * Whether this is a generated/synthetic function entry.
   * true for: TypeScript async state machines, Java lambda bridge methods,
   *           C# compiler-generated MoveNext(), Ruby eval'd functions.
   * When true, LLM annotation should suppress this entry.
   */
  isSynthetic: boolean;
}

/** File-level coverage aggregate. */
export interface FileCoverage {
  /** Absolute path to the source file. */
  filePath: string;

  /**
   * Hash of the source file content at time coverage was collected.
   * Used for staleness detection. SHA-256 or MD5 depending on tool.
   */
  sourceHash: string | null;

  /**
   * Timestamp when the coverage data was collected (Unix epoch ms).
   * null if the tool does not record timestamps.
   */
  collectedAt: number | null;

  /**
   * The coverage tool and language that produced this data.
   * Determines which LanguageExtension variants are valid.
   */
  source: CoverageSource;

  /** Per-line coverage data, keyed by 1-indexed line number. */
  lines: Map<number, LineCoverage>;

  /** File-level summary statistics. */
  summary: FileSummary;
}

export interface FileSummary {
  linesTotal: number;
  linesCovered: number;
  branchesTotal: number;
  branchesCovered: number;
  functionsTotal: number;
  functionsCovered: number;
  /** Percentage covered. Precomputed for efficiency. */
  lineCoveragePercent: number;
  branchCoveragePercent: number | null;  // null when branch data unavailable
  functionCoveragePercent: number;
}

export interface CoverageSource {
  language: Language;
  tool: CoverageTool;
  /** Tool version string, e.g., "7.6.1" or "v0.8.19" */
  toolVersion: string | null;
}

export type Language =
  | 'javascript'
  | 'typescript'
  | 'python'
  | 'go'
  | 'rust'
  | 'java'
  | 'kotlin'
  | 'scala'
  | 'csharp'
  | 'ruby'
  | 'swift'
  | 'unknown';

export type CoverageTool =
  | 'istanbul'        // JS/TS: Istanbul via Jest/nyc
  | 'v8'             // JS/TS: V8 native or c8
  | 'coverage-py'    // Python: coverage.py
  | 'go-cover'       // Go: go test -coverprofile
  | 'llvm-cov'       // Rust, Swift: cargo-llvm-cov, Xcode
  | 'tarpaulin'      // Rust: cargo-tarpaulin
  | 'jacoco'         // Java/JVM: JaCoCo
  | 'coverlet'       // C#: Coverlet
  | 'opencover'      // C#: OpenCover (legacy)
  | 'simplecov'      // Ruby: SimpleCov
  | 'unknown';
```

### 3.2 Language-Specific Extension Layer

The extension layer uses TypeScript's discriminated union pattern. Each language variant is independently typed and independently null-able.

```typescript
// ============================================================
// Language-Specific Extension Layer
// Discriminated union — one variant per language/tool group
// ============================================================

export type LanguageExtension =
  | IstanbulExtension
  | CoveragePyExtension
  | GoCoverExtension
  | LlvmCovExtension      // Shared by Rust (cargo-llvm-cov) and Swift
  | JaCoCoExtension
  | CoverletExtension
  | SimpleCovExtension;

// ----------------------------------------------------------
// Istanbul Extension (JavaScript, TypeScript)
// ----------------------------------------------------------
export interface IstanbulExtension {
  kind: 'istanbul';

  /**
   * Statement IDs on this line from Istanbul's statementMap.
   * Maps to `s` counter in coverage-final.json.
   */
  statementIds: string[];

  /**
   * Whether all statements on this line were executed.
   * true only when every statement ID has s[id] > 0.
   */
  allStatementsExecuted: boolean;

  /**
   * Branch entries from Istanbul's branchMap for this line.
   * Each entry describes one branch structure on the line.
   */
  istanbulBranches: IstanbulBranchEntry[];
}

export interface IstanbulBranchEntry {
  /** Branch type from Istanbul branchMap: 'if', 'switch', 'cond-expr', 'logical', etc. */
  type: 'if' | 'switch' | 'cond-expr' | 'logical' | 'default-arg' | string;
  /** Per-path counts: for 'if', [ifTaken, elseTaken]; for 'switch', one per case */
  pathCounts: number[];
  /** Human-readable descriptions of uncovered paths, if derivable */
  uncoveredPaths: string[];
}

// ----------------------------------------------------------
// coverage.py Extension (Python)
// ----------------------------------------------------------
export interface CoveragePyExtension {
  kind: 'coverage-py';

  /**
   * Arc-level branch data for this line.
   * Each arc represents a possible control-flow transition from this line.
   * The arc destination is the 1-indexed line number of the target.
   * Negative destination means function exit (e.g., -1 for return/exception).
   */
  arcs: CoveragePyArc[];

  /**
   * Whether this line is annotated with '# pragma: no cover'
   * or '# pragma: no branch'.
   */
  pragma: 'no-cover' | 'no-branch' | null;
}

export interface CoveragePyArc {
  /** Source line number (same as LineCoverage.lineNumber) */
  fromLine: number;
  /**
   * Destination line number.
   * Negative values indicate exits: -1 = normal return, -2 = exception exit.
   */
  toLine: number;
  /** Whether this arc was actually executed. */
  executed: boolean;
  /** Human-readable description of this arc, if available. */
  description: string | null;
}

// ----------------------------------------------------------
// Go Cover Extension
// ----------------------------------------------------------
export interface GoCoverExtension {
  kind: 'go-cover';

  /** Coverage mode for this file's data: 'set', 'count', or 'atomic'. */
  mode: 'set' | 'count' | 'atomic';

  /**
   * Basic blocks that start on or span this line.
   * A line may be in multiple blocks (multi-statement blocks) or
   * the start of a new block.
   */
  blocks: GoBlock[];
}

export interface GoBlock {
  /** Start position of the block within the source file */
  start: { line: number; col: number };
  /** End position of the block */
  end: { line: number; col: number };
  /** Number of Go statements in this block (from profile numStatements field) */
  numStatements: number;
  /** Hit count for this block (0 in 'set' mode means uncovered; 1 means covered) */
  hitCount: number;
}

// ----------------------------------------------------------
// LLVM-cov Extension (Rust via cargo-llvm-cov, Swift via Xcode)
// ----------------------------------------------------------
export interface LlvmCovExtension {
  kind: 'llvm-cov';

  /**
   * Sub-line regions on this line.
   * Each region is a contiguous code span with its own execution count.
   * This is the most granular coverage data available.
   */
  regions: LlvmRegion[];

  /**
   * Whether this line is a generic function instantiation entry.
   * Rust only: if true, instantiationData contains per-instantiation counts.
   */
  isGenericInstantiation: boolean;

  /**
   * For Rust generic functions: coverage per type instantiation.
   * e.g., Map<i32> called 3 times, Map<String> called 0 times.
   */
  instantiations: LlvmInstantiation[] | null;
}

export interface LlvmRegion {
  /** Column start (1-indexed) */
  startCol: number;
  /** Column end (1-indexed) */
  endCol: number;
  /** Execution count for this region */
  count: number;
  /** Whether this is a gap region (LLVM-internal; typically not shown) */
  isGap: boolean;
}

export interface LlvmInstantiation {
  /** Demangled function name including type parameters */
  name: string;
  /** Hit count for this instantiation */
  hitCount: number;
}

// ----------------------------------------------------------
// JaCoCo Extension (Java, Kotlin, Scala)
// ----------------------------------------------------------
export interface JaCoCoExtension {
  kind: 'jacoco';

  /**
   * Bytecode instruction counts for this line.
   * JaCoCo's most granular coverage unit.
   */
  instructions: {
    missed: number;
    covered: number;
  };

  /**
   * Branch counts at the bytecode level.
   * These are JVM-level branches (if, switch, exception handler targets).
   * Exception handler targets are excluded per JaCoCo's design decision.
   */
  bytecodeBranches: {
    missed: number;
    covered: number;
  };

  /**
   * Whether this line contains synthetic bytecode.
   * true for: lambda bridge methods, String switch duplicates,
   *           inner class access methods, etc.
   * When true, LLM annotation should reduce emphasis on missing coverage.
   */
  isSynthetic: boolean;
}

// ----------------------------------------------------------
// Coverlet Extension (C#, .NET)
// ----------------------------------------------------------
export interface CoverletExtension {
  kind: 'coverlet';

  /**
   * Sequence points on this line.
   * Each sequence point is a PDB-mapped IL instruction range.
   */
  sequencePoints: CoverletSequencePoint[];

  /**
   * Branch points on this line.
   * Each represents a boolean branch decision (true/false path).
   */
  branchPoints: CoverletBranchPoint[];

  /**
   * Whether this line's sequence points are compiler-generated.
   * true for: async state machine MoveNext(), LINQ query provider methods.
   */
  isCompilerGenerated: boolean;
}

export interface CoverletSequencePoint {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  hitCount: number;
}

export interface CoverletBranchPoint {
  /** IL offset of the branch instruction */
  offset: number;
  /** Path identifier (0 = false/else/default, 1 = true/then/first-case) */
  path: number;
  /** Hit count for this branch path */
  hitCount: number;
}

// ----------------------------------------------------------
// SimpleCov Extension (Ruby)
// ----------------------------------------------------------
export interface SimpleCovExtension {
  kind: 'simplecov';

  /**
   * Branch entries from Ruby's Coverage API for this line.
   * Available only when SimpleCov.enable_coverage :branch is configured.
   */
  branches: SimpleCovBranch[] | null;

  /**
   * Whether this line uses oneshot coverage mode.
   * In oneshot mode, hitCount is always 0 or 1, never > 1.
   */
  isOneshot: boolean;
}

export interface SimpleCovBranch {
  /** Branch construct type as Ruby reports it */
  type: 'if' | 'unless' | 'while' | 'until' | 'case' | 'rescue' | string;
  /** Internal Ruby branch ID */
  branchId: number;
  /** Coverage start position: [line, col] */
  startPos: [number, number];
  /** Coverage end position: [line, col] */
  endPos: [number, number];
  /** Named paths and their hit counts */
  paths: { name: string; count: number }[];
}
```

### 3.3 Coverage Store and Adapter Contract

```typescript
// ============================================================
// Adapter Contract
// Each language adapter implements this interface
// ============================================================

/**
 * A coverage format adapter normalizes a tool-specific coverage
 * file into the universal FileCoverage model.
 */
export interface CoverageAdapter<TRaw> {
  /**
   * Tool this adapter handles.
   */
  readonly tool: CoverageTool;

  /**
   * Detect whether a file at the given path is a valid input for this adapter.
   * Used during auto-detection.
   */
  canParse(filePath: string, content: string): boolean;

  /**
   * Parse the raw tool-specific coverage data into the universal model.
   * Returns one FileCoverage per source file referenced in the coverage data.
   */
  parse(raw: TRaw, options?: AdapterOptions): Promise<FileCoverage[]>;
}

export interface AdapterOptions {
  /**
   * Root directory for resolving relative paths in the coverage data.
   */
  projectRoot: string;

  /**
   * Whether to include synthetic/compiler-generated lines in the output.
   * Default: false (exclude synthetic lines from annotation).
   */
  includeSynthetic?: boolean;

  /**
   * Whether to reconstruct branch data from block adjacency (Go only).
   * Adds computational cost but provides branch-like data.
   * Default: true for Go adapter.
   */
  reconstructBranches?: boolean;
}

/**
 * Central store for coverage data, supporting multi-file and multi-tool queries.
 */
export interface CoverageStore {
  /**
   * Load coverage from a file, auto-detecting the format.
   * Returns null if the file cannot be parsed.
   */
  loadFile(coveragePath: string, options?: AdapterOptions): Promise<boolean>;

  /**
   * Look up coverage data for a source file.
   * Returns null if no coverage data exists for this file.
   */
  getCoverage(sourceFilePath: string): FileCoverage | null;

  /**
   * Check whether stored coverage data is stale relative to the source file.
   * Stale means the source file hash has changed since coverage was collected.
   */
  isStale(sourceFilePath: string): boolean;

  /**
   * Clear all stored coverage data.
   */
  clear(): void;
}
```

---

## Section 4: Language-Specific Annotation Considerations

```yaml
node:
  topic: Language-Specific Annotation Considerations
  goal: Define how language features affect inline annotation presentation for LLMs
  delta_s: 0.34
  zone: SAFE
  lambda: convergent
  insight: >-
    Annotation must adapt to language-specific visual conventions: Python
    indentation depth affects where branch annotations attach, Go's error
    pattern blocks deserve prominence, Rust match arms need arm-level markers
    not line-level markers, Java synthetic code should be suppressed from
    annotation to avoid confusing LLMs with compiler artifacts.
```

### 4.1 JavaScript/TypeScript — Indentation and Implicit Branches

**Logical operator branches**: Istanbul tracks `&&`, `||`, and `??` as branches. An LLM annotation at the line level will show `[B:1/2]` for `const result = user?.config?.value ?? defaultValue` when only the non-null path was taken. This is correct but potentially surprising — the annotation applies to a single expression line, not a control-flow block.

**Recommended inline annotation for TypeScript logical branches**:
```
[B:1/2]   42→  const result = user?.config?.value ?? defaultValue;
                              ↑ null-path (right side) never reached
```

The textual extension in Format E's `[branch: null-path never reached]` annotation is more informative than a bare ratio here.

**Async functions**: When a TypeScript async function is compiled to a state machine by Babel (targeting ES5), the generated code contains synthetic switch branches. These appear in Istanbul's branchMap with type `switch` on lines corresponding to the state machine dispatcher. The annotation system must suppress `isSynthetic=true` branches (set via the `IstanbulExtension`) to avoid confusing LLMs with compiler artifacts.

**Default parameter branches**: `function foo(x = 0)` creates an Istanbul `default-arg` branch — the parameter was provided vs. defaulted. Many developers are unaware this creates a trackable branch. Annotation should make this visible: `[B:1/2]` on the function signature line with the note "default parameter never used" or "default parameter always used."

### 4.2 Python — Indentation and Arc Annotations

**Indentation-aware annotation**: Python's indentation is semantically significant. An inline annotation on a `def` line covers the function entry. The body of the function is indented. The Format B prefix (`[---]`, `[COV]`, etc.) must be placed at the beginning of the line, before the indentation, to avoid disrupting Python's indentation-sensitive parsing appearance.

**Correct**:
```
[COV]  def process(self, data: Dict) -> None:
[---]      if data is None:
[---]          raise ValueError("data required")
[COV]      return self._transform(data)
```

**Incorrect** (would confuse indentation reading):
```
  def process(self, data: Dict) -> None:  [COV]
      if data is None:  [---]
```

**Arc annotation style**: coverage.py's arc model means a line may be a branch origin even when the line itself is fully executed. The annotation `[B:1/2]` on `if x is None:` with `hitCount=5` means the line was reached 5 times but the exit arc to the exception line was never taken. LLMs benefit from the annotation: `[B:1/2 | else-path never taken]`.

**Comprehension branches**: The filter predicate in `[x for x in items if pred(x)]` creates an arc. Since the comprehension is a single line in the source, the branch annotation appears on that line. An LLM annotation `[B:1/2 | filter-false never reached]` is accurate: no element ever failed the predicate.

**Partial branches with `# pragma: no branch`**: Lines with this pragma should not be annotated with branch warnings, since the missing arc is intentional. The `CoveragePyExtension.pragma` field allows the annotation renderer to suppress branch annotations on such lines.

### 4.3 Go — Error Pattern Blocks

**Error pattern prominence**: Go's idiomatic error handling (`if err != nil { return nil, err }`) creates a basic block that is frequently uncovered in unit tests that mock the happy path. For LLM reasoning about test gaps, these uncovered error blocks deserve visual prominence.

**Recommended annotation for Go error blocks**:
```
[COV]   42→  result, err := db.Query(ctx, query)
[---]   43→  if err != nil {
[---]   44→      return nil, fmt.Errorf("query failed: %w", err)
[---]   45→  }
[COV]   46→  return result, nil
```

The `[---]` on lines 43-45 clearly marks the entire error block as uncovered. An LLM reading this should identify: "the error path from `db.Query` is never tested." This is the most common Go coverage gap.

**No expression-level branch data**: `if a && b && c` in Go shows a single `[B:1/1]` (the block was entered = 1 of 1 blocks covered) or `[---]` (block not entered). There is no sub-expression branch data. The annotation cannot distinguish "b was always true so c was never evaluated" from "a was always false so b and c were never evaluated." LLM annotations for Go should note: "Go block-level coverage; sub-expression branch data unavailable."

**Goroutine coverage**: When coverage mode is `atomic`, concurrent goroutine coverage is safe but the profile may show non-deterministic ordering of block execution. The annotation should display the final accumulated hit count. The `mode: 'atomic'` in `GoCoverExtension` signals to the renderer that counts are goroutine-safe.

**Error-wrap block pattern**: Go's new `errors.As` / `errors.Is` patterns (Go 1.13+) produce error-checking blocks that look like:
```go
if errors.As(err, &pathErr) { ... }
```
These are basic blocks that should be annotated the same way as `if err != nil` blocks. No special treatment is needed beyond standard block coverage.

### 4.4 Rust — Match Arm Coverage

**Match arm annotation**: Rust's llvm-cov provides per-arm region coverage. The annotation should place markers at the arm level, not the match-expression level:

```
[COV]   42→  match self.status {
[COV]   43→      Status::Active => {
[COV]   44→          self.process()
[COV]   45→      }
[---]   46→      Status::Suspended(reason) => {
[---]   47→          log::warn!("suspended: {}", reason);
[---]   48→          false
[---]   49→      }
[---]   50→      Status::Closed => false,
[   ]   51→  }
```

This is Format B applied to region-level data. The `[---]` on lines 46-50 tells the LLM: "the Suspended and Closed match arms were never exercised."

**Guard clauses in match**: A match arm with a guard (`Status::Active if self.is_valid() => ...`) produces two regions: the guard condition and the arm body. If the guard condition was evaluated but always returned false:
```
[~]   46→      Status::Active if self.is_valid() => {   [guard: true-path never taken]
[---] 47→          self.process()
```

The `[~]` (partial coverage) marks the guard evaluation line, and the Format E-style annotation describes the missing path.

**Macro expansion annotation**: `println!("value: {}", x)` expands to multiple IR instructions. If the macro expansion's interior regions are uncovered, llvm-cov will report zero-count regions inside the macro. The LLM annotation should suppress sub-macro regions (they are implementation details) and surface only the top-level macro call line's coverage.

**Instantiation coverage for generics**: If `sort<T: Ord>(v: &mut Vec<T>)` was tested only with `Vec<i32>` and never with `Vec<String>`, llvm-cov will report the `String` instantiation as uncovered. The `LlvmCovExtension.instantiations` field captures this. Annotation:
```
[COV]   12→  pub fn sort<T: Ord>(v: &mut Vec<T>) {   [instantiations: i32(3x), String(0x)]
```

### 4.5 Java — Bytecode Artifacts and Synthetic Suppression

**Synthetic code suppression**: Java's compiler generates synthetic bytecode for several constructs. The annotation system must suppress coverage warnings for lines identified as `JaCoCoExtension.isSynthetic = true`. Common cases:
- String switch statements generate two bytecode switch sequences; only the user-visible one should be annotated.
- Lambda bridge methods (anonymous synthetic methods that implement functional interfaces) should not appear as separate function entries in LLM annotation.
- Inner class access methods (`access$000`, `access$100`) are synthetic and should be suppressed.

**Partial instruction coverage annotation**: When `JaCoCoExtension.instructions.missed > 0 && instructions.covered > 0`, the line has partial instruction coverage — some instructions executed but not all. This is represented in the unified `BranchData` as partial branches, but also in the extension as distinct instruction counts.

Recommended annotation for partial instruction coverage:
```
[~]    42→  return new ArrayList<>(Arrays.asList(a, b, c));  [partial: constructor path uncovered]
```

**Lambda stream coverage**: A common pattern:
```java
list.stream()
    .filter(x -> x.isActive())
    .map(User::getName)
    .collect(Collectors.toList());
```
JaCoCo instruments each lambda separately. If the list is always empty, all lambdas show zero instruction coverage. The annotation:
```
[COV]  42→  list.stream()
[---]  43→      .filter(x -> x.isActive())   [lambda: never called]
[---]  44→      .map(User::getName)           [lambda: never called]
[COV]  45→      .collect(Collectors.toList());
```

Lines 43-44 are marked uncovered because the lambda bodies never executed, even though the stream chain's structural code was reached (the stream was created, `.filter()` was called as a method reference, but with no elements, no invocations occurred).

### 4.6 C# — Async and LINQ

**Async state machine suppression**: C#'s async state machine `MoveNext()` is marked `[CompilerGenerated]` and Coverlet excludes it by default. However, the actual async method body (before the first `await`) appears in coverage as sequence points on the original source lines. The annotation correctly shows coverage for the user-written code while suppressing the generated dispatcher.

**Null-conditional and null-coalescing**: `user?.Address?.City ?? "Unknown"` creates multiple branch points in Coverlet. If `user` is never null in tests, the null-check branch at `user?.` is never taken to the null path. Annotation:
```
[B:1/2]   42→  var city = user?.Address?.City ?? "Unknown";  [null-path at 'user?.' never taken]
```

**LINQ query syntax**: `from x in list where x > 0 select x * 2` compiles to method calls with lambda bodies. Coverlet instruments the lambda bodies, not the query syntax tokens. The annotation appears on the lambda-implementing lines in the compiled form, which may not align with the query syntax source line. This can produce surprising zero-coverage marks on syntactic query expressions that have no direct executable statements.

### 4.7 Ruby — Guard Clauses and Safe Navigation

**Guard clause annotation**: Ruby's common pattern `return value if condition` creates a branch. The Format B annotation `[B:1/2]` on this line means either:
- The return was taken and the non-return path was never taken (the condition was always true)
- The return was never taken (the condition was always false)

The `SimpleCovExtension.branches[].paths` entries identify which — the path named `:then` (the return-taken path) or `:else` (the non-return path) has zero count.

**Safe navigation operator**: `user&.address&.city` creates branches. If `user` is never nil, the `&.` branch for the nil case is uncovered. SimpleCov's branch tracking via Ruby's `Coverage` API captures this, and the extension's branch path data names the paths.

**Eval coverage**: If `SimpleCov.enable_coverage :eval` is set, code inside `eval(string)` is tracked. This is rare but meaningful for DSL frameworks (Sinatra route definitions, RSpec matchers). The annotation system should pass through eval-covered lines identically to regular lines.

### 4.8 Swift — Region-Based Annotation Without Branch Data

**No branch data available**: Swift's coverage provides region-level but no branch data. The LLM annotation should:
1. Show line hit counts (executed vs. not executed).
2. Show region coverage for lines with multiple regions.
3. Omit branch ratios entirely (rather than showing `[B:0/0]`).

**Pattern matching without branch data**: For `switch` expressions, annotation marks uncovered case blocks at the region level:
```
[COV]   42→  switch event {
[COV]   43→  case .loaded(let data):
[COV]   44→      self.data = data
[---]   45→  case .failed(let error):
[---]   46→      self.error = error
[---]   47→  case .loading:
[---]   48→      break
[   ]   49→  }
```

This is region-level information (which case blocks ran) presented in the same format as branch coverage — the distinction is that we know "these lines didn't execute" but not "this branch decision was never evaluated as false." For LLM reasoning purposes, the distinction matters only for coverage improvement suggestions: region coverage gaps suggest "write a test that reaches this code path", while branch gaps suggest "write a test that forces this decision point to go the other way."

The LLM annotation hint should distinguish these:
```
[---]   45→  case .failed(let error):   [region: path never entered]
vs.
[B:0/2] 43→  if let data = result {     [branch: both paths need tests]
```

---

## Section 5: Cross-Language Consistency

```yaml
node:
  topic: Cross-Language Consistency
  goal: Define rules that ensure the same annotation format reads consistently across all languages
  delta_s: 0.33
  zone: SAFE
  lambda: convergent
  insight: >-
    Cross-language consistency requires three invariants: (1) a covered line
    always shows hitCount > 0 in the universal core regardless of tool; (2) a
    line annotated [---] is always definitively uncovered, never ambiguous; (3)
    a line annotated [B:x/y] always means y branches were present and x were
    taken, with the same meaning across all tools that provide the data. These
    invariants hold when the adapter layer correctly normalizes the raw data.
```

### 5.1 Annotation Consistency Rules

For the unified annotation formats (Formats A-E from depth-0 research) to be consistent across languages, the following rules must hold after adapter normalization:

**Rule 1: A `[---]` / `-` marker is only applied when `hitCount === 0 && isExecutable === true`.**

This rule prevents false uncovered annotations on non-executable lines. In Python, a bare `pass` statement is executable; a blank line is not. In Java, a `}` closing brace has no instructions and should not be marked. The adapter must correctly set `isExecutable: false` for non-executable lines.

**Rule 2: A `[B:x/y]` marker is only applied when `branchData !== null && branchData.totalBranches > 0`.**

When `branchData === null` and `hasBranches === true` (Go, Swift), the annotation should omit the branch ratio rather than show `[B:0/0]` or `[B:?/?]`. An ambiguous ratio is worse than no ratio for LLM comprehension.

**Rule 3: `hitCount` represents execution frequency, not boolean coverage.**

Go's `set` mode produces hitCount of 0 or 1 only. The annotation renderer must normalize set-mode hit counts to the same display as count-mode hit counts — distinguishing "never executed" (0) from "executed" (1+). When the renderer displays hit counts (Format C, Format E rich mode), it should note `[mode: set]` for Go profiles so the LLM understands the count is a boolean.

**Rule 4: Function entry annotations use the same format regardless of language.**

Whether Istanbul's `f[id]` counter, Go's first block, JaCoCo's method counter, or llvm-cov's function coverage, the function entry annotation appears as `[FNX]` (function never called) or `[FNC]` (function called). The function name is available in the extension layer for richer annotation.

**Rule 5: Synthetic/compiler-generated lines are not annotated.**

JaCoCo's synthetic bytecode, C#'s `CompilerGenerated` methods, Istanbul's transpiled state machines, and Rust's macro expansions are all suppressed from annotation. The `LineCoverage.functionEntry.isSynthetic` and language extension `isSynthetic/isCompilerGenerated` flags trigger this suppression.

### 5.2 Cross-Language Comparison Summary Table

| Capability | Istanbul (JS/TS) | coverage.py (Python) | go cover (Go) | llvm-cov (Rust) | JaCoCo (Java) | Coverlet (C#) | SimpleCov (Ruby) | llvm-cov (Swift) |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Per-line hit count | Yes | Yes | Yes | Yes | Derived | Yes | Yes | Yes |
| Branch direction (which arm missed) | Yes | Yes (arcs) | Reconstructed | Yes | Partial | Yes | Yes | No |
| Sub-line region coverage | No | No | No | Yes | No | Partial (seq pts) | No | Yes |
| Async/await coverage | Partial | Partial (pragma) | N/A | Partial | Auto-suppressed | Auto-suppressed | N/A | Limited |
| Synthetic code suppression | Partial | No | N/A | Partial (macros) | Auto | Auto | No | N/A |
| Logical operator branches | Yes | No | No | Yes | Partial | Partial | Partial | No |
| Generic instantiation coverage | No | N/A | Go 1.20+ | Yes | N/A | N/A | N/A | Yes |
| Short-circuit (`&&`/`\|\|`) branches | Yes | No | No | Yes | No | No | Partial | No |
| Coverage mode variants | V8/Istanbul | Statement/Branch | set/count/atomic | llvm-cov/tarpaulin | Load-time/offline | MSBuild/driver | Line/Branch/Oneshot | Xcode/SPM |
| Branch coverage available | Yes | Yes | Reconstructed | Yes (nightly) | Yes | Yes | Yes (Ruby 2.5+) | No |
| Format for unified adapter input | JSON | JSON/SQLite | Text profile | JSON/LCOV | XML | JSON/XML | JSON | JSON (xccov) |

### 5.3 Annotation Examples Across Languages

**Identical coverage scenario**: A function with one uncovered branch in each language:

**TypeScript (Istanbul)**:
```
[FNC]    1→function processUser(user: User | null): string {
[COV]    2→  if (user === null) {
[---]    3→    return "anonymous";       [B:0/1 | null-path never taken]
[COV]    4→  }
[COV]    5→  return user.name;
[   ]    6→}
```

**Python (coverage.py)**:
```
[FNC]    1→def process_user(user):
[B:1/2]  2→    if user is None:          [arc: exit to line 3 never taken]
[---]    3→        return "anonymous"
[COV]    4→    return user.name
```

**Go (go cover)**:
```
[FNC]    1→func processUser(user *User) string {
[B:1/2]  2→  if user == nil {
[---]    3→    return "anonymous"
[---]    4→  }
[COV]    5→  return user.Name
[   ]    6→}
```

**Rust (llvm-cov)**:
```
[FNC]    1→fn process_user(user: Option<&User>) -> &str {
[B:1/2]  2→  match user {
[COV]    3→    Some(u) => u.name.as_str(),
[---]    4→    None => "anonymous",      [region: None arm never matched]
[   ]    5→  }
[   ]    6→}
```

**Java (JaCoCo)**:
```
[FNC]    1→public String processUser(User user) {
[B:1/2]  2→  if (user == null) {
[---]    3→    return "anonymous";
[---]    4→  }
[COV]    5→  return user.getName();
[   ]    6→}
```

**Ruby (SimpleCov)**:
```
[FNC]    1→def process_user(user)
[B:1/2]  2→  return "anonymous" if user.nil?   [else-branch never taken]
[COV]    3→  user.name
[COV]    4→end
```

**Swift (llvm-cov — no branch data)**:
```
[FNC]    1→func processUser(_ user: User?) -> String {
[COV]    2→  guard let user = user else {
[---]    3→    return "anonymous"            [region: guard-else never entered]
[---]    4→  }
[COV]    5→  return user.name
[   ]    6→}
```

The `[---]` and `[B:x/y]` markers mean the same thing across all languages. The only variation is in the textual extension annotations (when using Format E), which reference language-appropriate concepts (match arms, arcs, regions). An LLM reading any of these examples in sequence will form consistent expectations about what the markers mean.

---

## Section 6: Modern Language Features

```yaml
node:
  topic: Modern Language Feature Coverage Semantics
  goal: "Define coverage semantics for async/await, generators, pattern matching, null coalescing, destructuring"
  delta_s: 0.39
  zone: TRANSIT
  lambda: divergent
  insight: >-
    Modern language features create three categories of coverage challenge:
    state machine desugaring (async/await in JS/C#/Rust, generators in
    JS/Python), algebraic data type matching (Rust match, Java sealed classes,
    Swift switch), and optional/null safety operators (TypeScript ??, ?., Kotlin
    ?:, Swift ??). Each category requires explicit handling in the annotation
    model to prevent false coverage reports and LLM misinterpretation.
```

### 6.1 Async/Await State Machine Coverage

Async/await in multiple languages compiles to state machines. Coverage tools differ in whether they instrument the desugared state machine or the original source.

**JavaScript (Istanbul/V8)**: Istanbul instruments the source-level async function as a single function entry. The `async function` keyword line gets a `functionEntry` annotation. Each `await` expression is an Istanbul statement. If control never reaches a `return` inside the async body (e.g., due to an unhandled rejection thrown before it), Istanbul correctly marks the missed statements as uncovered.

However, when Babel transpiles to ES5, Istanbul instruments the generated generator-based state machine. The resulting `branchMap` contains switch branches on the state machine's progress counter — synthetic branches the developer cannot directly test. These must be suppressed via `IstanbulExtension.isSynthetic`.

**Python (coverage.py)**: `async def` functions behave like regular functions at the statement level. The `await` expression is a statement. Branch coverage of async functions suffers from the known arc analyzer bug: false partial-branch reports on `async def` lines. The annotation system must recognize lines with `CoveragePyExtension.pragma = 'no-branch'` as intentionally partial.

**Rust**: Async functions desugar to state machines at MIR level. llvm-cov instruments MIR, so it sees the desugared form. State machine states corresponding to `await` suspension points become regions. In practice, llvm-cov shows coverage for the original source lines correctly for straightforward async functions; complex lifetimes with `select!` macros may produce unexpected region boundaries.

**C#**: Coverlet automatically suppresses `[CompilerGenerated]` async state machine code. The developer-written code within the `async` method shows correct sequence point coverage. The suppression is automatic and well-handled.

**Unified model treatment**: The annotation renderer should:
1. Mark `FunctionEntry.isSynthetic = true` for state machine dispatcher functions.
2. Propagate `isSynthetic` through the `isCompilerGenerated` / `isPragmaExcluded` flags in language extensions.
3. Skip annotation on synthetic lines.
4. For async functions with false branch reports, display `[~]` (partial, with note) rather than `[B:0/2]` (which implies testable missed branches).

### 6.2 Generator Coverage

**JavaScript generators**: Istanbul instruments each `yield` as a separate statement. If a generator function is never iterated past the second `yield`, subsequent `yield` statements show `hitCount: 0`. The function entry shows `hitCount > 0` (the generator was created), but the body statements after the unexecuted `yield` are uncovered.

The asymmetry: a generator function can show `[FNC]` (function entry covered, called once) while having `[---]` on several yield-body lines (iterations stopped early). LLMs benefit from the note: `[FNC | 1 call, early exit after yield #2]`.

**Python generators**: coverage.py tracks each `yield` line as an executable statement with an arc to the next iteration or loop exit. The `StopIteration` arc (generator exhausted) is a partial-branch trigger. `# pragma: no branch` suppresses the "generator never fully exhausted" warning.

### 6.3 Pattern Matching Coverage

**Rust match**: Fully covered (per arm regions). Each arm is a separate annotatable unit. The annotation model handles this through LlvmCovExtension regions.

**Java switch expressions (Java 14+)**: JaCoCo instruments `switch` expressions at the bytecode branch level. Each case in a switch expression is a branch target. An uncovered case shows `mb > 0` (missed branches) for the switch line. The `JaCoCoExtension.bytecodeBranches.missed > 0` field captures this.

**TypeScript union discrimination**: TypeScript's `switch (union.kind)` pattern compiles to a regular JavaScript switch. Istanbul tracks each `case` as a branch. An uncovered `case` block shows as both an uncovered branch and uncovered statements within the block.

**Ruby case/when**: SimpleCov tracks each `when` clause as a branch path. The branch type is `:case` in the Ruby Coverage API. An uncovered `when` clause shows in `SimpleCovExtension.branches` with `count: 0` for that path.

### 6.4 Null Safety Operators

**TypeScript `??` (nullish coalescing)**: Istanbul creates a `logical` branch. Two paths: left operand was non-nullish (right never evaluated), left operand was nullish (right evaluated). Format B annotation: `[B:1/2]` with extension note "left-null path" or "right-default path" as applicable.

**TypeScript `?.` (optional chaining)**: Istanbul creates a `logical` branch at each `?.`. For `a?.b?.c`, there are two branches (for `a` and `b`). If `a` is never null, the `b?.c` branch is never reached in the null path, and the `c` property access is never taken the null path.

**Rust `?` operator**: The `?` early-return operator expands to a match on `Result`/`Option`. llvm-cov tracks the two match arms: the `Ok`/`Some` continuation and the `Err`/`None` early return. In practice this is one of the most common uncovered branches in Rust code: `let x = func()?;` where the error case was never tested.

**Swift `??` and `guard let`**: No branch data is available. Region coverage only. If the `nil` branch of a `guard let` was never entered, the guard-else block shows as an uncovered region (`[---]`).

### 6.5 Destructuring Coverage

**JavaScript destructuring**: `const { a, b, c = default } = obj` creates Istanbul default-arg branches for each defaulted property. If `c` always has a value, the default path for `c` is uncovered. This is often missed in code reviews.

**Rust destructuring in let**: `let Foo { x, y } = value;` is a pattern match with one arm (irrefutable). Coverage shows as a single region — no branch, because irrefutable patterns have no alternative. No annotation needed beyond standard line coverage.

**Python unpacking**: `a, b = func()` is a single statement. No branch coverage applies. If the function returns an iterable with unexpected length, that is a runtime error, not a coverage branch.

---

## Section 7: Unified Adapter Implementation Roadmap

```yaml
node:
  topic: Unified Adapter Implementation Roadmap
  goal: Prioritize adapter implementation across 8 languages
  delta_s: 0.31
  zone: SAFE
  lambda: convergent
  insight: >-
    Istanbul and coverage.py adapters provide the highest immediate value
    (largest user populations). Go and JaCoCo are next for server-side coverage.
    Rust/llvm-cov completes the systems language tier. Coverlet, SimpleCov, and
    Swift are lower priority for a first release but share implementation
    patterns with their sister tools.
```

### 7.1 Implementation Priority

**Tier 1 (MVP — Implement First)**:
1. **IstanbulAdapter**: Parses `coverage-final.json`. Highest demand (all JS/TS projects using Jest, Vitest, nyc). The `l`, `s`, `f`, `b` maps plus `branchMap` provide full data for both universal core and IstanbulExtension. Estimated implementation: 300-400 lines TypeScript.

2. **CoveragePyAdapter**: Parses `coverage.json` (JSON report format). Python ecosystem is second-largest. The `executed_lines`, `missing_lines`, and arc data from the JSON report populate the core and CoveragePyExtension. SQLite direct parsing is a stretch goal (requires native `better-sqlite3`).

**Tier 2 (High Priority — After MVP)**:
3. **GoCoverAdapter**: Parses `coverage.out` text profile. Go ecosystem is large and growing. The block-range format requires interpolation to produce per-line data; branch reconstruction from block adjacency is optional (enabled by `AdapterOptions.reconstructBranches`). Estimated implementation: 200-250 lines TypeScript.

4. **JaCoCoAdapter**: Parses JaCoCo XML reports. Broadest CI/CD deployment (Maven/Gradle standard). The `<line nr mi ci mb cb>` encoding maps directly to JaCoCoExtension. Estimated implementation: 250-300 lines TypeScript.

5. **LcovAdapter**: Parses LCOV tracefile format (`lcov.info`). LCOV is the lowest common denominator interchange format — supported by Jest (via `jest-lcov-reporter`), Rust (`cargo-llvm-cov --lcov`), Go (via `gcov2lcov`), and SimpleCov. An LCOV adapter provides multi-language coverage with reduced fidelity (LCOV loses Istanbul's branchMap semantics).

**Tier 3 (Full Coverage — Later Releases)**:
6. **LlvmCovAdapter**: Parses `llvm-cov export` JSON. Required for Rust and Swift native region-level coverage. Complex due to the segment array format (requires sequential region state machine parsing). Estimated implementation: 400-500 lines TypeScript.

7. **CoverletAdapter**: Parses Coverlet JSON format. Required for C# ecosystem. Sequence point and branch point models map cleanly to CoverletExtension. Estimated implementation: 250-300 lines TypeScript.

8. **SimpleCovAdapter**: Parses `.resultset.json`. Required for Ruby ecosystem. The line array and branch hash structures are the most LLM-friendly raw formats. Estimated implementation: 150-200 lines TypeScript.

### 7.2 Shared Utility Functions

All adapters share common utility code:

```typescript
/** Normalize a path from the coverage file to a canonical absolute path */
function normalizePath(rawPath: string, projectRoot: string): string;

/** Compute hash of source file for staleness detection */
async function hashSourceFile(filePath: string): Promise<string>;

/** Derive per-line hit counts from block-range data (Go, llvm-cov) */
function interpolateLineHitCounts(
  ranges: Array<{start: number; end: number; count: number}>,
  totalLines: number
): Map<number, number>;

/** Classify a line as executable or non-executable using language heuristics */
function classifyExecutability(
  language: Language,
  lineContent: string,
  lineNumber: number,
  coverageData: Map<number, number> | null
): boolean;

/** Build human-readable branch descriptions from raw branch data */
function describeMissingBranches(
  language: Language,
  branchType: string,
  pathCounts: number[],
  pathNames?: string[]
): string[];
```

### 7.3 Testing Strategy

Each adapter requires a test fixture: a known source file with known coverage data in the tool's native format, plus the expected `FileCoverage` normalization output.

Key test cases per adapter:
- Empty file (edge case)
- File with 100% line coverage but 0% branch coverage
- File with async/await (verify synthetic suppression)
- File with generics (Rust/Go/Java) — verify instantiation handling
- Stale coverage (source file modified after coverage run)

---

## Section 8: Metrics Summary and Next Seeds

### Metrics Summary

```yaml
tree: "llm-code-coverage-representation"
depth: 1
topic: "Multi-Language Coverage Semantics and Unified Representation"
delta_s_progression: [0.36, 0.35, 0.38, 0.34, 0.33, 0.39, 0.31]
zones_traversed: ["TRANSIT", "SAFE", "TRANSIT", "SAFE", "SAFE", "TRANSIT", "SAFE"]
lambda_pattern: "divergent"
nodes_created: 7
extensions_identified: 4
resources_analyzed: 28
languages_analyzed: 8
tools_analyzed: 12
typescript_interfaces_defined: 18
adapter_tiers_defined: 3
key_finding: "Three-tier semantics divergence (measurement unit, branch model, async model) requires two-tier abstraction (universal core + typed language extension). Universal BranchData.totalBranches/coveredBranches is sufficient for all Formats A-E; language extensions enable richer Format E annotations. Swift has no branch coverage; Go has no sub-expression branch data — both require graceful absence handling in the model."
```

### Next Iteration Seeds

**Seed 1 (CRITICAL): Istanbul/coverage.py Adapter Implementation**
- Implement `IstanbulAdapter` against `coverage-final.json` spec
- Implement `CoveragePyAdapter` against `coverage.json` JSON report
- Test coverage: async/await synthetic suppression, logical operator branches, partial branches
- Validate `FileCoverage` normalization against ground-truth annotated files
- Output: `2-CRITICAL-08-istanbul-coverage-py-adapter-impl.md`

**Seed 2 (CRITICAL): Go and JaCoCo Adapter Implementation**
- Implement `GoCoverAdapter` with block interpolation and optional branch reconstruction
- Implement `JaCoCoAdapter` with instruction-level partial coverage and synthetic suppression
- Test coverage: error pattern blocks (Go), lambda stream coverage (Java), Go generics
- Output: `2-CRITICAL-09-go-jacoco-adapter-impl.md`

**Seed 3 (HIGH): Annotation Renderer for Multi-Language Coverage**
- Implement Format B renderer using `FileCoverage` as input
- Handle language-specific annotation variations (Python indentation, Go block style, Rust arm markers)
- Add Format E's selective dense annotation with language-aware branch descriptions
- Implement synthetic suppression rules
- Output: `2-HIGH-10-annotation-renderer-multi-language.md`

**Seed 4 (HIGH): llvm-cov Segment Parser**
- Deep dive into llvm-cov JSON segment format
- Implement region state machine (sequential segment processing to determine active region at each line)
- Handle Rust generic instantiation coverage
- Handle Swift region-only (no-branch) annotation mode
- Output: `2-HIGH-11-llvm-cov-segment-parser.md`

---

## Sources

- [Istanbul JavaScript Coverage — istanbuljs](https://github.com/istanbuljs)
- [Istanbul.js documentation](https://istanbul.js.org/)
- [Branch Coverage Measurement — coverage.py 7.13.4](https://coverage.readthedocs.io/en/latest/branch.html)
- [coverage.py Change History — 7.13.4](https://coverage.readthedocs.io/en/latest/changes.html)
- [Modern Python CI with Coverage in 2025 — Daniel Nouri](https://danielnouri.org/notes/2025/11/03/modern-python-ci-with-coverage-in-2025/)
- [Go Coverage Profile — The Go Blog](https://go.dev/blog/cover)
- [Coverage Profiling for Integration Tests — Go Documentation](https://go.dev/doc/build-cover)
- [Go Internal Coverage Package — pkg.go.dev](https://pkg.go.dev/internal/coverage)
- [Go testing.Coverage() behavior change 1.21 — golang/go Issue #62212](https://github.com/golang/go/issues/62212)
- [Go Code Coverage Best Practices — OtterWise](https://getotterwise.com/blog/go-code-coverage-tracking-best-practices-cicd)
- [Instrumentation-Based Code Coverage — The rustc Book](https://doc.rust-lang.org/rustc/instrument-coverage.html)
- [LLVM Source-Based Code Coverage — Rust Compiler Dev Guide](https://rustc-dev-guide.rust-lang.org/llvm-coverage-instrumentation.html)
- [cargo-llvm-cov — GitHub](https://github.com/taiki-e/cargo-llvm-cov)
- [cargo-tarpaulin — GitHub](https://github.com/xd009642/tarpaulin)
- [Incorrect Rust Region Coverage — cargo-llvm-cov Issue #324](https://github.com/taiki-e/cargo-llvm-cov/issues/324)
- [JaCoCo Coverage Counters](https://www.eclemma.org/jacoco/trunk/doc/counters.html)
- [JaCoCo Control Flow Analysis](https://www.jacoco.org/jacoco/trunk/doc/flow.html)
- [Mastering JaCoCo in Java 21 and Spring Boot — Medium](https://medium.com/@ahmettemelkundupoglu/mastering-code-coverage-with-jacoco-in-java-21-and-spring-boot-7e09ee26c039)
- [Achieving Comprehensive Coverage in Java — JavaCodeGeeks](https://www.javacodegeeks.com/2024/11/jacoco-achieving-comprehensive-code-coverage-in-java.html)
- [Coverlet — GitHub](https://github.com/coverlet-coverage/coverlet)
- [OpenCover — GitHub](https://github.com/OpenCover/opencover)
- [Use Code Coverage for Unit Testing — Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/testing/unit-testing-code-coverage)
- [Code Coverage with Async/Await — dwayneneed.github.io](https://dwayneneed.github.io/.net/2014/11/17/code-coverage-with-async-await.html)
- [SimpleCov — GitHub](https://github.com/simplecov-ruby/simplecov)
- [Branch Coverage Now Available in Undercover — Medium](https://mrgrodo.medium.com/branch-coverage-now-available-in-undercover-checks-57d88b211098)
- [Ruby Feature #13901: Add Branch Coverage](https://bugs.ruby-lang.org/issues/13901)
- [Comprehensive Guide to SimpleCov Gem — Shakacode](https://www.shakacode.com/blog/comprehensive-guide-to-simplecov-gem-in-rails/)
- [llvm-cov Documentation — LLVM](https://llvm.org/docs/CommandGuide/llvm-cov.html)
- [Swift Branch Coverage 0% Issue — swiftlang/swift #81730](https://github.com/swiftlang/swift/issues/81730)
- [DataDog swift-code-coverage — GitHub](https://github.com/DataDog/swift-code-coverage)
- [Source-Based Code Coverage for Swift — Medium](https://nycode-jn.medium.com/source-based-code-coverage-for-swift-step-by-step-3df3c44c28d9)
- [Vitest Coverage Documentation](https://vitest.dev/guide/coverage.html)
- [Embracing Native V8 Coverage in 2024 — Medium](https://medium.com/@cenfun/embracing-native-v8-coverage-reports-in-2024-881e08c0a2ca)
- [V8 vs Istanbul branch coverage accuracy — vitest Discussion #7587](https://github.com/vitest-dev/vitest/discussions/7587)

---

*Generated by Fanin Semantic Researcher v2.0 — 2026-04-01*
