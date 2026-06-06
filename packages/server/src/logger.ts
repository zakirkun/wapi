import pino, { type Logger } from 'pino';
import { loadEnv } from './env.js';

let cached: Logger | null = null;

export function getLogger(): Logger {
  if (cached) return cached;
  const env = loadEnv();
  cached = pino({
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        'apiKey',
        '*.apiKey',
        '*.secret',
        'authorization',
        '*.authorization',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
      ],
      remove: true,
    },
    transport:
      process.env.NODE_ENV === 'production'
        ? undefined
        : { target: 'pino-pretty', options: { colorize: true, singleLine: true } },
  });
  return cached;
}
