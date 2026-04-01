# CLUSTER 1: Format Design & Representation -- Design Document

```yaml
node:
  topic: Format Design Synthesis
  goal: Definitive annotation format specification with source format compatibility ranking
  delta_s: 0.39
  zone: TRANSIT
  lambda: convergent
  insight: >-
    Strategy 5 Hybrid Margin with directional branch encoding and uncovered-only
    rich annotation is the definitive winner; Codecov Custom JSON is the optimal
    source format; the design resolves to three tiers -- Compact, Standard,
    Verbose -- unified by a single grammar with escalating detail
```

**Tree**: llm-code-coverage-representation
**Cluster**: 1 -- Format Design & Representation
**Sources**: D0 (0-research-seed), D1 (1-inline-annotation-design), D2 (1-coverage-format-taxonomy)
**Processing Date**: 2026-04-01

---

## Executive Summary

This document synthesizes findings from three research artifacts spanning the full design space of LLM-native code coverage representation: the foundation research (D0) which cataloged 8 existing formats and proposed 5 candidate annotation formats; the inline annotation design research (D1) which expanded to 7 annotation strategies and scored them on an 8-criterion weighted matrix; and the coverage format taxonomy (D2) which scored 13 source formats on a 5-dimension LLM-compatibility rubric and measured a 17x token cost spread.

The definitive recommendation is **Strategy 5: Hybrid Margin Gutter with Selective Rich Annotation**, extended with directional branch encoding. This format uses a single-character left-margin gutter (`|` covered, `.` uncovered, `?` partial branch) on every line for universal orientation, combined with natural-language branch annotations appended only to partial-branch lines. It achieves the best semantic-per-token ratio of all strategies analyzed (approximately 800 tokens overhead for a 500-line file at 70% coverage), eliminates the absence-ambiguity problem that plagues selective-only annotation, and places coverage information in the high-attention prefix zone where LLM primacy effects are strongest.

The format is specified at three detail tiers -- Compact (single-character gutter only, approximately 1.2 tokens/line), Standard (gutter plus bracket codes plus directional branch suffixes, approximately 3.5 tokens/line), and Verbose (Standard plus hit counts plus function block headers, approximately 5-7 tokens/line) -- with a decision tree for automatic tier selection based on file size, coverage density, and context budget.

For source format ingestion, Codecov Custom JSON scores highest on LLM compatibility (8.2/10) and is the most token-efficient structured format (210-280 tokens for 100 lines). However, for practical adoption, LCOV and Istanbul JSON (l-field subset) are the recommended primary adapters because they are the most widely generated formats in the JavaScript/TypeScript and multi-language ecosystems respectively. Both are Tier 1 transformation targets requiring fewer than 50 lines of conversion code.

---

## 1. Definitive Format Recommendation

### 1.1 The Winner: Hybrid Margin with Directional Branches

The recommended annotation format is a synthesis of D1's Strategy 5 (Hybrid Margin Gutter) with the following enhancements derived from cross-document analysis:

- **Directional branch encoding** (from D1 Part 3, Anti-Pattern 5): `[branch: else never taken]` rather than the bare ratio `[B:1/2]`, because directional information determines the test input structure. An LLM seeing `[B:1/2]` cannot determine which branch to test; an LLM seeing `[branch: else never taken]` knows exactly which path to construct.

- **Uncovered-only rich annotation** (from D0's Format G concept and D1's selective annotation principle): Rich annotations appear only on uncovered and partial-branch lines. Covered lines receive only the minimal gutter character. This follows the Codecov design principle: "Covered lines are intentionally not annotated because annotating every line would be extremely noisy."

- **Mandatory file header with legend** (from D1 Finding 5): LLMs cannot reliably infer coverage marker semantics from context alone. A compact header is always prepended.

- **Format tier system** (from D1 Section 7.4): Three tiers -- Compact, Standard, Verbose -- share a single grammar but escalate detail based on context budget and task requirements.

### 1.2 Evidence Synthesis

The recommendation is supported by converging evidence from all three documents:

**From D0 (Foundation Research):**
- Format E (Hybrid Margin) achieved the best tokens-per-semantic-unit ratio among the 5 original candidates
- The co-location principle was established as the most fundamental design requirement
- Token budget was quantified: annotation must stay under approximately 4-10 tokens/line average for a 500-line file

**From D1 (Inline Annotation Design):**
- Strategy 5 (Hybrid Margin) scored 4.05/5.0 on the weighted decision matrix, second only to Strategy 7 (Density-Adaptive), which is a meta-strategy that includes S5 as its primary mode
- Finding 2: "Directional branch annotation is the highest-value enhancement over any base format"
- Finding 3: "Universal annotation at sparse density outperforms selective annotation for LLM comprehension"
- Finding 4: "The prefix zone is semantically superior to the suffix zone for coverage annotation placement"
- The context rot research validated sparse annotation: covered-line annotations are the primary source of context rot in dense annotation

**From D2 (Format Taxonomy):**
- The `"M/N"` branch ratio notation from Codecov Custom JSON (8.2/10 LLM compatibility) directly informs the `[B:x/y]` compact branch encoding
- The `missing_lines` concept from coverage.py JSON (8.0/10) validates the uncovered-focused annotation approach
- Token cost analysis confirmed XML formats are prohibitively expensive (2,200-4,500 tokens for 100 lines vs. 210-420 for the compact JSON formats)

