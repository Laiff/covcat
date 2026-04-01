# Goal: Bring covcat test coverage from 39% to 95%

covcat is an LLM-native coverage-annotated file viewer that renders source files in LNCAF format. It has a CLI, a daemon with LRU cache, coverage file adapters (Istanbul JSON, LCOV), a 3-tier annotation renderer, YAML config loading, and auto-discovery. The renderer and adapters have decent tests. Everything else — config, discovery, pipeline, cache, daemon server — is at 0%. The agent should be able to grind through this: pick the lowest-scoring module, write tests, run coverage, commit if improved, repeat. Push every module to 95%+ — use covcat's own LNCAF output to hunt down every remaining uncovered branch and edge case.

## Fitness Function

```bash
./scripts/score.sh          # human-readable
./scripts/score.sh --json   # machine-readable
./scripts/score.sh --gaps   # scores + LNCAF-annotated source for lowest module (agent entry point)
```

### Metric Definition

```
score = stmts_pct × 0.60 + branches_pct × 0.25 + fns_pct × 0.15
```

Weighted composite across all `src/` files (excluding `src/index.ts` CLI entry).

| Component | Weight | What it measures |
|-----------|--------|------------------|
| **Statements** | 60% | % of statements in `src/` executed by the test suite |
| **Branches** | 25% | % of branch arms (if/else, ternary, switch) exercised |
| **Functions** | 15% | % of exported functions called at least once |

### Metric Mutability

- [x] **Locked** — Agent cannot modify the scoring formula in `scripts/score.sh`, `vitest.config.ts` coverage settings, or add `/* v8 ignore */` directives. Coverage means coverage. (Output modes like `--gaps` may be added without changing the fitness function.)

## Operating Mode

- [x] **Converge** — Stop when coverage target is met or progress stalls.

### Stopping Conditions

Stop and report when ANY of:

- Score reaches 95
- Every module is at 95%+ individually (excluding `types.ts` which has no executable code)
- 5 consecutive iterations yield <1 point improvement
- 30 iterations completed
- Test suite takes longer than 30 seconds (something is wrong)

## Bootstrap

1. `yarn install`
2. `yarn build` — verify TypeScript compiles
3. `yarn test` — verify 10 existing tests pass
4. `./scripts/score.sh` — expect score of ~39
5. Record baseline: **Starting score: 39**

## Improvement Loop

```
repeat:
  0. Read iterations.jsonl if it exists — note what's been tried and what worked
  1. ./scripts/score.sh --gaps
     This single command does three things:
       a) Runs yarn test:coverage
       b) Computes composite + per-module scores
       c) Runs covcat (LNCAF annotation) on every file in the lowest-scoring module
     The agent sees scores AND the exact uncovered lines/branches/functions in one shot.
  2. From the LNCAF output, identify targets:
     - `.` lines → uncovered statements (write tests that execute them)
     - `? [branch: ...]` lines → partial branches (write tests that take the other path)
     - `[FN-]` markers → uncovered functions (call them in tests)
  3. Cross-reference with existing test files to confirm what's already tested
  4. Pick the highest-impact action from the Action Catalog, informed by the LNCAF annotations
  5. Write the tests — target the specific uncovered lines/branches from step 2
  6. yarn test (quick check — do they pass?)
  7. Verify coverage improved on the target file:
       npx tsx src/index.ts src/<module>/<file>.ts
     Uncovered markers (`.`) should have flipped to covered (`|`). If not, adjust tests.
  8. ./scripts/score.sh --json > /tmp/after.json
  9. Compare: if score improved, commit
  10. If score unchanged, re-run covcat on the target file to see what's still uncovered — adjust and retry once
  11. If still unchanged or regressed, revert and move to next action
  12. Append to iterations.jsonl
```

### Tools Used in Each Iteration

| Tool | When | Purpose |
|------|------|---------|
| `./scripts/score.sh --gaps` | Step 1 | **All-in-one**: runs tests, computes scores, and renders LNCAF-annotated source for the lowest module. This is the primary agent entry point. |
| `./scripts/score.sh --json` | Step 8 | Machine-readable scores for before/after comparison |
| `npx tsx src/index.ts <file>` | Steps 7, 10 | Run covcat on a specific file via Bash to verify coverage after writing tests |
| `./scripts/score.sh` | Ad hoc | Human-readable coverage summary |
| `yarn test` | Step 6 | Quick pass/fail check before scoring |

