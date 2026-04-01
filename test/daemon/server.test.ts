import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DaemonServer, DaemonClient } from '../../src/daemon/server.js';
import type { ResolvedConfig } from '../../src/core/config.js';

function makeConfig(socketPath: string): ResolvedConfig {
  return {
    tier: 'standard',
    showCoveredLines: true,
    showHitCounts: false,
    showBranchDetails: true,
    maxTokenBudget: 0,
    stalenessMode: 'warn-and-show',
    stalenessCheckLevel: 'mtime',
    discoveryMaxDepth: 10,
    additionalCandidates: [],
    coveragePath: undefined,
    daemon: {
      enabled: true,
      socketPath,
      watchFiles: false,
      cacheMaxEntries: 100,
      cacheMaxMemoryMB: 64,
    },
  };
}

describe('DaemonServer', () => {
  let tmpDir: string;
  let socketPath: string;
  let server: DaemonServer;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'covcat-daemon-'));
    socketPath = join(tmpDir, 'daemon.sock');
  });

  afterEach(async () => {
    try {
      await server?.stop();
    } catch {
      // server may already be stopped
    }
    rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('start/stop lifecycle', () => {
    it('creates socket and PID file on start', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);

      await server.start();

      expect(existsSync(socketPath)).toBe(true);
      expect(existsSync(socketPath + '.pid')).toBe(true);

      const pid = readFileSync(socketPath + '.pid', 'utf-8').trim();
      expect(parseInt(pid, 10)).toBe(process.pid);
    });

    it('cleans up socket and PID file on stop', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);

      await server.start();
      expect(existsSync(socketPath)).toBe(true);

      await server.stop();

      expect(existsSync(socketPath)).toBe(false);
      expect(existsSync(socketPath + '.pid')).toBe(false);
    });

    it('removes stale socket file on start', async () => {
      // Create a stale socket file
      writeFileSync(socketPath, 'stale');

      const config = makeConfig(socketPath);
      server = new DaemonServer(config);

      await server.start();
      expect(existsSync(socketPath)).toBe(true);
    });

    it('creates socket parent directory if missing', async () => {
      const nestedPath = join(tmpDir, 'nested', 'dir', 'daemon.sock');
      const config = makeConfig(nestedPath);
      server = new DaemonServer(config);

      await server.start();
      expect(existsSync(nestedPath)).toBe(true);
    });

    it('stop is safe to call when not started', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);

      // Should not throw
      await server.stop();
    });
  });

  describe('status request', () => {
    it('returns pid, cache size, and memory usage', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({ type: 'status' });

      expect(response.ok).toBe(true);
      expect(response.data).toBeDefined();

      const data = JSON.parse(response.data!);
      expect(data.pid).toBe(process.pid);
      expect(data.cacheSize).toBe(0);
      expect(data.memoryMB).toBeDefined();
      expect(data.watchedPaths).toBe(0);
    });
  });

  describe('invalidate request', () => {
    it('accepts invalidate with specific file path', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({
        type: 'invalidate',
        filePath: '/some/path.json',
      });

      expect(response.ok).toBe(true);
    });

    it('accepts invalidate without file path (clears all)', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({ type: 'invalidate' });

      expect(response.ok).toBe(true);
    });
  });

  describe('annotate request', () => {
    it('returns annotated output for a file with coverage', async () => {
      const covFixture = join(import.meta.dirname, '..', 'fixtures', 'coverage-final.json');
      const srcFixture = join(import.meta.dirname, '..', 'fixtures', 'utils.ts');

      const config = makeConfig(socketPath);
      config.coveragePath = covFixture;
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({
        type: 'annotate',
        filePath: srcFixture,
        coveragePath: covFixture,
      });

      expect(response.ok).toBe(true);
      expect(response.data).toBeDefined();
      expect(response.cached).toBe(false);
      expect(response.parseTime).toBeGreaterThanOrEqual(0);
    });

    it('returns plain output when no coverage found', async () => {
      const srcFile = join(tmpDir, 'standalone.ts');
      writeFileSync(srcFile, 'const x = 1;\n');

      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({
        type: 'annotate',
        filePath: srcFile,
      });

      expect(response.ok).toBe(true);
      expect(response.data).toContain('1->');
      expect(response.cached).toBe(false);
    });

    it('returns error for non-existent file', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({
        type: 'annotate',
        filePath: '/nonexistent/file.ts',
      });

      expect(response.ok).toBe(false);
      expect(response.error).toContain('File not found');
    });

    it('returns error for missing filePath', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({
        type: 'annotate',
      });

      expect(response.ok).toBe(false);
      expect(response.error).toContain('File not found');
    });
  });

  describe('unknown request type', () => {
    it('returns error for unknown request type', async () => {
      const config = makeConfig(socketPath);
      server = new DaemonServer(config);
      await server.start();

      const client = new DaemonClient(socketPath);
      const response = await client.send({
        type: 'bogus' as 'status',
      });

      expect(response.ok).toBe(false);
      expect(response.error).toContain('Unknown request type');
    });
  });
});

describe('DaemonClient', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'covcat-client-'));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('isRunning', () => {
    it('returns false when no PID file exists', async () => {
      const socketPath = join(tmpDir, 'daemon.sock');
      const client = new DaemonClient(socketPath);

      expect(await client.isRunning()).toBe(false);
    });

    it('returns true when PID file points to current process', async () => {
      const socketPath = join(tmpDir, 'daemon.sock');
      writeFileSync(socketPath + '.pid', String(process.pid));

      const client = new DaemonClient(socketPath);
      expect(await client.isRunning()).toBe(true);
    });

    it('returns false and cleans up stale PID file', async () => {
      const socketPath = join(tmpDir, 'daemon.sock');
      // Use a PID that's very unlikely to exist
      writeFileSync(socketPath + '.pid', '999999999');
      writeFileSync(socketPath, 'stale-socket');

      const client = new DaemonClient(socketPath);
      const running = await client.isRunning();

      expect(running).toBe(false);
      // Should have cleaned up stale files
      expect(existsSync(socketPath + '.pid')).toBe(false);
      expect(existsSync(socketPath)).toBe(false);
    });
  });

  describe('send', () => {
    it('rejects when daemon is not running', async () => {
      const socketPath = join(tmpDir, 'daemon.sock');
      const client = new DaemonClient(socketPath);

      await expect(
        client.send({ type: 'status' }),
      ).rejects.toThrow('Daemon connection failed');
    });
  });
});