### 1.3 Why Not Other Strategies

**Strategy 2 (Compact Semantic Codes) -- Runner-up:** Scored 3.50/5.0. Its `[COV]`/`[---]`/`[B:x/y]` prefix is excellent but costs approximately 3.5 tokens/line for every line including covered lines. For a 500-line file at 70% coverage, this means 350 covered lines each consuming 3 tokens of `[COV]` annotation -- 1,050 tokens of pure noise. Strategy 5 encodes the same "covered" information with a single `|` character at approximately 1 token/line -- a 3x reduction in noise tokens.

**Strategy 1 (Single-Character Prefix) -- Cheapest:** Scored 3.00/5.0. Optimal for token-constrained contexts but carries no branch information and no directional data. Retained as the Compact tier fallback.

**Strategy 3 (Inline Suffix) -- Eliminated:** Scored 2.60/5.0 (lowest). Right-side placement suffers from the attention primacy problem: coverage data follows code content rather than priming it. Also language-specific (`//` vs `#`), violating the cross-language portability requirement.

**Strategy 4 (Block Header) -- Situational:** Scored 3.45/5.0. Excellent for high-coverage files but the absence-means-covered convention breaks on context truncation. Incorporated as an optional enhancement in the Verbose tier.

**Strategy 6 (Interleaved Lines) -- Eliminated:** Scored 3.30/5.0. Breaks the 1:1 line number correspondence, which is fundamental to the Read tool's output format. LLMs reading interleaved annotation lines may confuse annotation line references with actual source line numbers.

---

## 2. Complete Format Specification

### 2.1 Formal Grammar

The annotation format augments the Read tool's existing `cat -n` style output. The grammar is defined in augmented BNF:

```
annotated-file     = file-header NEWLINE annotated-body
file-header        = "/* COV:" SP file-summary SP "|" SP legend NEWLINE
                     SP+ "Collected:" SP timestamp SP "|" SP
                     "lines:" SP ratio SP "|" SP "branches:" SP ratio
                     NEWLINE "*/"
file-summary       = filename
legend             = marker-legend
marker-legend      = gutter-legend [SP bracket-legend]
gutter-legend      = "| covered" SP "." SP "uncovered" SP "?" SP "partial"
bracket-legend     = "[B:x/y]=branches" SP "[FN+/-]=function"

annotated-body     = *annotated-line
annotated-line     = gutter-marker line-number-field arrow source-content
                     [branch-suffix] NEWLINE

gutter-marker      = covered-gutter / uncovered-gutter / partial-gutter
                     / non-exec-gutter
covered-gutter     = "|"                ; executed at least once
uncovered-gutter   = "."                ; zero executions
partial-gutter     = "?"                ; branch statement, not all branches taken
non-exec-gutter    = SP                 ; blank line, comment, declaration-only

line-number-field  = *SP 1*DIGIT        ; right-justified, variable width
arrow              = ARROW              ; U+2192 "→"
source-content     = *PRINTABLE         ; original source line content

branch-suffix      = *SP "[branch:" SP branch-description "]"
branch-description = direction-phrase   ; natural-language, language-idiomatic
direction-phrase   = keyword SP "never" SP "taken"
                   / "both paths uncovered"
                   / "all" SP "branches" SP "uncovered"
                   / custom-description
keyword            = "if" / "else" / "true-arm" / "false-arm"
                   / "err" / "error" / "except" / "case" SP case-label
                   / "null" / "ok"

ratio              = 1*DIGIT "/" 1*DIGIT ["(" 1*DIGIT "%" ")"]

; EXTENDED GRAMMAR for Standard and Verbose tiers:

bracket-prefix     = "[" code "]" *SP    ; replaces gutter-marker in Standard tier
code               = "COV" / "---" / branch-code / fn-code / spaces
branch-code        = "B:" ratio [SP direction-tag]
fn-code            = "FN+" / "FN-"
direction-tag      = keyword "-never" / "both-never" / "unreachable"
spaces             = 3SP                 ; non-executable: [   ]

; VERBOSE tier additions:
hit-count-suffix   = ":" 1*DIGIT        ; appended to codes: [COV:42], [FN+:42]
function-header    = "/* COV:" SP fn-name SP "|" SP fn-stats NEWLINE
                     SP+ uncovered-summary NEWLINE "*/"
fn-stats           = "fn-calls:" count SP "|" SP "lines:" ratio
                     SP "|" SP "branches:" ratio
uncovered-summary  = "uncovered:" SP line-list
                     SP "|" SP "uncovered branches:" SP branch-list
```

### 2.2 Format Tiers

#### Tier 1: Compact Format

Use when: context budget < 2 tokens/line, files > 800 lines, batch repository scans, models with < 32k context.

**Legend (always prepend):**
```
// cov: | covered  . uncovered  ? partial branch
```

