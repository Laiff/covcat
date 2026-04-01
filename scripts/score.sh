#!/usr/bin/env bash
# covcat test coverage fitness function
# Runs the test suite with v8 coverage and extracts a composite score.
#
# Usage:
#   ./scripts/score.sh          # human-readable output
#   ./scripts/score.sh --json   # machine-readable JSON
#   ./scripts/score.sh --gaps   # scores + LNCAF-annotated source for lowest module
#
# Requires: yarn, vitest with @vitest/coverage-v8

set -euo pipefail
cd "$(dirname "$0")/.."

JSON_MODE=false
GAPS_MODE=false
if [[ "${1:-}" == "--json" ]]; then
  JSON_MODE=true
elif [[ "${1:-}" == "--gaps" ]]; then
  GAPS_MODE=true
fi

# Run tests with coverage, output JSON report
yarn test:coverage 2>/dev/null 1>/dev/null || true

COVERAGE_JSON="coverage/coverage-final.json"
if [[ ! -f "$COVERAGE_JSON" ]]; then
  echo "ERROR: Coverage report not found at $COVERAGE_JSON" >&2
  echo "Run: yarn test:coverage" >&2
  exit 1
fi

# Temp file for gaps mode to pass lowest-module info from node to bash
GAPS_FILE=""
if [[ "$GAPS_MODE" == "true" ]]; then
  GAPS_FILE=$(mktemp)
  trap 'rm -f "$GAPS_FILE"' EXIT
fi

# Parse coverage JSON with node (available since we're a node project)
SCORE_JSON_MODE="$JSON_MODE" SCORE_GAPS_MODE="$GAPS_MODE" SCORE_GAPS_FILE="${GAPS_FILE:-}" node --input-type=module << 'SCORE_SCRIPT'
import { readFileSync, writeFileSync } from "node:fs";

const jsonMode = process.env.SCORE_JSON_MODE === "true";
const gapsMode = process.env.SCORE_GAPS_MODE === "true";
const gapsFile = process.env.SCORE_GAPS_FILE || "";
const raw = JSON.parse(readFileSync("coverage/coverage-final.json", "utf-8"));

const modules = {};
let totalStmts = 0, coveredStmts = 0;
let totalBranches = 0, coveredBranches = 0;
let totalFns = 0, coveredFns = 0;

for (const [filePath, entry] of Object.entries(raw)) {
  // Only score src/ files, skip index.ts (CLI entry excluded from coverage)
  if (!filePath.includes("/src/") || filePath.endsWith("/index.ts")) continue;

  // Determine module from path: src/adapters/istanbul.ts -> adapters
  const parts = filePath.split("/");
  const srcIdx = parts.indexOf("src");
  const moduleName = parts[srcIdx + 1] || "root";

  if (!modules[moduleName]) {
    modules[moduleName] = { stmts: 0, covStmts: 0, branches: 0, covBranches: 0, fns: 0, covFns: 0, files: [] };
  }
  const mod = modules[moduleName];
  const fileName = parts.slice(srcIdx + 1).join("/");

  // Statements
  const stmtEntries = Object.values(entry.s || {});
  const stmtTotal = stmtEntries.length;
  const stmtCovered = stmtEntries.filter(c => c > 0).length;

  // Branches
  const branchEntries = Object.values(entry.b || {});
  let brTotal = 0, brCovered = 0;
  for (const arms of branchEntries) {
    for (const count of arms) {
      brTotal++;
      if (count > 0) brCovered++;
    }
  }

  // Functions
  const fnEntries = Object.values(entry.f || {});
  const fnTotal = fnEntries.length;
  const fnCovered = fnEntries.filter(c => c > 0).length;

  mod.stmts += stmtTotal;
  mod.covStmts += stmtCovered;
  mod.branches += brTotal;
  mod.covBranches += brCovered;
  mod.fns += fnTotal;
  mod.covFns += fnCovered;
  mod.files.push(fileName);

  totalStmts += stmtTotal;
  coveredStmts += stmtCovered;
  totalBranches += brTotal;
  coveredBranches += brCovered;
  totalFns += fnTotal;
  coveredFns += fnCovered;
}

// Composite score: 60% statements + 25% branches + 15% functions
const stmtPct = totalStmts > 0 ? (coveredStmts / totalStmts) * 100 : 0;
const branchPct = totalBranches > 0 ? (coveredBranches / totalBranches) * 100 : 0;
const fnPct = totalFns > 0 ? (coveredFns / totalFns) * 100 : 0;
const score = Math.round(stmtPct * 0.60 + branchPct * 0.25 + fnPct * 0.15);

const byModule = {};
for (const [name, m] of Object.entries(modules)) {
  const mStmt = m.stmts > 0 ? Math.round((m.covStmts / m.stmts) * 100) : 0;
  const mBranch = m.branches > 0 ? Math.round((m.covBranches / m.branches) * 100) : 0;
  const mFn = m.fns > 0 ? Math.round((m.covFns / m.fns) * 100) : 0;
  byModule[name] = {
    score: Math.round(mStmt * 0.60 + mBranch * 0.25 + mFn * 0.15),
    stmts: mStmt,
    branches: mBranch,
    fns: mFn,
    files: m.files,
  };
}

if (jsonMode) {
  console.log(JSON.stringify({
    score,
    max: 100,
    stmts: Math.round(stmtPct),
    branches: Math.round(branchPct),
    fns: Math.round(fnPct),
    by_module: byModule,
  }, null, 2));
} else {
  console.log("");
  console.log("\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550");
  console.log("  covcat coverage score: " + score + " / 100");
  console.log("\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550");
  console.log("");
  console.log("    statements              " + stmtPct.toFixed(1) + "%  (\u00d70.60)");
  console.log("    branches                " + branchPct.toFixed(1) + "%  (\u00d70.25)");
  console.log("    functions               " + fnPct.toFixed(1) + "%  (\u00d70.15)");
  console.log("");

  const sorted = Object.entries(byModule).sort((a, b) => a[1].score - b[1].score);
  for (const [name, m] of sorted) {
    const icon = m.score >= 80 ? "\u2713" : m.score >= 50 ? "\u25d0" : "\u2717";
    console.log("    " + icon + " " + name.padEnd(20) + " " + String(m.score).padStart(3) + "%  (stmts:" + m.stmts + "% branch:" + m.branches + "% fn:" + m.fns + "%)");
  }
  console.log("");

  // In gaps mode, write lowest module info to temp file for bash to consume
  if (gapsMode && gapsFile) {
    const [lowestName, lowestData] = sorted[0];
    const lowestFiles = lowestData.files.map(f => "src/" + f);
    writeFileSync(gapsFile, lowestName + "\n" + lowestFiles.join("\n") + "\n");
  }
}
SCORE_SCRIPT

# In gaps mode, run covcat on the lowest module's files
if [[ "$GAPS_MODE" == "true" && -s "$GAPS_FILE" ]]; then
  MODULE_NAME=$(head -1 "$GAPS_FILE")

  echo "── Lowest module: ${MODULE_NAME} ──────────────────────────"
  echo "   Running covcat on ${MODULE_NAME} source files..."
  echo ""

  tail -n +2 "$GAPS_FILE" | while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    echo "─── covcat ${f} ────────────────────────────────────────"
    npx tsx src/index.ts "$f" 2>/dev/null || echo "(covcat failed for $f)"
    echo ""
  done
fi
