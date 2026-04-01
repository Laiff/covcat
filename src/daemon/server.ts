/**
 * covcat daemon server.
 * Unix domain socket IPC for fast cached coverage evaluation.
 */

import * as net from 'node:net';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CoverageCache } from './cache.js';
import { detectAndGetAdapter } from '../adapters/detect.js';
import { renderAnnotatedSource } from '../renderer/renderer.js';
import { discoverCoverage } from '../core/discovery.js';
import type { ResolvedConfig } from '../core/config.js';
import type { AnnotationTier, FileCoverage } from '../core/types.js';

interface DaemonRequest {
  type: 'annotate' | 'status' | 'invalidate' | 'shutdown';
  filePath?: string;
  tier?: AnnotationTier;
  coveragePath?: string;
}

interface DaemonResponse {
  ok: boolean;
  data?: string;
  error?: string;
  cached?: boolean;
  parseTime?: number;
}

export class DaemonServer {
  private server: net.Server | null = null;
  private cache: CoverageCache;
  private config: ResolvedConfig;
  private watcher: fs.FSWatcher | null = null;
  private watchedPaths = new Set<string>();

  constructor(config: ResolvedConfig) {
    this.config = config;
    this.cache = new CoverageCache(
      config.daemon.cacheMaxEntries,
      config.daemon.cacheMaxMemoryMB,
    );
  }

  async start(): Promise<void> {
    const socketPath = this.config.daemon.socketPath;

    // Ensure parent directory exists
    const socketDir = path.dirname(socketPath);
    if (!fs.existsSync(socketDir)) {
      fs.mkdirSync(socketDir, { recursive: true });
    }

    // Remove stale socket
    if (fs.existsSync(socketPath)) {
      fs.unlinkSync(socketPath);
    }

    return new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => {
        this.handleConnection(socket);
      });

      this.server.on('error', reject);

      this.server.listen(socketPath, () => {
        // Write PID file for lifecycle management
        const pidFile = socketPath + '.pid';
        fs.writeFileSync(pidFile, String(process.pid));
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }

    if (this.server) {
      const socketPath = this.config.daemon.socketPath;
      return new Promise((resolve) => {
        this.server!.close(() => {
          // Cleanup socket and PID file
          try { fs.unlinkSync(socketPath); } catch {}
          try { fs.unlinkSync(socketPath + '.pid'); } catch {}
          resolve();
        });
      });
    }
  }

  private handleConnection(socket: net.Socket): void {
    let data = '';

    socket.on('data', (chunk) => {
      data += chunk.toString();

      // Try to parse complete JSON messages (newline-delimited)
      const lines = data.split('\n');
      data = lines.pop() ?? ''; // Keep incomplete line

      for (const line of lines) {
        if (line.trim()) {
          this.handleRequest(JSON.parse(line.trim()) as DaemonRequest, socket);
        }
      }
    });

    socket.on('end', () => {
      // Process remaining data
      if (data.trim()) {
        this.handleRequest(JSON.parse(data.trim()) as DaemonRequest, socket);
      }
    });
  }

  private async handleRequest(req: DaemonRequest, socket: net.Socket): Promise<void> {
    let response: DaemonResponse;

    try {
      switch (req.type) {
        case 'annotate':
          response = await this.handleAnnotate(req);
          break;
        case 'status':
          response = {
            ok: true,
            data: JSON.stringify({
              pid: process.pid,
              cacheSize: this.cache.size,
              memoryMB: this.cache.memoryUsageMB.toFixed(1),
              watchedPaths: this.watchedPaths.size,
            }),
          };
          break;
        case 'invalidate':
          if (req.filePath) {
            this.cache.invalidate(req.filePath);
          } else {
            this.cache.clear();
          }
          response = { ok: true };
          break;
        case 'shutdown':
          response = { ok: true };
          this.sendResponse(socket, response);
          await this.stop();
          process.exit(0);
          return;
        default:
          response = { ok: false, error: `Unknown request type: ${req.type}` };
      }
    } catch (err) {
      response = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }

    this.sendResponse(socket, response);
  }

