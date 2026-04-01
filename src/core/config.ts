/**
 * covcat configuration loader.
 * Reads covcat.yml from project root and validates with zod.
 */

import { z } from 'zod';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { AnnotationTier, StalenessMode, StalenessCheckLevel } from './types.js';

const CovcatConfigSchema = z.object({
  coverage: z.object({
    enabled: z.boolean().default(true),
    defaultFormat: z.enum(['compact', 'standard', 'verbose']).default('standard'),
    showCoveredLines: z.boolean().default(true),
    showHitCounts: z.boolean().default(false),
    showBranchDetails: z.boolean().default(true),
    maxAnnotationTokensBudget: z.number().min(0).default(0),
    stalenessMode: z.enum(['warn-and-show', 'warn-and-hide', 'silent-hide', 'error']).default('warn-and-show'),
    stalenessCheckLevel: z.enum(['mtime', 'linecount', 'hash']).default('mtime'),

    discovery: z.object({
      maxWalkDepth: z.number().min(1).max(20).default(10),
      additionalCandidates: z.array(z.string()).default([]),
      coveragePath: z.string().optional(),
    }).default({}),

    daemon: z.object({
      enabled: z.boolean().default(true),
      socketPath: z.string().optional(),
      watchFiles: z.boolean().default(true),
      cache: z.object({
        maxEntries: z.number().min(10).default(500),
        maxMemoryMB: z.number().min(16).default(128),
      }).default({}),
    }).default({}),
  }).default({}),
});

export type CovcatConfig = z.infer<typeof CovcatConfigSchema>;

export interface ResolvedConfig {
  tier: AnnotationTier;
  showCoveredLines: boolean;
  showHitCounts: boolean;
  showBranchDetails: boolean;
  maxTokenBudget: number;
  stalenessMode: StalenessMode;
  stalenessCheckLevel: StalenessCheckLevel;
  discoveryMaxDepth: number;
  additionalCandidates: string[];
  coveragePath: string | undefined;
  daemon: {
    enabled: boolean;
    socketPath: string;
    watchFiles: boolean;
    cacheMaxEntries: number;
    cacheMaxMemoryMB: number;
  };
}

const CONFIG_FILENAMES = ['covcat.yml', 'covcat.yaml', '.covcat.yml', '.covcat.yaml'];

/**
 * Walk up from startDir to find project root containing a config file.
 */
export function findConfigFile(startDir: string): string | null {
  let dir = resolve(startDir);
  const root = resolve('/');
  let depth = 0;

  while (dir !== root && depth < 20) {
    for (const name of CONFIG_FILENAMES) {
      const candidate = resolve(dir, name);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    dir = dirname(dir);
    depth++;
  }
  return null;
}

/**
 * Find project root by looking for common manifest files.
 */
export function findProjectRoot(startDir: string): string {
  const manifests = [
    'package.json', 'go.mod', 'Cargo.toml', 'pyproject.toml',
    'pom.xml', 'build.gradle', 'Gemfile', 'setup.py', 'setup.cfg',
  ];
  let dir = resolve(startDir);
  const root = resolve('/');
  let depth = 0;

  while (dir !== root && depth < 20) {
    for (const manifest of manifests) {
      if (existsSync(resolve(dir, manifest))) {
        return dir;
      }
    }
    dir = dirname(dir);
    depth++;
  }
  return startDir;
}

function defaultSocketPath(projectRoot: string): string {
  return resolve(projectRoot, '.covcat', 'daemon.sock');
}

export function loadConfig(startDir: string): ResolvedConfig {
  const projectRoot = findProjectRoot(startDir);
  const configFile = findConfigFile(startDir);

  let raw: unknown = {};
  if (configFile) {
    try {
      const content = readFileSync(configFile, 'utf-8');
      raw = parseYaml(content) ?? {};
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Failed to parse config ${configFile}: ${msg}`);
    }
  }

  const parsed = CovcatConfigSchema.parse(raw);
  const c = parsed.coverage;

  return {
    tier: c.defaultFormat,
    showCoveredLines: c.showCoveredLines,
    showHitCounts: c.showHitCounts,
    showBranchDetails: c.showBranchDetails,
    maxTokenBudget: c.maxAnnotationTokensBudget,
    stalenessMode: c.stalenessMode,
    stalenessCheckLevel: c.stalenessCheckLevel,
    discoveryMaxDepth: c.discovery.maxWalkDepth,
    additionalCandidates: c.discovery.additionalCandidates,
    coveragePath: c.discovery.coveragePath,
    daemon: {
      enabled: c.daemon.enabled,
      socketPath: c.daemon.socketPath ?? defaultSocketPath(projectRoot),
      watchFiles: c.daemon.watchFiles,
      cacheMaxEntries: c.daemon.cache.maxEntries,
      cacheMaxMemoryMB: c.daemon.cache.maxMemoryMB,
    },
  };
}