### Why `--gaps` matters for agents

Previous iterations proved that agents skip the `/covcat` skill because:
1. Spawned agents don't have the Skill tool — they work with Read, Write, Edit, Bash, Grep, Glob
2. Running covcat separately requires knowing which files to target (chicken-and-egg)
3. Agents defaulted to `score.sh --json` + reading source directly — missing line-level gap data

`./scripts/score.sh --gaps` solves all three problems in one Bash command:
- **No Skill tool needed** — it's a plain Bash command agents already use
- **No file guessing** — score.sh identifies the lowest module and runs covcat on its files automatically
- **Scores + LNCAF in one output** — agent sees the composite score, per-module breakdown, AND the exact uncovered lines with directional branch annotations

The LNCAF output co-locates coverage on the same line as source code:
- `|` — covered (skip)
- `.` — uncovered statement (write a test that exercises this line)
- `? [branch: else never taken]` — partial branch (write a test that takes the other path)
- `[FN-] functionName` — uncovered function (call it in a test)

This creates a closed feedback loop: `--gaps` → see gaps → write targeted tests → `npx tsx` to verify → `--json` to score.

Commit messages: `[COV:39→45] core: add tests for config loader and discovery`

## Action Catalog

### core module (target: 98% → 95%+ ✅ — maintain, cover remaining branches)

| Action | Impact | How |
|--------|--------|-----|
| Test `loadConfig()` with valid YAML | +3-4 pts | Create temp `covcat.yml`, call `loadConfig()`, verify all resolved fields match expected. Test default values when config is empty `{}`. |
| Test `loadConfig()` with invalid YAML | +1-2 pts | Pass invalid tier value, missing fields, malformed YAML. Assert zod throws with descriptive error. |
| Test `findConfigFile()` walk-up | +1-2 pts | Create nested temp dirs with `covcat.yml` at various levels. Verify it finds the nearest one. Test when no config exists (returns null). |
| Test `findProjectRoot()` | +1-2 pts | Create temp dirs with `package.json`, `go.mod`, etc. Verify correct root detection. Test when no manifest exists. |
| Test `discoverCoverage()` with explicit path | +2-3 pts | Pass explicit `coveragePath`, verify it returns the file with correct format detection. Test non-existent path returns null. |
| Test `discoverCoverage()` auto-discovery | +2-3 pts | Create a temp project structure with `package.json` and `coverage/coverage-final.json`. Call `discoverCoverage()` and verify it finds the coverage file. Test priority ordering (Istanbul before LCOV). |
| Test `discoverCoverage()` with additionalCandidates | +1 pt | Pass custom candidate paths in config. Verify they're checked before defaults. |

### daemon module (target: 85% → 95%+)

| Action | Impact | How |
|--------|--------|-----|
| Test `CoverageCache` basic operations | +3-4 pts | `set()`, `getFileCoverage()`, `getCoverageMap()`, `invalidate()`, `clear()`. Verify data stored and retrieved correctly. Check `.size` and `.memoryUsageMB`. |
| Test `CoverageCache` LRU eviction | +2-3 pts | Set `maxEntries=3`, insert 4 entries, verify the oldest was evicted. Verify `size` stays at max. |
| Test `CoverageCache` staleness detection | +1-2 pts | Insert with mtime=100, check `isStale(path, 100)` → false, `isStale(path, 200)` → true. |
| Test `CoverageCache` memory limit | +1-2 pts | Set `maxMemoryMB` low, insert large entries, verify eviction happens when memory exceeded. |
| Test `DaemonServer` start/stop lifecycle | +3-4 pts | Start server, verify socket file exists and PID file written. Stop server, verify both cleaned up. Use a temp socket path. |
| Test `DaemonClient.isRunning()` | +1-2 pts | Test with no PID file (false). Test with PID file pointing to current process (true). Test with stale PID file pointing to dead process (false, cleans up). |
| Test `DaemonServer` annotate request | +3-4 pts | Start server, send annotate request via `DaemonClient`, verify response has `ok: true` and `data` contains annotated output. Use fixture coverage files. |
| Test `DaemonServer` status request | +1-2 pts | Start server, send status request, verify response contains `pid`, `cacheSize`, `memoryMB`. |

