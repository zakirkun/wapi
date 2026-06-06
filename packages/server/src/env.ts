import { z } from 'zod';

const EnvSchema = z.object({
  HTTP_HOST: z.string().default('0.0.0.0'),
  HTTP_PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  CORS_ALLOWLIST: z
    .string()
    .default('')
    .transform((s) =>
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),

  MASTER_API_KEY: z.string().min(8),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  MEDIA_DIR: z.string().default('./var/media'),
  MEDIA_BASE_URL: z.string().url().default('http://localhost:3000'),
  MEDIA_SIGNING_KEY: z.string().min(8),
  MEDIA_MAX_BYTES: z.coerce.number().int().positive().default(100 * 1024 * 1024),

  CHROMIUM_PATH: z.string().optional(),
  CHROMIUM_PROFILES_DIR: z.string().default('./var/chromium-profiles'),
  CHROMIUM_HEADLESS: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),

  THROTTLE_MS_DEFAULT: z.coerce.number().int().nonnegative().default(1000),
  WEBHOOK_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().positive().default(6),

  WORKER_ROLE: z.enum(['api', 'media', 'all']).default('all'),
  MEDIA_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  MEDIA_PIPELINE_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false'),
  MEDIA_PIPELINE_MAX_BYTES: z.coerce.number().int().positive().default(50 * 1024 * 1024),
  MEDIA_JOB_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  FFMPEG_PATH: z.string().default('ffmpeg'),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached) return cached;
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    // eslint-disable-next-line no-console
    console.error('Invalid env:', JSON.stringify(result.error.flatten(), null, 2));
    throw new Error('Invalid environment configuration');
  }
  cached = result.data;
  return cached;
}

export function resetEnvCacheForTests(): void {
  cached = null;
}
