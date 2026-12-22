/**
 * Central, typed configuration. Every value comes from environment variables
 * (see /.env.example). Validation runs once at startup so misconfiguration
 * fails fast instead of at the first request.
 */
export type AuthMode = 'dev' | 'supabase' | 'api_key' | 'mixed';
export type DeploymentMode = 'development' | 'client_local' | 'cloud';

export interface AppConfig {
  nodeEnv: string;
  deploymentMode: DeploymentMode;
  port: number;
  host: string;
  corsOrigins: string[];
  apiPrefix: string;
  database: {
    url: string;
    poolMax: number;
    ssl: boolean;
  };
  ollama: {
    baseUrl: string;
    chatModel: string;
    embeddingModel: string;
    embeddingDimensions: number;
    temperature: number;
    numCtx: number;
    keepAlive: string;
    requestTimeoutMs: number;
    think: boolean | undefined;
  };
  ai: {
    maxToolRounds: number;
    historyMessages: number;
    toolRouter: 'off' | 'prefetch';
    ragTopK: number;
    ragMinScore: number;
    maxToolRows: number;
  };
  auth: {
    mode: AuthMode;
    devClientSlug: string;
    devUserId: string;
    supabaseJwtSecret: string | undefined;
    supabaseJwksUrl: string | undefined;
    supabaseIssuer: string | undefined;
    adminApiKey: string | undefined;
  };
  storage: {
    dir: string;
    maxUploadMb: number;
  };
  ocr: {
    enabled: boolean;
    langPath: string | undefined;
    languages: string;
  };
  rateLimit: {
    ttlSeconds: number;
    limit: number;
  };
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isNaN(value)) throw new Error(`Environment variable ${name} must be a number (got "${raw}")`);
  return value;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

function optionalBool(name: string): boolean | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return undefined;
  return bool(name, false);
}

function str(name: string, fallback?: string): string {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    if (fallback === undefined) throw new Error(`Missing required environment variable ${name}`);
    return fallback;
  }
  return raw;
}

function opt(name: string): string | undefined {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? undefined : raw;
}

export function loadConfig(): AppConfig {
  const nodeEnv = str('NODE_ENV', 'development');
  const authMode = str('AUTH_MODE', nodeEnv === 'production' ? 'mixed' : 'dev') as AuthMode;
  const deploymentMode = str('DEPLOYMENT_MODE', 'development') as DeploymentMode;

  const config: AppConfig = {
    nodeEnv,
    deploymentMode,
    port: num('PORT', 3000),
    host: str('HOST', '0.0.0.0'),
    corsOrigins: str('CORS_ORIGINS', 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    apiPrefix: 'api',
    database: {
      url: str('DATABASE_URL', 'postgresql://postgres:postgres@localhost:5432/erp_ai'),
      poolMax: num('DATABASE_POOL_MAX', 10),
      ssl: bool('DATABASE_SSL', false),
    },
    ollama: {
      baseUrl: str('OLLAMA_BASE_URL', 'http://localhost:11434').replace(/\/$/, ''),
      chatModel: str('OLLAMA_CHAT_MODEL', 'qwen2.5:7b'),
      embeddingModel: str('OLLAMA_EMBEDDING_MODEL', 'nomic-embed-text'),
      embeddingDimensions: num('EMBEDDING_DIMENSIONS', 768),
      temperature: num('OLLAMA_TEMPERATURE', 0.2),
      numCtx: num('OLLAMA_NUM_CTX', 8192),
      keepAlive: str('OLLAMA_KEEP_ALIVE', '30m'),
      requestTimeoutMs: num('OLLAMA_TIMEOUT_MS', 300000),
      think: optionalBool('OLLAMA_THINK'),
    },
    ai: {
      maxToolRounds: num('AI_MAX_TOOL_ROUNDS', 4),
      historyMessages: num('AI_HISTORY_MESSAGES', 12),
      toolRouter: str('AI_TOOL_ROUTER', 'prefetch') as 'off' | 'prefetch',
      ragTopK: num('RAG_TOP_K', 5),
      ragMinScore: num('RAG_MIN_SCORE', 0.45),
      maxToolRows: num('AI_MAX_TOOL_ROWS', 40),
    },
    auth: {
      mode: authMode,
      devClientSlug: str('DEV_CLIENT_SLUG', 'demo'),
      devUserId: str('DEV_USER_ID', '00000000-0000-0000-0000-000000000001'),
      supabaseJwtSecret: opt('SUPABASE_JWT_SECRET'),
      supabaseJwksUrl: opt('SUPABASE_JWKS_URL'),
      supabaseIssuer: opt('SUPABASE_JWT_ISSUER'),
      adminApiKey: opt('ADMIN_API_KEY'),
    },
    storage: {
      dir: str('STORAGE_DIR', './storage'),
      maxUploadMb: num('MAX_UPLOAD_MB', 25),
    },
    ocr: {
      enabled: bool('OCR_ENABLED', false),
      langPath: opt('OCR_LANG_PATH'),
      languages: str('OCR_LANGUAGES', 'eng'),
    },
    rateLimit: {
      ttlSeconds: num('RATE_LIMIT_TTL_SECONDS', 60),
      limit: num('RATE_LIMIT_MAX', 120),
    },
  };

  validateConfig(config);
  return config;
}

export function validateConfig(config: AppConfig): void {
  const modes: AuthMode[] = ['dev', 'supabase', 'api_key', 'mixed'];
  if (!modes.includes(config.auth.mode)) {
    throw new Error(`AUTH_MODE must be one of ${modes.join(', ')}`);
  }
  if (!['development', 'client_local', 'cloud'].includes(config.deploymentMode)) {
    throw new Error('DEPLOYMENT_MODE must be development, client_local or cloud');
  }
  if (config.auth.mode === 'dev' && config.nodeEnv === 'production') {
    throw new Error('AUTH_MODE=dev is not allowed when NODE_ENV=production');
  }
  if (config.auth.mode === 'supabase' && !config.auth.supabaseJwtSecret && !config.auth.supabaseJwksUrl) {
    throw new Error('AUTH_MODE=supabase requires SUPABASE_JWT_SECRET or SUPABASE_JWKS_URL');
  }
  if (config.auth.adminApiKey && config.auth.adminApiKey.length < 24) {
    throw new Error('ADMIN_API_KEY must be at least 24 characters');
  }
  if (!['off', 'prefetch'].includes(config.ai.toolRouter)) {
    throw new Error('AI_TOOL_ROUTER must be off or prefetch');
  }
  if (config.deploymentMode === 'cloud' && config.corsOrigins.includes('*')) {
    throw new Error('CORS_ORIGINS=* is not allowed in cloud deployment mode');
  }
}

export const APP_CONFIG = Symbol('APP_CONFIG');