### cli module (target: 96% → 95%+ ✅ — harden edge cases)

| Action | Impact | How |
|--------|--------|-----|
| Test `runPipeline()` with Istanbul coverage | +3-4 pts | Call `runPipeline()` with fixture source file and explicit coverage path. Verify `hasCoverage: true`, `output` contains LNCAF markers, `summary` has correct percentages. |
| Test `runPipeline()` without coverage | +2-3 pts | Call `runPipeline()` with a source file and no coverage available. Verify `hasCoverage: false`, `output` is plain numbered lines. |
| Test `runPipeline()` path matching | +2-3 pts | Coverage map has paths like `/project/src/file.ts`, source file is at a different absolute path. Verify the suffix-matching fallback works. |
| Test `runPipeline()` with LCOV coverage | +1-2 pts | Same as Istanbul test but with LCOV fixture. Verify adapters are auto-selected. |
| Test `runPipeline()` with non-existent file | +1 pt | Call with a non-existent path. Assert it throws with descriptive error. |

### adapters module (target: 95% → 95%+ ✅ — close remaining branch gaps)

| Action | Impact | How |
|--------|--------|-----|
| Test `detectFormat()` function | +2-3 pts | Call with various file paths and content previews. Verify correct format returned for LCOV, Istanbul, unknown. |
| Test `getAdapter()` and `detectAndGetAdapter()` | +1-2 pts | Verify correct adapter instance returned for each format. Verify null for unknown. |
| Test Istanbul adapter edge cases | +1-2 pts | Empty coverage file, file not in coverage map, zero executable lines, switch/cond-expr/binary-expr branch types. |
| Test LCOV adapter edge cases | +1-2 pts | Branch with `-` taken value (never-reached), missing BRF/BRH records, function names with commas, multiple SF records. |

### renderer module (target: 98% → 95%+ ✅ — polish remaining edge cases)

| Action | Impact | How |
|--------|--------|-----|
| Test `renderAnnotatedSource()` non-executable lines | +1 pt | Lines not in coverage map should get space gutter. Verify blank/comment lines handled. |
| Test verbose tier `getUncoveredRanges()` | +1 pt | Verify consecutive uncovered lines compressed to ranges (e.g., `L4-5, L10-11`). Single uncovered line as `L7`. |
| Test branch suffix with ratio-only fallback | +1 pt | When `uncoveredBranchDescriptions` is null, verify `[branch: x/y taken]` format. Test "both paths uncovered" and "all N branches uncovered" variants. |

## Constraints

1. **No `/* v8 ignore */` or `/* istanbul ignore */`** — Don't game the metric. If code is genuinely untestable in unit tests (e.g., daemon socket error handlers), document it in the commit message and move on.
2. **No modifying source code to improve coverage** — We're testing, not refactoring. The `src/` files are read-only for the purpose of this goal. Exception: fixing a genuine bug discovered during testing.
3. **Tests must be independent** — No ordering dependencies. Each test sets up its own fixtures. Use `beforeEach`/`afterEach` for cleanup.
4. **Mock only external boundaries** — Filesystem operations in discovery/config tests should use real temp directories (via `node:os tmpdir`), not mocked `fs`. The daemon server tests may mock the socket layer. Never mock the coverage adapters — they should parse real fixture data.
5. **Keep the suite under 15 seconds** — If a test is slow, it's probably spawning real daemon processes without cleanup. Use `afterEach` to ensure servers are stopped.
6. **One test file per source module** — `src/core/config.ts` → `test/core/config.test.ts`. Follow existing pattern in `test/adapters/`.
7. **Fixture data is read-only** — Don't modify files in `test/fixtures/`. Add new fixtures if needed.

## File Map