  private async handleAnnotate(req: DaemonRequest): Promise<DaemonResponse> {
    const filePath = req.filePath;
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, error: `File not found: ${filePath}` };
    }

    const tier = req.tier ?? this.config.tier;
    const startTime = Date.now();

    // Discover coverage
    const discovered = discoverCoverage(
      filePath,
      req.coveragePath ?? this.config.coveragePath,
      this.config.additionalCandidates,
      this.config.discoveryMaxDepth,
    );

    if (!discovered) {
      // No coverage: return plain output
      const source = fs.readFileSync(filePath, 'utf-8');
      const lines = source.split('\n');
      const output = renderAnnotatedSource(lines, null);
      return { ok: true, data: output, cached: false, parseTime: Date.now() - startTime };
    }

    // Check cache
    const covMtime = discovered.mtime.getTime();
    let coverage: FileCoverage | null = null;
    let cached = false;

    if (!this.cache.isStale(discovered.filePath, covMtime)) {
      coverage = this.cache.getFileCoverage(discovered.filePath, filePath);
      cached = true;
    }

    if (!coverage) {
      // Parse coverage file
      const content = fs.readFileSync(discovered.filePath, 'utf-8');
      const preview = content.slice(0, 512);
      const adapter = detectAndGetAdapter(discovered.filePath, preview);

      if (!adapter) {
        return { ok: false, error: `No adapter for coverage format: ${discovered.format}` };
      }

      const coverageMap = await adapter.parse(discovered.filePath, content);
      this.cache.set(discovered.filePath, coverageMap, covMtime);

      // Watch for changes
      if (this.config.daemon.watchFiles && !this.watchedPaths.has(discovered.filePath)) {
        this.watchCoverageFile(discovered.filePath);
      }

      coverage = coverageMap.get(filePath) ?? null;

      // Try relative path match if absolute doesn't work
      if (!coverage) {
        for (const [covPath, fc] of coverageMap) {
          if (filePath.endsWith(covPath) || covPath.endsWith(filePath.split('/').slice(-3).join('/'))) {
            coverage = fc;
            break;
          }
        }
      }

      cached = false;
    }

    // Read source and render
    const source = fs.readFileSync(filePath, 'utf-8');
    const sourceLines = source.split('\n');
    const output = renderAnnotatedSource(sourceLines, coverage, { tier });

    return {
      ok: true,
      data: output,
      cached,
      parseTime: Date.now() - startTime,
    };
  }

  private watchCoverageFile(coverageFilePath: string): void {
    try {
      const watcher = fs.watch(coverageFilePath, () => {
        this.cache.invalidate(coverageFilePath);
      });
      this.watchedPaths.add(coverageFilePath);

      watcher.on('error', () => {
        this.watchedPaths.delete(coverageFilePath);
      });
    } catch {
      // Watching not supported or permission denied - silent
    }
  }

  private sendResponse(socket: net.Socket, response: DaemonResponse): void {
    try {
      socket.write(JSON.stringify(response) + '\n');
      socket.end();
    } catch {
      // Socket already closed
    }
  }
}

// ── Daemon Client ──────────────────────────────────────────────

export class DaemonClient {
  constructor(private socketPath: string) {}

  async isRunning(): Promise<boolean> {
    const pidFile = this.socketPath + '.pid';
    if (!fs.existsSync(pidFile)) return false;

    try {
      const pid = parseInt(fs.readFileSync(pidFile, 'utf-8').trim(), 10);
      process.kill(pid, 0); // Check if process exists
      return true;
    } catch {
      // Process doesn't exist, clean up stale files
      try { fs.unlinkSync(pidFile); } catch {}
      try { fs.unlinkSync(this.socketPath); } catch {}
      return false;
    }
  }

  async send(request: DaemonRequest): Promise<DaemonResponse> {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection(this.socketPath, () => {
        socket.write(JSON.stringify(request) + '\n');
      });

      let data = '';
      socket.on('data', (chunk) => { data += chunk.toString(); });
      socket.on('end', () => {
        try {
          resolve(JSON.parse(data.trim()) as DaemonResponse);
        } catch (err) {
          reject(new Error(`Invalid daemon response: ${data}`));
        }
      });
      socket.on('error', (err) => {
        reject(new Error(`Daemon connection failed: ${err.message}`));
      });

      // Timeout after 10s
      socket.setTimeout(10000, () => {
        socket.destroy();
        reject(new Error('Daemon request timed out'));
      });
    });
  }
}
