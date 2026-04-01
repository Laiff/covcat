# covcat

LLM-native coverage-annotated file viewer. TypeScript CLI + daemon rendering source files in LNCAF (LLM-Native Coverage Annotation Format). Built on research analyzing 13 coverage formats and 17 AI-coverage tools — none produced inline coverage annotation for LLM consumption. covcat fills that gap.

Stack: TypeScript, Node.js 18+, Yarn 4, commander, zod, chokidar, Vitest.

## Commands

```bash
yarn install          # install dependencies
yarn build            # compile TypeScript to dist/
yarn test             # run vitest (10+ tests)
yarn test:coverage    # run with v8 coverage report
yarn lint             # tsc --noEmit type check
./scripts/score.sh    # coverage fitness score (0-100)
npx tsx src/index.ts  # run CLI in dev mode without build
```

## Architecture

covcat uses a pipeline architecture: **discovery → detect → parse → render**.

- **CLI** (`src/index.ts`): commander-based entry with `covcat <file>` and `daemon start/stop/status` subcommands
- **Pipeline** (`src/cli/pipeline.ts`): orchestrates the four pipeline stages, resolves file path matching (absolute → suffix → filename fallback)
- **Adapters** (`src/adapters/`): pluggable coverage parsers implementing `CoverageAdapter` interface — Istanbul JSON (directional branches from `branchMap.type`) and LCOV (ratio-only fallback)
- **Renderer** (`src/renderer/renderer.ts`): three-tier LNCAF output — compact (`|.?` gutter), standard (+ `[FN+]` + `[branch: ...]`), verbose (+ hit counts + gap ranges)
- **Daemon** (`src/daemon/`): Unix socket IPC server with LRU cache (500 entries, 128MB), `fs.watch` invalidation, PID file lifecycle
- **Core** (`src/core/`): shared types (`LineCoverage`, `BranchData`, `FunctionEntry`, `FileCoverage`), zod-validated YAML config, coverage file auto-discovery probing 16 standard paths

### Data Flow

```
Source file path
  → discoverCoverage() finds coverage-final.json or lcov.info
  → detectAndGetAdapter() matches format by extension + content sniff
  → adapter.parse() produces FileCoverageMap (unified model)
  → renderAnnotatedSource() applies LNCAF tier with gutter + branch suffixes
  → stdout
```

### LNCAF Design Principles (from research)

- **Co-location**: coverage on the same line as the code it annotates — preamble-only references fail (CoverUp evidence)
- **Asymmetric density**: 1 token for covered (`|`), 5-8 tokens for uncovered (`.` + branch suffix) — annotate richly where it matters
- **Directional encoding**: `[branch: else never taken]` tells which test to write; `[B:1/2]` only confirms a gap exists
- **Prefix placement**: gutter in the leftmost position exploits LLM attention primacy

## Conventions

- Write all source in TypeScript strict mode with ES2022 target and Node16 module resolution
- Use `node:` prefix for all Node.js built-in imports (`node:fs`, `node:path`, `node:net`)
- Follow the adapter pattern for new coverage formats: implement `CoverageAdapter`, register in `src/adapters/detect.ts`
- Keep test fixtures as real coverage output files — parse real data, not mocked structures
- Use `import type` for type-only imports to keep compiled output clean
- Place each test file mirroring the source path: `src/core/config.ts` → `test/core/config.test.ts`
- Resolve settings with cascade precedence: CLI flag > `covcat.yml` config > built-in default

## Constraints

- NEVER use `/* v8 ignore */` or `/* istanbul ignore */` to inflate coverage metrics; write tests that exercise the code instead
- NEVER modify `scripts/score.sh` or `vitest.config.ts` coverage settings; these are the locked fitness function
- NEVER commit secrets, API keys, or credentials; store sensitive values in environment variables
- NEVER add dependencies without verifying version alignment (vitest and @vitest/coverage-v8 must share the same major version)
- NEVER use `cat`, `grep`, `head`, or `sed` in Bash when Read, Grep, or Edit tools are available; use the specialized tool for semantic tracking
- NEVER bypass the daemon socket protocol with direct file reads when the daemon is running; use `DaemonClient.send()` to preserve cache coherence
