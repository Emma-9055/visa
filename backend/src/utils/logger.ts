const LOG_LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
} as const;

type LogLevel = keyof typeof LOG_LEVELS;

const currentLevel: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info';

function formatTime(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

export function createLogger(module: string) {
  function log(level: LogLevel, ...args: any[]) {
    if (LOG_LEVELS[level] > LOG_LEVELS[currentLevel]) return;

    const prefix = `[${formatTime()}] [${level.toUpperCase().padEnd(5)}] [${module}]`;

    switch (level) {
      case 'error':
        console.error(prefix, ...args);
        break;
      case 'warn':
        console.warn(prefix, ...args);
        break;
      default:
        console.log(prefix, ...args);
    }
  }

  return {
    info: (...args: any[]) => log('info', ...args),
    warn: (...args: any[]) => log('warn', ...args),
    error: (...args: any[]) => log('error', ...args),
    debug: (...args: any[]) => log('debug', ...args),
  };
}
