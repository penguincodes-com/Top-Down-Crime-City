export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

class Logger {
  private minLevel: LogLevel = "info";

  setLevel(level: LogLevel): void {
    this.minLevel = level;
  }

  debug(scope: string, message: string, data?: unknown): void {
    this.log("debug", scope, message, data);
  }

  info(scope: string, message: string, data?: unknown): void {
    this.log("info", scope, message, data);
  }

  warn(scope: string, message: string, data?: unknown): void {
    this.log("warn", scope, message, data);
  }

  error(scope: string, message: string, data?: unknown): void {
    this.log("error", scope, message, data);
  }

  private log(
    level: LogLevel,
    scope: string,
    message: string,
    data?: unknown,
  ): void {
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[this.minLevel]) return;
    const prefix = `[${scope}] ${message}`;
    if (data !== undefined) {
      console[level](prefix, data);
    } else {
      console[level](prefix);
    }
  }
}

export const logger = new Logger();
