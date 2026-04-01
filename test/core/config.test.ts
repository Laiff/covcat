import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { findConfigFile, findProjectRoot, loadConfig } from '../../src/core/config.js';

describe('findConfigFile', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'covcat-config-test-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns null when no config file exists', () => {
    const result = findConfigFile(tempDir);
    expect(result).toBeNull();
  });

  it('finds covcat.yml in the start directory', () => {
    const configPath = join(tempDir, 'covcat.yml');
    writeFileSync(configPath, 'coverage:\n  enabled: true\n');
    const result = findConfigFile(tempDir);
    expect(result).toBe(configPath);
  });

  it('finds covcat.yaml variant', () => {
    const configPath = join(tempDir, 'covcat.yaml');
    writeFileSync(configPath, 'coverage:\n  enabled: true\n');
    const result = findConfigFile(tempDir);
    expect(result).toBe(configPath);
  });

  it('finds .covcat.yml dotfile variant', () => {
    const configPath = join(tempDir, '.covcat.yml');
    writeFileSync(configPath, 'coverage:\n  enabled: true\n');
    const result = findConfigFile(tempDir);
    expect(result).toBe(configPath);
  });

  it('finds .covcat.yaml dotfile variant', () => {
    const configPath = join(tempDir, '.covcat.yaml');
    writeFileSync(configPath, 'coverage:\n  enabled: true\n');
    const result = findConfigFile(tempDir);
    expect(result).toBe(configPath);
  });

  it('walks up directories to find config', () => {
    const configPath = join(tempDir, 'covcat.yml');
    writeFileSync(configPath, 'coverage:\n  enabled: true\n');
    const nestedDir = join(tempDir, 'a', 'b', 'c');
    mkdirSync(nestedDir, { recursive: true });
    const result = findConfigFile(nestedDir);
    expect(result).toBe(configPath);
  });

  it('prefers covcat.yml over other variants at same level', () => {
    writeFileSync(join(tempDir, 'covcat.yml'), 'coverage:\n  enabled: true\n');
    writeFileSync(join(tempDir, 'covcat.yaml'), 'coverage:\n  enabled: false\n');
    const result = findConfigFile(tempDir);
    expect(result).toBe(join(tempDir, 'covcat.yml'));
  });
});

describe('findProjectRoot', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'covcat-root-test-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('finds root by package.json', () => {
    writeFileSync(join(tempDir, 'package.json'), '{}');
    const nestedDir = join(tempDir, 'src', 'lib');
    mkdirSync(nestedDir, { recursive: true });
    const result = findProjectRoot(nestedDir);
    expect(result).toBe(tempDir);
  });

  it('finds root by go.mod', () => {
    writeFileSync(join(tempDir, 'go.mod'), 'module example');
    const nestedDir = join(tempDir, 'internal', 'pkg');
    mkdirSync(nestedDir, { recursive: true });
    const result = findProjectRoot(nestedDir);
    expect(result).toBe(tempDir);
  });

  it('finds root by Cargo.toml', () => {
    writeFileSync(join(tempDir, 'Cargo.toml'), '[package]');
    const result = findProjectRoot(tempDir);
    expect(result).toBe(tempDir);
  });

  it('finds root by pyproject.toml', () => {
    writeFileSync(join(tempDir, 'pyproject.toml'), '[project]');
    const result = findProjectRoot(tempDir);
    expect(result).toBe(tempDir);
  });

  it('returns startDir when no manifest found', () => {
    const nestedDir = join(tempDir, 'no', 'manifest');
    mkdirSync(nestedDir, { recursive: true });
    const result = findProjectRoot(nestedDir);
    expect(result).toBe(nestedDir);
  });
});