**Gutter vocabulary:**
| Marker | Meaning |
|--------|---------|
| `\|` | Line covered (executed >= 1 time) |
| `.` | Line uncovered (0 executions) |
| `?` | Branch statement, at least one untaken branch |
| ` ` (space) | Non-executable line (blank, comment, closing brace) |

**Token overhead:** approximately 1.2 tokens/line. For 500-line file: approximately 600 tokens.

#### Tier 2: Standard Format (Default)

Use when: interactive agentic workflows, single-file gap identification, test generation prompts. This is the recommended default tier.

**Legend (always prepend):**
```
/* COV: src/orders.ts | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function
   Collected: 2026-04-01 | lines: 5/12 (42%) | branches: 1/4 (25%)
*/
```

**Annotation vocabulary:**
| Marker | Meaning | Token cost |
|--------|---------|------------|
| `\|` | Line covered | 1 token |
| `.` | Line uncovered | 1 token |
| `?` + `[branch: ...]` | Partial branch with direction | 1 + 5-8 tokens |
| `[FN+]` | Function entry, covered | 3 tokens |
| `[FN-]` | Function entry, uncovered | 3 tokens |
| ` ` (space) | Non-executable | 0 tokens |

**Token overhead:** approximately 1.6 tokens/line (800 tokens for 500 lines at 70% coverage). Branch annotations add 5-8 tokens only on partial-branch lines (typically 5-15% of lines).

#### Tier 3: Verbose Format

Use when: single-function deep analysis, complex branch logic, hot-path performance review, or when hit counts are needed.

Adds to Standard:
- Function-level block headers before each function
- Hit count suffixes: `[FN+:42]`, `|:42`
- Bracket codes on all lines: `[COV]`, `[---]`, `[B:x/y direction]`

**Token overhead:** approximately 5-7 tokens/line. For 500-line file: approximately 2,500-3,500 tokens.

### 2.3 Complete Legend / Header Format

**Minimal header (Compact tier):**
```
// cov: | covered  . uncovered  ? partial branch
```
3 tokens of legend overhead.

**Standard header:**
```
/* COV: {filename} | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function
   Collected: {ISO-date} | lines: {covered}/{total} ({pct}%) | branches: {covered}/{total} ({pct}%)
*/
```
Approximately 30-40 tokens of header overhead.

**Verbose header:**
```
/* COV: {filename} | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function
   Collected: {ISO-date} | lines: {covered}/{total} ({pct}%) | branches: {covered}/{total} ({pct}%)
   Top gaps: {fn1} (FN-), {fn2} (FN-), {description} lines {range}
*/
```
Approximately 50-70 tokens of header overhead plus per-function block headers at approximately 25-35 tokens each.

### 2.4 Line Annotation Syntax

**Covered line (all tiers):**
```
|    42→  const result = compute(x);
```
The `|` gutter character occupies the far-left position. The line number field and arrow separator are unchanged from the Read tool baseline.

**Uncovered line (all tiers):**
```
.    43→    throw new ValidationError('Invalid order');
```

**Partial branch line (Standard and Verbose tiers):**
```
?    44→  if (!validated) {                            [branch: else never taken]
```
The `?` gutter marks the line as a partial branch. The `[branch: ...]` suffix provides directional information. The suffix is separated from source content by whitespace padding.

**Partial branch line (Compact tier -- no suffix):**
```
?    44→  if (!validated) {
```

**Function entry, covered (Standard and Verbose):**
```
[FN+]    1→function processOrder(order: Order): Result {
```
The `[FN+]` bracket code replaces the gutter character on function-entry lines.

**Function entry, uncovered (Standard and Verbose):**
```
[FN-]   15→async function handlePaymentError(err: PaymentError): Promise<void> {
```

**Non-executable line:**
```
     13→}
```
Space in the gutter position. No annotation needed.

**Verbose tier with hit counts:**
```
[FN+:42]  1→function processOrder(order: Order): Result {
|:42      2→  const validated = validateOrder(order);
?:42      3→  if (!validated) {                            [branch: else never taken]
.         4→    throw new ValidationError('Invalid order');
```

### 2.5 Directional Branch Encoding Reference

The branch suffix uses language-idiomatic natural-language descriptions. The following table maps common branch patterns to their directional encoding:

| Language | Pattern | Covered Path | Encoding |
|----------|---------|-------------|----------|
| JS/TS | `if (cond) { } else { }` | if-true only | `[branch: else never taken]` |
| JS/TS | `if (cond) { } else { }` | else only | `[branch: if never taken]` |
| JS/TS | `if (cond) { } else { }` | neither | `[branch: both paths uncovered]` |
| JS/TS | `x ? a : b` | true-arm only | `[branch: false-arm never taken]` |
| JS/TS | `obj?.prop` | non-null only | `[branch: null case never taken]` |
| JS/TS | `val ?? def` | non-null only | `[branch: null case never taken]` |
| JS/TS | `switch (x) { }` | 2 of 4 cases | `[branch: case-X, case-Y never taken]` |
| Python | `if x: ... elif y: ... else:` | if+elif only | `[branch: else never taken]` |
| Python | `try: ... except E:` | try only | `[branch: except never taken]` |
| Go | `if err != nil { }` | nil-err only | `[branch: error path never taken]` |
| Go | `val, ok := m[key]` | ok-true only | `[branch: ok-false never taken]` |

