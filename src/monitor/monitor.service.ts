import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as os from 'node:os';

const execFileAsync = promisify(execFile);

export interface ResourceSnapshot {
  memoryUsedMb: number;
  memoryTotalMb: number;
  memoryPercent: number;
  processRssMb: number;
  cpuLoadPercent: number;
  uptimeSeconds: number;
  connections: number;
  ssAvailable: boolean;
}

@Injectable()
export class MonitorService implements OnModuleInit, OnModuleDestroy {
  private latest: ResourceSnapshot = this.snapshot(0, false);
  private timer?: NodeJS.Timeout;
  private connections = 0;

  onModuleInit(): void {
    this.timer = setInterval(() => void this.update(), 2000);
    void this.update();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  setConnections(count: number): void {
    this.connections = count;
  }

  getSnapshot(): ResourceSnapshot {
    return this.latest;
  }

  private async update(): Promise<void> {
    let ssAvailable = false;
    try {
      await execFileAsync('ss', ['-H', '-t', 'state', 'established'], { timeout: 500 });
      ssAvailable = true;
    } catch {
      // ss is optional on Windows; the app's own connection count remains authoritative.
    }
    this.latest = this.snapshot(this.connections, ssAvailable);
  }

  private snapshot(connections: number, ssAvailable: boolean): ResourceSnapshot {
    const total = os.totalmem();
    const free = os.freemem();
    return {
      memoryUsedMb: Math.round((total - free) / 1024 / 1024),
      memoryTotalMb: Math.round(total / 1024 / 1024),
      memoryPercent: Math.round(((total - free) / total) * 100),
      processRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      cpuLoadPercent: Math.min(100, Math.round((os.loadavg()[0] / Math.max(os.cpus().length, 1)) * 100)),
      uptimeSeconds: Math.round(os.uptime()),
      connections,
      ssAvailable,
    };
  }
}
