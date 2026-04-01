import { describe, it, expect } from 'vitest';
import { detectFormat, getAdapter, detectAndGetAdapter } from '../../src/adapters/detect.js';

describe('detectFormat', () => {
  it('detects LCOV format by file extension .info', () => {
    expect(detectFormat('coverage/lcov.info', '')).toBe('lcov');
  });

  it('detects LCOV format by file extension .lcov', () => {
    expect(detectFormat('coverage.lcov', '')).toBe('lcov');
  });

  it('detects LCOV format by TN: content prefix', () => {
    expect(detectFormat('coverage.txt', 'TN:test_suite\nSF:/src/app.ts')).toBe('lcov');
  });

  it('detects LCOV format by SF: content marker', () => {
    expect(detectFormat('coverage.dat', 'some header\nSF:/src/app.ts')).toBe('lcov');
  });

  it('detects Istanbul JSON format', () => {
    expect(detectFormat('coverage-final.json', '{"statementMap"')).toBe('istanbul-json');
  });

  it('detects Istanbul JSON format by "s": marker', () => {
    expect(detectFormat('coverage.json', '{"s":')).toBe('istanbul-json');
  });

  it('returns unknown for unrecognized format', () => {
    expect(detectFormat('coverage.xml', '<coverage>')).toBe('unknown');
  });

  it('returns unknown for empty content with non-matching extension', () => {
    expect(detectFormat('data.txt', '')).toBe('unknown');
  });
});

describe('getAdapter', () => {
  it('returns LcovAdapter for lcov format', () => {
    const adapter = getAdapter('lcov');
    expect(adapter).not.toBeNull();
    expect(adapter!.format).toBe('lcov');
  });

  it('returns IstanbulAdapter for istanbul-json format', () => {
    const adapter = getAdapter('istanbul-json');
    expect(adapter).not.toBeNull();
    expect(adapter!.format).toBe('istanbul-json');
  });

  it('returns null for unknown format', () => {
    expect(getAdapter('unknown')).toBeNull();
  });

  it('returns null for unsupported format', () => {
    expect(getAdapter('cobertura-xml')).toBeNull();
  });
});

describe('detectAndGetAdapter', () => {
  it('returns LCOV adapter for .info file', () => {
    const adapter = detectAndGetAdapter('lcov.info', 'TN:');
    expect(adapter).not.toBeNull();
    expect(adapter!.format).toBe('lcov');
  });

  it('returns Istanbul adapter for .json file with statementMap', () => {
    const adapter = detectAndGetAdapter('coverage-final.json', '{"statementMap"');
    expect(adapter).not.toBeNull();
    expect(adapter!.format).toBe('istanbul-json');
  });

  it('returns null for unrecognized format', () => {
    const adapter = detectAndGetAdapter('coverage.xml', '<coverage>');
    expect(adapter).toBeNull();
  });
});