When directional information is unavailable from the source coverage format (e.g., LCOV's opaque block/branch integers, Go cover profile's no-branch-data), the format falls back to ratio-only:

```
?    44→  if (!validated) {                            [branch: 1/2 taken]
```

### 2.6 Worked Examples

#### TypeScript (Standard Tier)

```
/* COV: src/orders.ts | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function
   Collected: 2026-04-01 | lines: 5/12 (42%) | branches: 1/4 (25%)
*/
[FN+]    1→function processOrder(order: Order): Result {
|         2→  const validated = validateOrder(order);
?         3→  if (!validated) {                            [branch: else never taken]
.         4→    throw new ValidationError('Invalid order');
.         5→  }
|         6→  const pricing = calculatePrice(order.items);
?         7→  if (pricing.discount > 0) {                  [branch: both paths uncovered]
.         8→    applyDiscount(pricing);
.         9→  } else {
.        10→    pricing.discount = 0;
.        11→  }
|        12→  return fulfillOrder(order, pricing);
         13→}
```

#### Python (Standard Tier)

```
/* COV: app/service.py | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function
   Collected: 2026-04-01 | lines: 14/20 (70%) | branches: 3/6 (50%)
*/
[FN+]    1→def process_payment(order: dict, card: Card) -> Receipt:
|         2→    amount = calculate_total(order)
|         3→    validated = validate_card(card)
?         4→    if not validated:                           [branch: if never taken]
.         5→        raise PaymentError("Invalid card")
|         6→    try:
|         7→        charge = gateway.charge(card, amount)
?         8→    except GatewayTimeout:                      [branch: except never taken]
.         9→        log.error("Gateway timeout for order %s", order["id"])
.        10→        raise RetryableError("Gateway timeout")
|        11→    if charge.status == "declined":
|        12→        return Receipt(status="declined", reason=charge.reason)
|        13→    return Receipt(status="success", charge_id=charge.id)
```

#### Go (Verbose Tier)

```
/* COV: internal/handler/order.go | | covered  . uncovered  ? partial  [B:x/y]=branches  [FN+/-]=function
   Collected: 2026-04-01 | lines: 68/83 (82%) | branches: 9/29 (31%)
   Top gaps: error paths (L4-7, L10-12, L15-17), retry logic (L45-58)
*/
/* COV: HandleCreateOrder | fn-calls:1842 | lines:14/21(67%) | branches:1/6(17%)
   uncovered: 4-7, 10-12, 15-17 | uncovered branches: L3 err, L9 err, L14 err
*/
[FN+:1842]  1→func HandleCreateOrder(w http.ResponseWriter, r *http.Request) {
|:1842       2→	ctx := r.Context()
?:1842       3→	user, err := auth.GetUser(ctx)        [branch: error path never taken]
.            4→	if err != nil {
.            5→		http.Error(w, "unauthorized", 401)
.            6→		return
.            7→	}
|:1842       8→	body, err := io.ReadAll(r.Body)
?:1842       9→	if err != nil {                        [branch: error path never taken]
.           10→		http.Error(w, "bad request", 400)
.           11→		return
.           12→	}
|:1842      13→	var req CreateOrderRequest
?:1842      14→	if err := json.Unmarshal(body, &req); err != nil {  [branch: error path never taken]
.           15→		http.Error(w, "invalid JSON", 400)
.           16→		return
.           17→	}
|:1842      18→	order, err := svc.CreateOrder(ctx, user, req)
|:1842      19→	w.Header().Set("Content-Type", "application/json")
|:1842      20→	json.NewEncoder(w).Encode(order)
            21→}
```

#### TypeScript (Compact Tier -- large file batch scan)

```
// cov: | covered  . uncovered  ? partial branch
|     1→import { validateOrder, calculatePrice } from './validators';
|     2→import { Order, Result, Pricing } from './types';
      3→
[FN+]  4→export function processOrder(order: Order): Result {
|     5→  const validated = validateOrder(order);
?     6→  if (!validated) {
.     7→    throw new ValidationError('Invalid order');
.     8→  }
|     9→  const pricing = calculatePrice(order.items);
?    10→  if (pricing.discount > 0) {
.    11→    applyDiscount(pricing);
.    12→  } else {
.    13→    pricing.discount = 0;
.    14→  }
|    15→  return fulfillOrder(order, pricing);
     16→}
```

### 2.7 Format Selection Decision Tree

```
Context budget per line < 1 token?
  YES --> Summary block only (no per-line annotation)
  NO  --> continue

File > 800 lines OR multi-file batch (>3 files)?
  YES --> COMPACT tier
  NO  --> continue

File coverage > 85%?
  YES --> COMPACT tier (low annotation density makes richer format wasteful)
  NO  --> continue

Need hit counts or hot-path analysis?
  YES --> VERBOSE tier
  NO  --> continue

Default --> STANDARD tier
```

Auto-degradation rule: if rendering at the selected tier would exceed the token budget, step down one tier. Standard degrades to Compact. Verbose degrades to Standard, then to Compact.

---

## 3. Source Format Compatibility Ranking

