#!/usr/bin/env node
/**
 * covcat - LLM-native coverage-annotated file viewer.
 * Renders source files with LNCAF coverage annotation format.
 *
 * Usage:
 *   covcat <file>                  Show coverage-annotated file
 *   covcat daemon start            Start the covcat daemon
 *   covcat daemon stop             Stop the covcat daemon
 *   covcat daemon status           Check daemon status
 */

import { Command } from 'commander';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadConfig, findProjectRoot } from './core/config.js';
import { runPipeline } from './cli/pipeline.js';
import { DaemonClient, DaemonServer } from './daemon/server.js';
import type { AnnotationTier } from './core/types.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { version: string };

const program = new Command();

program
  .name('covcat')
  .description('LLM-native coverage-annotated file viewer. Renders LNCAF format.')
  .version(pkg.version);

// ── Main command: covcat <file> ─────────────────────────────────

program
  .argument('[file]', 'Source file to annotate with coverage')
  .option('-f, --format <tier>', 'Annotation tier: compact, standard, verbose')
  .option('-c, --coverage <path>', 'Explicit coverage file path')
  .option('--no-branches', 'Hide branch detail annotations')
  .option('--hit-counts', 'Show hit counts (verbose tier)')
  .option('--no-daemon', 'Skip daemon, always parse directly')
  .action(async (file: string | undefined, opts: Record<string, unknown>) => {
    if (!file) {
      program.help();
      return;
    }

    const absFile = resolve(file);
    if (!existsSync(absFile)) {
      console.error(`Error: File not found: ${absFile}`);
      process.exit(1);
    }

    const coveragePath = opts.coverage as string | undefined;
    const showBranches = opts.branches !== false;
    const showHitCounts = !!opts.hitCounts;
    const useDaemon = opts.daemon !== false;

    // Try config
    let config;
    try {
      config = loadConfig(absFile);
    } catch (err) {
      console.error(`Config warning: ${err instanceof Error ? err.message : err}`);
      config = null;
    }

    // Resolve tier: CLI flag > config > default
    const tier: AnnotationTier = (opts.format as AnnotationTier | undefined) ?? config?.tier ?? 'standard';

    // Try daemon first
    if (useDaemon && config?.daemon.enabled) {
      const client = new DaemonClient(config.daemon.socketPath);
      if (await client.isRunning()) {
        try {
          const response = await client.send({
            type: 'annotate',
            filePath: absFile,
            tier,
            coveragePath,
          });

          if (response.ok && response.data) {
            process.stdout.write(response.data);
            if (response.parseTime !== undefined) {
              process.stderr.write(
                `\n// covcat: ${response.cached ? 'cache hit' : 'parsed'} in ${response.parseTime}ms\n`
              );
            }
            return;
          }
        } catch {
          // Daemon unavailable, fall through to direct pipeline
        }
      }
    }

    // Direct pipeline (no daemon)
    try {
      const result = await runPipeline(absFile, {
        tier,
        coveragePath: coveragePath ?? config?.coveragePath,
        additionalCandidates: config?.additionalCandidates,
        maxDepth: config?.discoveryMaxDepth,
        showBranchDetails: showBranches,
        showHitCounts,
      });

      process.stdout.write(result.output);

      if (result.hasCoverage && result.summary) {
        process.stderr.write(
          `\n// covcat: ${result.summary.linePct}% lines (${result.summary.linesCovered}/${result.summary.linesTotal}) | ${result.parseTimeMs}ms\n`
        );
      } else {
        process.stderr.write(`\n// covcat: no coverage data found | ${result.parseTimeMs}ms\n`);
      }
    } catch (err) {
      console.error(`Error: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    }
  });

// ── Daemon subcommands ──────────────────────────────────────────

const daemon = program.command('daemon').description('Manage the covcat daemon');

daemon
  .command('start')
  .description('Start the covcat daemon for fast cached evaluation')
  .option('--foreground', 'Run in foreground (don\'t daemonize)')
  .action(async (opts: Record<string, unknown>) => {
    const cwd = process.cwd();
    const config = loadConfig(cwd);

    if (opts.foreground) {
      const server = new DaemonServer(config);
      console.log(`covcat daemon starting on ${config.daemon.socketPath}`);

      process.on('SIGINT', async () => {
        console.log('\ncovcat daemon stopping...');
        await server.stop();
        process.exit(0);
      });

      process.on('SIGTERM', async () => {
        await server.stop();
        process.exit(0);
      });

      await server.start();
      console.log(`covcat daemon running (PID ${process.pid})`);
    } else {
      // Spawn as background process
      const { spawn } = await import('node:child_process');
      const child = spawn(
        process.execPath,
        [...process.execArgv, fileURLToPath(import.meta.url), 'daemon', 'start', '--foreground'],
        {
          detached: true,
          stdio: 'ignore',
          cwd,
        },
      );
      child.unref();
      console.log(`covcat daemon started (PID ${child.pid})`);
    }
  });

daemon
  .command('stop')
  .description('Stop the covcat daemon')
  .action(async () => {
    const cwd = process.cwd();
    const config = loadConfig(cwd);
    const client = new DaemonClient(config.daemon.socketPath);

    if (!(await client.isRunning())) {
      console.log('covcat daemon is not running');
      return;
    }

    try {
      await client.send({ type: 'shutdown' });
      console.log('covcat daemon stopped');
    } catch {
      // Force kill via PID file
      const pidFile = config.daemon.socketPath + '.pid';
      if (existsSync(pidFile)) {
        const pid = parseInt(readFileSync(pidFile, 'utf-8').trim(), 10);
        try {
          process.kill(pid, 'SIGTERM');
          console.log(`covcat daemon killed (PID ${pid})`);
        } catch {
          console.log('covcat daemon is not running');
        }
      }
    }
  });

daemon
  .command('status')
  .description('Check covcat daemon status')
  .action(async () => {
    const cwd = process.cwd();
    const config = loadConfig(cwd);
    const client = new DaemonClient(config.daemon.socketPath);

    if (!(await client.isRunning())) {
      console.log('covcat daemon: not running');
      return;
    }

    try {
      const response = await client.send({ type: 'status' });
      if (response.ok && response.data) {
        const status = JSON.parse(response.data);
        console.log(`covcat daemon: running`);
        console.log(`  PID:          ${status.pid}`);
        console.log(`  Cache size:   ${status.cacheSize} entries`);
        console.log(`  Memory:       ${status.memoryMB} MB`);
        console.log(`  Watched:      ${status.watchedPaths} files`);
      }
    } catch (err) {
      console.log(`covcat daemon: error communicating - ${err instanceof Error ? err.message : err}`);
    }
  });

// Import helper for ESM
function fileURLToPath(url: string): string {
  if (url.startsWith('file://')) {
    return new URL(url).pathname;
  }
  return url;
}

program.parse();
