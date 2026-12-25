import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  STORAGE_DRIVER: z.enum(["postgres", "memory"]).default("postgres"),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default("7d"),
  ADMIN_EMAIL: z.string().email().optional().or(z.literal("")),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_NAME: z.string().default("Match Admin"),
  DEMO_SIMULATOR_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  DEMO_TICK_MS: z.coerce.number().int().min(200).max(3000).default(2500),
  AI_PROVIDER: z.enum(["none", "gemini", "groq", "openrouter", "nvidia"]).default("none"),
  AI_TIMEOUT_MS: z.coerce.number().int().min(200).max(15000).default(4000),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("qwen/qwen3.8-27b"),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default("nvidia/nemotron-3.5-lightning:free"),
  NVIDIA_API_KEY: z.string().optional(),
  NVIDIA_MODEL: z.string().default("nvidia/nemotron-3.5-lightning-30b-a3b"),
  SPORTSCORE_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  SPORTSCORE_TIMEOUT_MS: z.coerce.number().int().min(500).max(15000).default(5000),
  SPORTSCORE_CACHE_TTL_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
  SPORTSCORE_MAX_DETAIL_CACHE: z.coerce.number().int().min(10).max(500).default(100),
  SPORTSCORE_MAX_REQUESTS_PER_DAY: z.coerce.number().int().min(10).max(20000).default(8000)
});

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  corsOrigin: string;
  trustProxyHops: number;
  storageDriver: "postgres" | "memory";
  databaseUrl: string | null;
  redisUrl: string | null;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminSeed: { email: string; password: string; name: string } | null;
  demoSimulatorEnabled: boolean;
  demoTickMs: number;
  aiProvider: "none" | "gemini" | "groq" | "openrouter" | "nvidia";
  aiTimeoutMs: number;
  geminiApiKey: string | null;
  geminiModel: string;
  groqApiKey: string | null;
  groqModel: string;
  openrouterApiKey: string | null;
  openrouterModel: string;
  nvidiaApiKey: string | null;
  nvidiaModel: string;
  sportScoreEnabled: boolean;
  sportScoreTimeoutMs: number;
  sportScoreCacheTtlMs: number;
  sportScoreMaxDetailCache: number;
  sportScoreMaxRequestsPerDay: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  const isProd = parsed.NODE_ENV === "production";

  const jwtSecret = parsed.JWT_SECRET?.trim() ?? "";
  if (isProd && jwtSecret.length < 32) {
    throw new Error("JWT_SECRET must be at least 32 characters in production.");
  }

  const effectiveJwtSecret =
    jwtSecret.length > 0 ? jwtSecret : "dev-only-insecure-krikbuzz-secret-change-me";

  if (parsed.STORAGE_DRIVER === "postgres" && isProd && !parsed.DATABASE_URL?.trim()) {
    throw new Error("DATABASE_URL is required in production when STORAGE_DRIVER=postgres.");
  }

  const adminEmail = parsed.ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  const adminPassword = parsed.ADMIN_PASSWORD ?? "";
  const adminSeed =
    adminEmail.length > 0 && adminPassword.length >= 8
      ? { email: adminEmail, password: adminPassword, name: parsed.ADMIN_NAME }
      : null;

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    corsOrigin: parsed.CORS_ORIGIN,
    trustProxyHops: parsed.TRUST_PROXY_HOPS,
    storageDriver: parsed.STORAGE_DRIVER,
    databaseUrl: parsed.DATABASE_URL?.trim() || null,
    redisUrl: parsed.REDIS_URL?.trim() || null,
    jwtSecret: effectiveJwtSecret,
    jwtExpiresIn: parsed.JWT_EXPIRES_IN,
    adminSeed,
    demoSimulatorEnabled: parsed.DEMO_SIMULATOR_ENABLED,
    demoTickMs: parsed.DEMO_TICK_MS,
    aiProvider: parsed.AI_PROVIDER,
    aiTimeoutMs: parsed.AI_TIMEOUT_MS,
    geminiApiKey: parsed.GEMINI_API_KEY?.trim() || null,
    geminiModel: parsed.GEMINI_MODEL,
    groqApiKey: parsed.GROQ_API_KEY?.trim() || null,
    groqModel: parsed.GROQ_MODEL,
    openrouterApiKey: parsed.OPENROUTER_API_KEY?.trim() || null,
    openrouterModel: parsed.OPENROUTER_MODEL,
    nvidiaApiKey: parsed.NVIDIA_API_KEY?.trim() || null,
    nvidiaModel: parsed.NVIDIA_MODEL,
    sportScoreEnabled: parsed.SPORTSCORE_ENABLED,
    sportScoreTimeoutMs: parsed.SPORTSCORE_TIMEOUT_MS,
    sportScoreCacheTtlMs: parsed.SPORTSCORE_CACHE_TTL_MS,
    sportScoreMaxDetailCache: parsed.SPORTSCORE_MAX_DETAIL_CACHE,
    sportScoreMaxRequestsPerDay: parsed.SPORTSCORE_MAX_REQUESTS_PER_DAY
  };
}