This section ranks all 13 source coverage formats by their suitability as input to the recommended annotation format. The ranking combines three factors: LLM compatibility score (from D2), transformation tier (effort to convert to inline annotation), and branch data quality (essential for directional branch encoding).

### 3.1 Composite Ranking

| Rank | Source Format | LLM Score | Transform Tier | Branch Quality | Composite | Notes |
|------|-------------|-----------|---------------|----------------|-----------|-------|
| 1 | Codecov Custom JSON | 8.2/10 | Tier 2 | Ratio only ("M/N") | **A** | Most token-efficient; `"M/N"` maps directly to `[B:x/y]` |
| 2 | coverage.py JSON | 8.0/10 | Tier 1 | Arc pairs (directional) | **A** | `missing_lines` is the gold standard; arc pairs enable directional encoding |
| 3 | LCOV | 6.0/10 | Tier 1 | BRDA (opaque block IDs) | **A-** | Universal interchange; `DA:line,count` maps trivially; BRDA needs enrichment |
| 4 | Istanbul JSON (l-field) | 6.0/10 | Tier 1 | b array + branchMap type labels | **A-** | Richest branch semantics; subsetting `l`+`b` gives 93% token reduction |
| 5 | SimpleCov JSON | 7.8/10 | Tier 1 | 0.18+ branch types | **B+** | Line array is trivially iterable; branch data only in newer format |
| 6 | Go cover profile | 5.0/10 | Tier 1 | None | **B** | Most compact; block-range interpolation needed; no branch data at all |
| 7 | llvm-cov JSON | 4.8/10 | Tier 2 | Segments + branches array | **B** | Summary section is excellent; segment model needs stateful processing |
| 8 | JaCoCo XML | 4.8/10 | Tier 2 | mb/cb per line | **B-** | mi/ci model is semantically clear; XML verbosity is the only problem |
| 9 | Cobertura XML | 5.0/10 | Tier 2 | condition-coverage string | **B-** | "50% (1/2)" is human-readable; XML overhead is severe |
| 10 | Clover XML | 4.8/10 | Tier 2 | truecount/falsecount | **C+** | Best XML branch encoding; declining ecosystem support |
| 11 | V8 Coverage | 4.4/10 | Tier 3 | Block ranges (implicit) | **C** | Byte-offset model is most hostile to line-level reasoning |
| 12 | Istanbul JSON (full) | 6.0/10 | Tier 3 | Full branchMap | **C** | Paradox: richest semantics but 5,200-8,400 tokens for 100 lines |
| 13 | OpenCover XML | 4.2/10 | Tier 3 | BranchPoint with IL offsets | **D** | Deepest nesting, IL-level offsets meaningless for source reasoning |
| 14 | dotCover (export) | 4.2/10 | Tier 3 | Export-dependent | **D** | Binary primary format; export step required; undocumented schema |

### 3.2 Recommended Adapter Implementation Priority

For an annotation rendering pipeline, implement adapters in this order:

1. **Istanbul JSON (l-field subset)** -- covers Jest, Vitest, NYC, c8 (the entire JavaScript/TypeScript ecosystem). Extract `l` and `b`/`branchMap` fields; discard statementMap, fnMap. Istanbul's `branchMap.type` field ("if", "switch", "cond-expr") enables the richest directional branch encoding of any source format.

2. **LCOV** -- universal interchange format. Covers C/C++, and any language that exports to LCOV (Python via `coverage lcov`, Ruby via `simplecov-lcov`, Go via `gcov2lcov`). `DA:line,count` parsing is trivial. `BRDA` branch data requires AST enrichment for directional labels but ratio extraction is immediate.

3. **coverage.py JSON** -- covers the Python ecosystem. The `missing_lines` field maps directly to `.` gutter markers. The `missing_branches` arc pairs `[[from, to]]` enable directional branch encoding by identifying which line-to-line path was never taken.

4. **Go cover profile** -- covers the Go ecosystem. Block-range interpolation to per-line coverage is straightforward. No branch data available; partial-branch lines will use ratio-only fallback.

5. **Codecov Custom JSON** -- format-agnostic fallback. Any language can generate Codecov custom JSON. The `"M/N"` branch ratio maps directly to `[B:x/y]` but lacks directional data.

6. **Remaining formats** (JaCoCo, Cobertura, llvm-cov, SimpleCov, V8, Clover, OpenCover, dotCover) -- implement on demand based on user ecosystem.

### 3.3 The Istanbul Subsetting Optimization

A critical insight from D2 (the "Istanbul Paradox"): Istanbul JSON full format costs 5,200-8,400 tokens for a 100-line file, but the `l` (line hash) sub-field costs only 400-550 tokens -- a 93% reduction. The `b` (branch counts) field adds approximately 100-200 tokens for 8 branches.

The recommended preprocessing step for Istanbul JSON:

```typescript
// Input: full Istanbul coverage-final.json
// Output: compact { lines: {lineNum: count}, branches: {lineNum: {type, taken, total}} }
function subsetIstanbul(istanbul: IstanbulCoverage, filePath: string) {
  const file = istanbul[filePath];
  const lines = file.l;  // direct line-to-count hash
  const branches: Record<number, BranchInfo> = {};
  for (const [branchId, counts] of Object.entries(file.b)) {
    const branchMeta = file.branchMap[branchId];
    const total = counts.length;
    const taken = counts.filter(c => c > 0).length;
    branches[branchMeta.line] = {
      type: branchMeta.type,  // "if", "switch", "cond-expr"
      taken,
      total,
      details: counts  // [if-true-count, if-false-count]
    };
  }
  return { lines, branches };
}
```

This subset provides everything needed for Standard tier annotation: line coverage for gutter markers, branch ratios for `[B:x/y]`, and branch type labels for directional encoding.

---

## 4. Consolidated Design Principles

The following principles merge D0's 6 original principles with validated findings from D1 and D2. Each principle includes its evidence basis and implementation guidance.

### Principle 1: Co-location (Primary Principle)

**Statement**: Coverage information must be physically co-located on the same line as the source code it annotates.

**Evidence**: CoverUp (arXiv:2403.16218) demonstrated that "prompts that only indicate the starting line number at the beginning of the excerpt lead to tests that do not improve coverage." D1's annotation anchoring analysis (Section 4.3) confirmed both spatial and semantic anchoring operate through co-location. All 13 formats cataloged in D2 fail this principle -- none is co-located with source.

**Implementation**: The gutter marker (`|`, `.`, `?`) is placed in the leftmost character position of each annotated line, immediately adjacent to the line number.

### Principle 2: Token Efficiency Through Asymmetric Density

**Statement**: Covered lines receive minimal annotation (1 token); uncovered and partial-branch lines receive rich annotation (5-8 tokens). Annotation density is asymmetric by design.

**Evidence**: D0 established the token budget constraint (4-10 tokens/line average for 500-line files). D1's context rot analysis (Part 10) found that covered-line annotations are the "primary source of context rot in dense annotation" -- high-volume, semantically similar, low-signal content. The Chroma study confirmed performance degradation at 50K tokens, well before context window limits.

**Implementation**: The `|` gutter marker costs 1 token per covered line. Branch annotations cost 5-8 tokens but apply to only 5-15% of lines. For a 500-line file at 70% coverage: approximately 350 tokens (covered) + 150 tokens (uncovered) + 350 tokens (branch annotations on approximately 50 lines) = 850 tokens total.

### Principle 3: Universal Sparse Gutter (Eliminate Absence Ambiguity)

**Statement**: Every executable line must have a gutter marker. The absence of a marker is reserved for non-executable lines only.

**Evidence**: D1 Finding 3 established that universal annotation at sparse density outperforms selective annotation because "absence-means-covered requires an explicit convention that may be lost in context truncation." D1 Anti-Pattern 3 documented the failure mode of inconsistent annotation where missing markers are ambiguous. Codecov's GitHub Checks implementation proves the noise problem is real ("annotating every line would be extremely noisy") but the solution is sparse universal markers, not selective omission.

**Implementation**: All executable lines receive one of `|`, `.`, or `?`. Non-executable lines (blank lines, comments, closing braces) receive a space. No executable line is ever left unmarked.

### Principle 4: Prefix Placement (Exploit Attention Primacy)

**Statement**: Coverage annotation must appear in the prefix zone (left of line number), not the suffix zone (right of code content).

**Evidence**: D1 Finding 4 and Section 4.1 established that LLM attention patterns give greater weight to tokens early in a sequence. The Natural Language Outlines research (arXiv:2408.04820) confirmed that annotations partitioning code and appearing before code blocks "enable the reader to seamlessly switch between reading NL or code syntax." D1's comparison of prefix vs. suffix strategies found that prefix placement "primes" the LLM's interpretation of the line, while suffix placement requires cognitive redirection.

**Implementation**: The gutter marker is the first character on each line, before the line number padding. Branch annotations are the sole exception -- they appear as suffix annotations because they contain variable-length natural language that would disrupt column alignment if placed in the prefix zone.

### Principle 5: Directional Branch Encoding (Maximize Actionability)

**Statement**: Partial-branch annotations must specify which branch path was never taken, not just the ratio of taken/total branches.

**Evidence**: D1 Anti-Pattern 5 documented the failure mode: "An LLM seeing `[B:1/2]` knows that 1 of 2 branches was taken but cannot determine if the if-branch or the else-branch was never executed. Both branches require different tests." D1 Finding 2 declared directional branch annotation "the highest-value enhancement over any base format." The evidence chain: directional information determines test input structure; non-directional information only confirms a gap exists.

**Implementation**: Branch suffixes use natural-language direction phrases: `[branch: else never taken]`, `[branch: error path never taken]`, `[branch: both paths uncovered]`. When directional data is unavailable from the source format, fall back to ratio-only: `[branch: 1/2 taken]`.

### Principle 6: Mandatory Legend (Context Self-Sufficiency)

**Statement**: Every annotated file output must include a legend defining all marker semantics, even if the same legend was provided in a system prompt or prior file.

**Evidence**: D1 Finding 5: "LLMs cannot reliably infer coverage marker semantics from context alone -- especially for novel bracket codes that don't appear in standard training data." D1 Anti-Pattern 2 documented the failure mode of legendless annotation: novel symbols are not self-describing, and even familiar symbols (`+`/`-`) are ambiguous without context.