describe('loadConfig', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'covcat-loadconfig-test-'));
    // Create a package.json so findProjectRoot works
    writeFileSync(join(tempDir, 'package.json'), '{}');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns all defaults when no config file exists', () => {
    const config = loadConfig(tempDir);
    expect(config.tier).toBe('standard');
    expect(config.showCoveredLines).toBe(true);
    expect(config.showHitCounts).toBe(false);
    expect(config.showBranchDetails).toBe(true);
    expect(config.maxTokenBudget).toBe(0);
    expect(config.stalenessMode).toBe('warn-and-show');
    expect(config.stalenessCheckLevel).toBe('mtime');
    expect(config.discoveryMaxDepth).toBe(10);
    expect(config.additionalCandidates).toEqual([]);
    expect(config.coveragePath).toBeUndefined();
    expect(config.daemon.enabled).toBe(true);
    expect(config.daemon.watchFiles).toBe(true);
    expect(config.daemon.cacheMaxEntries).toBe(500);
    expect(config.daemon.cacheMaxMemoryMB).toBe(128);
  });

  it('loads valid covcat.yml with custom values', () => {
    const yamlContent = `
coverage:
  enabled: true
  defaultFormat: verbose
  showCoveredLines: false
  showHitCounts: true
  showBranchDetails: false
  maxAnnotationTokensBudget: 5000
  stalenessMode: error
  stalenessCheckLevel: hash
  discovery:
    maxWalkDepth: 5
    additionalCandidates:
      - custom/coverage.json
    coveragePath: explicit/coverage.json
  daemon:
    enabled: false
    socketPath: /tmp/test.sock
    watchFiles: false
    cache:
      maxEntries: 100
      maxMemoryMB: 64
`;
    writeFileSync(join(tempDir, 'covcat.yml'), yamlContent);
    const config = loadConfig(tempDir);

    expect(config.tier).toBe('verbose');
    expect(config.showCoveredLines).toBe(false);
    expect(config.showHitCounts).toBe(true);
    expect(config.showBranchDetails).toBe(false);
    expect(config.maxTokenBudget).toBe(5000);
    expect(config.stalenessMode).toBe('error');
    expect(config.stalenessCheckLevel).toBe('hash');
    expect(config.discoveryMaxDepth).toBe(5);
    expect(config.additionalCandidates).toEqual(['custom/coverage.json']);
    expect(config.coveragePath).toBe('explicit/coverage.json');
    expect(config.daemon.enabled).toBe(false);
    expect(config.daemon.socketPath).toBe('/tmp/test.sock');
    expect(config.daemon.watchFiles).toBe(false);
    expect(config.daemon.cacheMaxEntries).toBe(100);
    expect(config.daemon.cacheMaxMemoryMB).toBe(64);
  });

  it('loads empty config and returns defaults', () => {
    writeFileSync(join(tempDir, 'covcat.yml'), '{}');
    const config = loadConfig(tempDir);
    expect(config.tier).toBe('standard');
    expect(config.showCoveredLines).toBe(true);
    expect(config.daemon.enabled).toBe(true);
  });

  it('loads config with partial coverage section', () => {
    writeFileSync(join(tempDir, 'covcat.yml'), 'coverage:\n  defaultFormat: compact\n');
    const config = loadConfig(tempDir);
    expect(config.tier).toBe('compact');
    expect(config.showCoveredLines).toBe(true); // default
    expect(config.daemon.enabled).toBe(true);   // default
  });

  it('throws on malformed YAML', () => {
    writeFileSync(join(tempDir, 'covcat.yml'), ':::invalid yaml: [[[');
    expect(() => loadConfig(tempDir)).toThrow('Failed to parse config');
  });

  it('throws on invalid tier value (zod validation)', () => {
    writeFileSync(join(tempDir, 'covcat.yml'), 'coverage:\n  defaultFormat: invalid-tier\n');
    expect(() => loadConfig(tempDir)).toThrow();
  });

  it('uses default socket path when not specified', () => {
    const config = loadConfig(tempDir);
    const expectedSocketPath = resolve(tempDir, '.covcat', 'daemon.sock');
    expect(config.daemon.socketPath).toBe(expectedSocketPath);
  });

  it('loads config from nested subdirectory', () => {
    writeFileSync(join(tempDir, 'covcat.yml'), 'coverage:\n  defaultFormat: verbose\n');
    const nestedDir = join(tempDir, 'src', 'deep');
    mkdirSync(nestedDir, { recursive: true });
    const config = loadConfig(nestedDir);
    expect(config.tier).toBe('verbose');
  });
});