| File | Role | Editable? |
|------|------|-----------|
| `test/core/config.test.ts` | Config loader tests | Yes — this is the work |
| `test/core/discovery.test.ts` | Coverage discovery tests | Yes — this is the work |
| `test/cli/pipeline.test.ts` | Pipeline integration tests | Yes — this is the work |
| `test/daemon/cache.test.ts` | LRU cache tests | Yes — this is the work |
| `test/daemon/server.test.ts` | Daemon server/client tests | Yes — this is the work |
| `test/adapters/detect.test.ts` | Format detection tests | Yes — this is the work |
| `test/adapters/istanbul.test.ts` | Istanbul adapter tests (existing) | Yes — extend for edge cases |
| `test/adapters/lcov.test.ts` | LCOV adapter tests (existing) | Yes — extend for edge cases |
| `test/renderer/renderer.test.ts` | Renderer tests (existing) | Yes — extend for edge cases |
| `test/fixtures/*` | Test data (coverage files, source files) | Add new, don't modify existing |
| `src/**/*.ts` | Application code | **No** — testing only |
| `scripts/score.sh` | Fitness function | **No** |
| `vitest.config.ts` | Test/coverage config | **No** |
| `iterations.jsonl` | Iteration log | Written by agent only (append) |

## Known Issues

Things the agent will encounter:

- **Path matching in pipeline tests**: The Istanbul fixture has paths like `/project/src/utils.ts`. The pipeline's suffix-matching fallback tries the last 3 path segments. When testing, use fixture paths that actually match, or test the fallback explicitly with intentionally mismatched paths.
- **Daemon tests need cleanup**: The `DaemonServer` binds to a Unix socket. Tests must use unique temp socket paths and always call `server.stop()` in `afterEach`, or you'll get `EADDRINUSE` on the next test run.
- **Config tests need temp directories**: `loadConfig()` walks up the directory tree looking for `covcat.yml`. Create a temp directory structure with `mkdtempSync`, write a config file there, and pass it as the start directory.
- **`types.ts` has 0% but contains no executable code** — It's all type declarations. The scoring script will report it but there's nothing to test. Don't worry about it.
- **The `fork` import was removed from `index.ts`** — The daemon spawn uses `child_process.spawn` via dynamic import. Don't try to test the CLI entry point directly; test `pipeline.ts` and `server.ts` instead (which is why `index.ts` is excluded from coverage).

## The 95%+ Push — Hunting the Last 5%

Getting from 90% to 95%+ is harder than 0% to 90%. The easy wins are gone. What remains:

### Strategy: covcat-guided branch hunting

At this level, the composite score barely moves per test. The agent must:

1. **Run `/covcat` on every source file** — not just the lowest module, all of them
2. **Focus on `?` markers** (partial branches) — these are the richest remaining targets
3. **Focus on `[FN-]` markers** — uncalled functions, even helper/internal ones
4. **Look for error paths** — catch blocks, early returns on invalid input, edge-case guards
5. **Look for platform/environment branches** — OS-specific paths, env var checks, fallback logic

### What 95%+ requires per module

| Module   | Current | Gap    | What remains                                                                                   |
|----------|---------|--------|------------------------------------------------------------------------------------------------|
| core     | 98%     | 2%     | Rare config edge cases, filesystem permission errors, deep nesting limits                      |
| cli      | 96%     | 4%     | Pipeline error paths, unusual format combinations, concurrent access                           |
| adapters | 95%     | 5%     | Malformed input edge cases, empty/corrupt coverage files, encoding issues                      |
| daemon   | 85%     | **10%**| Socket error handlers, concurrent request handling, cache race conditions, watcher edge cases   |
| renderer | 98%     | 2%     | Extreme line lengths, empty files, all-uncovered/all-covered edge cases                        |

### Daemon — the hardest module

Daemon is the main blocker at 85%. The remaining 10% includes:
- Socket error handlers (ECONNREFUSED, EPIPE, timeout) — may need to mock `net.Socket`
- `fs.watch` callback paths (file changed, file deleted, watcher error)
- Concurrent request handling (multiple clients hitting server simultaneously)
- Graceful shutdown during active request processing
- PID file race conditions (stale file from crashed process)

Use `/covcat src/daemon/server.ts` and `/covcat src/daemon/cache.ts` to see exactly which lines remain.

## When to Stop

```
Starting score: 39
Ending score:   NN (target: 95)
Iterations:     N
Changes made:   (list of test files created/modified)
Remaining gaps: (modules still below 95%)
Next actions:   (property-based testing? E2E CLI tests? integration tests with real projects?)
```