**Implementation**: The file header block always includes marker definitions. For multi-file contexts, each file gets its own header to ensure context-truncation resilience.

### Principle 7: Language-Agnostic Delimiters

**Statement**: Annotation delimiters must not conflict with any target programming language syntax.

**Evidence**: D1 Anti-Pattern 4 documented the failure of language-specific comment syntax (`//` for JS, `#` for Python) as annotation delimiters. D1 Section 4.4 analyzed syntactic mimicry risk and identified `[...]` bracket notation and single-character gutter markers as low-risk delimiters across all major languages.

**Implementation**: The `|`, `.`, `?` gutter characters and `[branch: ...]` suffix use no language-specific syntax. The `/* COV: ... */` header uses C-style block comments but is placed outside the annotated lines and is part of the header structure, not the per-line annotation.

### Principle 8: Graceful Tier Degradation

**Statement**: The annotation system must automatically degrade from Verbose to Standard to Compact based on available token budget, never exceeding the budget.

**Evidence**: D0 Section 4.4 established token budgets per file size. D1 Part 10 provided the annotation budget calculation framework and the format-selection-by-tokens-per-line table. The context rot research validated that exceeding token budgets degrades LLM performance more than reducing annotation richness.

**Implementation**: Calculate `max_annotation_overhead = available_budget - file_token_cost`. Divide by `file_lines` to get per-line budget. Select tier: < 1 token/line = summary only; 1-2 = Compact; 2-4 = Standard; 4-7 = Standard with block headers; > 7 = Verbose.

---

## 5. Design Decision Log

### Decision 1: Gutter Position -- Far-Left Before Line Number

**Decision**: Place the gutter marker at the far-left position (before the line number padding), not as a replacement for the arrow separator.

**Alternatives considered**: D1 Variant 1b (separator replacement, where `→` is replaced by `+`, `-`, `~`) had zero net token overhead. D0 Format A placed the marker before the line number.

**Evidence**: While Variant 1b's zero-overhead property is attractive, replacing the `→` separator eliminates a consistent structural element that LLMs use to parse the Read tool output format. The `→` arrow is a reliable delimiter between line number and content; replacing it with a coverage marker creates parsing ambiguity. Far-left placement preserves the arrow and creates a visually distinct "coverage band" on the left margin.

**Cost**: Approximately 1 additional token per line over Variant 1b's zero-overhead approach. For a 500-line file: approximately 500 tokens -- justified by the parsing reliability gain.

### Decision 2: Three Tiers Rather Than One Fixed Format

**Decision**: Specify three format tiers (Compact, Standard, Verbose) rather than a single fixed format.

**Alternatives considered**: D0's initial recommendation was Format B (Compact Codes) as the single default. D1's Strategy 7 (Density-Adaptive) proposed per-region mode switching within a single file.

**Evidence**: D1's real-world scenario analysis (Part 11) demonstrated that the same codebase warrants different formats for different tasks. The context rot research (Part 10) showed that token budget is the binding constraint. D1 Section 7.4's decision tree formalizes the selection logic. Strategy 7's per-region switching was rejected because inconsistent annotation density within a file "may be cognitively disorienting" (D1 Section 7.7 assessment).

**Benefit**: Format tier selection is file-level (consistent within a file) but task-adaptive across files.

### Decision 3: Natural-Language Branch Suffixes Rather Than Encoded Ratios

**Decision**: Use `[branch: else never taken]` rather than `[B:1/2 else-never]` as the branch annotation format for Standard tier.

**Alternatives considered**: D0's Format B used `[B:1/2]` ratio notation. D1 Strategy 2 proposed `[B:1/2 else-never]` as a compact directional encoding. D1 Strategy 5 proposed `[branch: else path never taken]` as a natural-language suffix.

**Evidence**: D1 Finding 2 established directional encoding as the "highest-value enhancement." The choice between compact (`[B:1/2 else-never]`) and natural-language (`[branch: else never taken]`) resolves in favor of natural language for Standard tier because: (a) LLMs have higher comprehension accuracy for natural language than abbreviations (D1 Section 4.1); (b) the token cost difference is small (approximately 2-3 tokens); (c) the natural-language form enables language-idiomatic descriptions (`error path never taken` for Go, `except never taken` for Python) that compact codes cannot express.

**Exception**: In Verbose tier, the bracket prefix `[B:1/2 else-never]` is used because it co-locates all coverage data in the prefix zone for maximum information density. The natural-language suffix remains available for additional context.

### Decision 4: `|` / `.` / `?` as Gutter Characters

**Decision**: Use pipe (`|`), dot (`.`), and question mark (`?`) as the three primary gutter characters.

**Alternatives considered**: D0 Format A used `+` / `-` / `~` (diff-convention). D1 explored `>` for hot paths and space for non-executable. IBM attolcov used `==>` and `-->`.

