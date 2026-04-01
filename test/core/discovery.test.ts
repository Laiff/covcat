import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { discoverCoverage } from '../../src/core/discovery.js';

describe('discoverCoverage', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'covcat-discovery-test-'));
    // Create package.json so findProjectRoot resolves to tempDir
    writeFileSync(join(tempDir, 'package.json'), '{}');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns null when no coverage file found', () => {
    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');
    const result = discoverCoverage(sourceFile);
    expect(result).toBeNull();
  });

  it('returns coverage when explicit path is provided and exists', () => {
    const coverageDir = join(tempDir, 'coverage');
    mkdirSync(coverageDir, { recursive: true });
    const coveragePath = join(coverageDir, 'coverage-final.json');
    writeFileSync(coveragePath, '{}');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, coveragePath);
    expect(result).not.toBeNull();
    expect(result!.filePath).toBe(coveragePath);
    expect(result!.format).toBe('istanbul-json');
    expect(result!.mtime).toBeInstanceOf(Date);
  });

  it('returns null when explicit path does not exist', () => {
    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, '/nonexistent/coverage.json');
    expect(result).toBeNull();
  });

  it('discovers coverage/coverage-final.json automatically', () => {
    const coverageDir = join(tempDir, 'coverage');
    mkdirSync(coverageDir, { recursive: true });
    writeFileSync(join(coverageDir, 'coverage-final.json'), '{}');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile);
    expect(result).not.toBeNull();
    expect(result!.filePath).toBe(join(coverageDir, 'coverage-final.json'));
    expect(result!.format).toBe('istanbul-json');
  });

  it('discovers coverage/lcov.info automatically', () => {
    const coverageDir = join(tempDir, 'coverage');
    mkdirSync(coverageDir, { recursive: true });
    writeFileSync(join(coverageDir, 'lcov.info'), 'SF:file.ts\nend_of_record\n');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile);
    expect(result).not.toBeNull();
    expect(result!.filePath).toBe(join(coverageDir, 'lcov.info'));
    expect(result!.format).toBe('lcov');
  });

  it('prefers Istanbul over LCOV when both exist', () => {
    const coverageDir = join(tempDir, 'coverage');
    mkdirSync(coverageDir, { recursive: true });
    writeFileSync(join(coverageDir, 'coverage-final.json'), '{}');
    writeFileSync(join(coverageDir, 'lcov.info'), 'SF:file.ts\nend_of_record\n');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('istanbul-json');
  });

  it('checks additionalCandidates before standard locations', () => {
    // Create a custom coverage file
    const customDir = join(tempDir, 'custom');
    mkdirSync(customDir, { recursive: true });
    writeFileSync(join(customDir, 'my-coverage.json'), '{}');

    // Also create a standard location
    const coverageDir = join(tempDir, 'coverage');
    mkdirSync(coverageDir, { recursive: true });
    writeFileSync(join(coverageDir, 'coverage-final.json'), '{}');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, undefined, ['custom/my-coverage.json']);
    expect(result).not.toBeNull();
    expect(result!.filePath).toBe(join(customDir, 'my-coverage.json'));
  });

  it('detects lcov format by path for explicit lcov.info', () => {
    const coveragePath = join(tempDir, 'lcov.info');
    writeFileSync(coveragePath, 'SF:file.ts\nend_of_record\n');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, coveragePath);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('lcov');
  });

  it('detects xml format by path for explicit coverage.xml', () => {
    const coveragePath = join(tempDir, 'coverage.xml');
    writeFileSync(coveragePath, '<coverage />');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, coveragePath);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('cobertura-xml');
  });

  it('detects jacoco format by path for jacoco.xml', () => {
    const coveragePath = join(tempDir, 'jacoco.xml');
    writeFileSync(coveragePath, '<report />');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, coveragePath);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('jacoco-xml');
  });

  it('detects go-cover format by path for coverage.out', () => {
    const coveragePath = join(tempDir, 'coverage.out');
    writeFileSync(coveragePath, 'mode: set\n');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, coveragePath);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('go-cover');
  });

  it('returns unknown format for unrecognized file type', () => {
    const coveragePath = join(tempDir, 'coverage.dat');
    writeFileSync(coveragePath, 'some data');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile, coveragePath);
    expect(result).not.toBeNull();
    expect(result!.format).toBe('unknown');
  });

  it('discovers .nyc_output/coverage-final.json', () => {
    const nycDir = join(tempDir, '.nyc_output');
    mkdirSync(nycDir, { recursive: true });
    writeFileSync(join(nycDir, 'coverage-final.json'), '{}');

    const sourceFile = join(tempDir, 'src', 'app.ts');
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(sourceFile, 'export const x = 1;');

    const result = discoverCoverage(sourceFile);
    expect(result).not.toBeNull();
    expect(result!.filePath).toBe(join(nycDir, 'coverage-final.json'));
    expect(result!.format).toBe('istanbul-json');
  });
});
