// All configuration comes from environment variables and is validated once at startup.
// A bad or missing value crashes the process immediately instead of failing later at runtime.
import { z } from "zod";

const list = z
  .string()
  .default("")
  .transform((s) =>
    s
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );

// Express "trust proxy": false | true | hop count | subnet list (e.g. "loopback, 10.0.0.0/8").
const trustProxy = z
  .string()
  .default("false")
  .transform((v) => {
    if (v === "true") return true;
    if (v === "false") return false;
    return /^\d+$/.test(v) ? Number(v) : v;
  });

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  TRUST_PROXY: trustProxy,
  CORS_ORIGINS: list,
  BODY_LIMIT: z.string().default("100kb"),

  DATABASE_URL: z.url(),
  DATABASE_SSL: z.stringbool().default(false),
  DATABASE_SSL_CA: z.string().optional(), // PEM; when unset, the system CA store is used
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(10_000),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(20),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(10_000),
  JWT_ISSUER: z.string().min(1).default("auth-service"),
  JWT_SECRET: z.string().min(1),
  JWT_AUDIENCE: z.string().min(1).default("microservices-api"),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  return Object.freeze(result.data);
}