**Evidence**: The `+`/`-` convention from unified diff has the highest LLM training data exposure but creates semantic collision: an LLM encountering `+` and `-` before code lines may interpret the output as a diff rather than coverage annotation (D1 Section 4.4, syntactic mimicry risk). The `|` pipe for covered lines creates a visual "bar" of coverage along the left margin. The `.` dot for uncovered lines is visually sparse, drawing attention to the absence of coverage. The `?` for partial branches is semantically intuitive ("what happened here?").

**Tradeoff acknowledged**: `|` appears as bitwise OR in code, but in gutter position it is structurally distinguishable. `.` appears as property access but, again, gutter-only usage is unambiguous.

### Decision 5: Uncovered-Only Rich Annotation

**Decision**: Rich annotations (branch suffixes, hit counts) appear only on uncovered and partial-branch lines. Covered lines receive only the gutter character.

**Alternatives considered**: D1 Strategy 2 applied `[COV]` to every covered line. D1 Strategy 3 applied suffix annotations (`// @c:42`) to every line.

**Evidence**: D1 Part 10.1 (context rot analysis): "covered-line annotations are the primary source of context rot in dense annotation." A 500-line file at 70% coverage with `[COV]` on every covered line generates 1,050 tokens of noise. The same file with `|` gutter generates 350 tokens. The 700-token saving is spent on richer annotation for the uncovered lines where it provides actionable signal.

### Decision 6: Codecov Custom JSON as Ideal Source Format; Istanbul/LCOV as Practical Adapters

**Decision**: Identify Codecov Custom JSON as the theoretically optimal source format but prioritize Istanbul JSON (l-field) and LCOV adapter implementations for practical adoption.

**Alternatives considered**: Building exclusively for Codecov Custom JSON. Building for coverage.py JSON first.

**Evidence**: D2's LLM compatibility scores: Codecov Custom JSON 8.2/10, coverage.py JSON 8.0/10, SimpleCov 7.8/10, Istanbul and LCOV 6.0/10. However, D2's ecosystem analysis shows Istanbul JSON is generated by Jest, Vitest, NYC, and c8 -- the dominant JavaScript/TypeScript test runners. LCOV is the universal interchange format accepted by virtually every coverage tool. Codecov Custom JSON has the narrowest ecosystem adoption (only directly generated by custom tooling). Practical adapter priority must follow ecosystem adoption, not theoretical optimality.

---

## 6. Open Questions for Future Research

### Q1: Empirical Validation of Directional Branch Annotation

Does directional branch annotation (`[branch: else never taken]`) measurably improve LLM test generation accuracy compared to ratio-only annotation (`[B:1/2]`)? An ablation study comparing test generation accuracy on a CoverUp-style benchmark would validate or invalidate Decision 3.

**Estimated research effort**: 2 weeks (corpus preparation + LLM evaluation pipeline).
**Impact if validated**: Confirms the Standard tier design. If invalidated: Compact tier becomes the default and Standard tier simplifies to ratio-only.

### Q2: Token Overhead Empirical Measurement

The token estimates in this document are based on tokenization models and calculation. Empirical measurement against a 50-file corpus of real-world TypeScript, Python, and Go files at various coverage levels would validate or correct the overhead estimates for each tier.

**Key measurement**: Does the approximately 800-token overhead estimate for Standard tier on a 500-line file at 70% coverage hold in practice?

### Q3: Context Truncation Resilience

When a file is truncated by the context window (e.g., only lines 1-300 of a 500-line file are visible), how does each tier degrade? The file header legend is designed to appear at the top (high-attention zone) but function-specific coverage data in the Verbose tier may be lost if the target function is in the truncated region.

**Design implication**: Should a trailing coverage index be appended at the end of annotated files for truncation resilience?

### Q4: Multi-File Format Adaptation

For multi-file contexts (reading 3+ files in one prompt), should each file use its own tier based on per-file coverage density, or should all files use the same tier for consistency? D1 Section 11.5 proposed per-file adaptation but did not empirically test the cognitive cost of switching formats within a single prompt.

### Q5: LCOV Branch Semantic Enrichment

Can LCOV's opaque `BRDA:line,block,branch,taken` records be enriched with directional labels by cross-referencing against a parsed AST? If feasible, this would upgrade LCOV -- the most universal coverage format -- from ratio-only branch encoding to full directional encoding, eliminating the major weakness of the most widely available source format.

### Q6: Stale Coverage Indication

How should the format indicate that coverage data may be stale (source modified after last test run)? D1 Anti-Pattern 7 proposed a `[NEW]` marker for lines added after coverage collection, but the implementation requires source-level diff tracking between the coverage collection point and the current file state.

### Q7: Execution Trace Integration

D1 Part 9 explored composing coverage annotation with TestWeaver-style execution trace annotation (`# (1) order={id:123}; validated=true`). The unified format achieves 68% line coverage in test generation benchmarks. Should the annotation specification include a formal grammar extension for execution trace data, or should trace annotation be a separate layer?

---

*Synthesis completed by Fanin Knowledge Synthesizer*
*Sources: D0 (0-research-seed.md), D1 (1-inline-annotation-design.md), D2 (1-coverage-format-taxonomy.md)*
*Total source material: approximately 4,800 lines across 3 documents*
*Cluster: Format Design & Representation (Cluster 1 of the llm-code-coverage-representation tree)*
