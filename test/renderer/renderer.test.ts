import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IstanbulAdapter } from '../../src/adapters/istanbul.js';
import { renderAnnotatedSource } from '../../src/renderer/renderer.js';

const COV_FIXTURE = resolve(import.meta.dirname, '../fixtures/coverage-final.json');
const SRC_FIXTURE = resolve(import.meta.dirname, '../fixtures/utils.ts');

describe('LNCAF Renderer', () => {
  it('renders plain output without coverage', () => {
    const source = ['const x = 1;', 'const y = 2;', 'export { x, y };'];
    const output = renderAnnotatedSource(source, null);

    expect(output).toContain('1->const x = 1;');
    expect(output).toContain('2->const y = 2;');
    expect(output).toContain('3->export { x, y };');
  });

  it('renders compact tier with correct gutter markers', async () => {
    const adapter = new IstanbulAdapter();
    const covContent = readFileSync(COV_FIXTURE, 'utf-8');
    const map = await adapter.parse(COV_FIXTURE, covContent);
    const coverage = map.get('/project/src/utils.ts')!;

    const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, { tier: 'compact' });

    // Should have legend
    expect(output).toContain('// cov: | covered  . uncovered  ? partial branch');

    // Line 1: covered function entry
    expect(output).toMatch(/[|?]\s+1->/);

    // Line 4: uncovered (throw)
    expect(output).toMatch(/\.\s+4->/);

    // Line 12: covered (return)
    expect(output).toMatch(/\|\s+12->/);
  });

  it('renders standard tier with branch annotations', async () => {
    const adapter = new IstanbulAdapter();
    const covContent = readFileSync(COV_FIXTURE, 'utf-8');
    const map = await adapter.parse(COV_FIXTURE, covContent);
    const coverage = map.get('/project/src/utils.ts')!;

    const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, { tier: 'standard' });

    // Should have standard header with file name and stats
    expect(output).toContain('/* COV:');
    expect(output).toContain('lines:');
    expect(output).toContain('branches:');

    // Should have function marker
    expect(output).toContain('[FN+]');

    // Should have branch annotations
    expect(output).toMatch(/\[branch:.*never taken\]/);

    // Should have uncovered markers (.)
    expect(output).toContain('.');
  });

  it('renders verbose tier with hit counts', async () => {
    const adapter = new IstanbulAdapter();
    const covContent = readFileSync(COV_FIXTURE, 'utf-8');
    const map = await adapter.parse(COV_FIXTURE, covContent);
    const coverage = map.get('/project/src/utils.ts')!;

    const sourceLines = readFileSync(SRC_FIXTURE, 'utf-8').split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, {
      tier: 'verbose',
      showHitCounts: true,
    });

    // Should include hit counts
    expect(output).toContain('[FN+:42]');
  });
});
