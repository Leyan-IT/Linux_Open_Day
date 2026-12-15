import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from "@nestjs/common";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const RATE_LIMIT_MS = 3000;

const COMMANDS = {
  fastfetch: { file: "fastfetch", args: ["--pipe", "false"] },
  "ls -lh": { file: "ls", args: ["-lh", "--color=never"] },
  "uname -a && uptime": { file: "uname", args: ["-a"] },
  pwd: { file: "pwd", args: [] },
  ls: { file: "ls", args: ["--color=never"] },
  whoami: { file: "whoami", args: [] },
  uname: { file: "uname", args: ["-a"] },
  uptime: { file: "uptime", args: [] },
} as const;

type AllowedCommand = keyof typeof COMMANDS;

export type RequestWithNetworkInfo = {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
};

@Injectable()
export class TerminalService {
  private readonly lastRequests = new Map<string, number>();

  async execute(
    request: RequestWithNetworkInfo,
    body: { command?: unknown; code?: unknown },
  ) {
    const command = body?.command;
    if (
      typeof body?.code !== "string" ||
      body.code.trim().toLowerCase() !== "l1nux_d4y{l1nux_m4st3r}"
    ) {
      console.warn(
        "[SECURITY] Rejected terminal command: server code is missing or incorrect",
      );
      throw new BadRequestException("أدخل الكود الصحيح لفتح أوامر السيرفر.");
    }
    if (typeof command !== "string" || !this.isAllowedCommand(command)) {
      console.warn(`[SECURITY] Rejected terminal command: ${String(command)}`);
      throw new BadRequestException("هذا الأمر غير مسموح به.");
    }

    const ip = this.getClientIp(request);
    const now = Date.now();
    const lastRequest = this.lastRequests.get(ip);
    if (lastRequest !== undefined && now - lastRequest < RATE_LIMIT_MS) {
      const waitSeconds = Math.ceil(
        (RATE_LIMIT_MS - (now - lastRequest)) / 1000,
      );
      throw new HttpException(
        `انتظر ${waitSeconds} ثوانٍ قبل تنفيذ أمر جديد.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.lastRequests.set(ip, now);

    try {
      const output = await this.runCommand(command);
      console.log("\x1b[36m%s\x1b[0m", `\n[TERMINAL] $ ${command}`);
      console.log("\x1b[32m%s\x1b[0m", output.trimEnd() || "(no output)");
      return { command, success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`\x1b[31m[TERMINAL ERROR] $ ${command}: ${message}\x1b[0m`);
      throw new HttpException(
        "تعذر تنفيذ الأمر على الخادم.",
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  private isAllowedCommand(command: string): command is AllowedCommand {
    return Object.prototype.hasOwnProperty.call(COMMANDS, command);
  }

  private async runCommand(command: AllowedCommand): Promise<string> {
    const definition = COMMANDS[command];
    if (command !== "uname -a && uptime") {
      const result = await execFileAsync(definition.file, definition.args, {
        timeout: 5000,
        maxBuffer: 1024 * 1024,
      });
      return result.stdout;
    }

    const uname = await execFileAsync("uname", ["-a"], { timeout: 5000 });
    const uptime = await execFileAsync("uptime", [], { timeout: 5000 });
    return `${uname.stdout}${uptime.stdout}`;
  }

  private getClientIp(request: RequestWithNetworkInfo): string {
    const forwarded = request.headers["x-forwarded-for"];
    const firstForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    return (
      firstForwarded?.split(",")[0].trim() ||
      request.ip ||
      request.socket?.remoteAddress ||
      "unknown"
    );
  }
}
