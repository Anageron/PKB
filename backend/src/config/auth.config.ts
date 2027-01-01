import type { Env } from './env.schema.js';

// Итоговая auth-конфигурация фазы 4 (design.md D6). Схема env.schema.ts
// валидирует сырые строки и fail-fast правила; здесь — перевод в рабочие
// значения (секунды, флаги, Set origin-ов) и дефолты по NODE_ENV.

export const AUTH_ISSUER = 'pkb';
export const AUTH_AUDIENCE = 'pkb-api';
export const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';

export type TrustProxySetting = false | true | number;

export type AuthEnv = Pick<
  Env,
  | 'NODE_ENV'
  | 'JWT_ACCESS_SECRET'
  | 'JWT_ACCESS_TTL'
  | 'REFRESH_SLIDING_TTL'
  | 'REFRESH_ABSOLUTE_TTL'
  | 'REFRESH_GRACE_WINDOW'
  | 'AUTH_REGISTRATION_ENABLED'
  | 'AUTH_CAPTCHA_ENABLED'
  | 'AUTH_CAPTCHA_SECRET'
  | 'SWAGGER_ENABLED'
  | 'COOKIE_SECURE'
  | 'CORS_ORIGINS'
  | 'TRUST_PROXY'
>;

export interface AuthConfig {
  jwtAccessSecret: string;
  jwtAccessTtlSeconds: number;
  refreshSlidingTtlSeconds: number;
  refreshAbsoluteTtlSeconds: number;
  refreshGraceWindowSeconds: number;
  registrationEnabled: boolean;
  captchaEnabled: boolean;
  captchaSecret: string | undefined;
  /**
   * true, если CAPTCHA включена и приложению нужен сконфигурированный
   * RegistrationBotCheck (D8): проверку «адаптер реально настроен» делает
   * AuthModule при инициализации, иначе старт прерывается.
   */
  captchaRequiresAdapter: boolean;
  swaggerEnabled: boolean;
  cookieSecure: boolean;
  corsOrigins: Set<string>;
  trustProxy: TrustProxySetting;
  issuer: typeof AUTH_ISSUER;
  audience: typeof AUTH_AUDIENCE;
}

const DURATION_FACTORS = {
  s: 1,
  m: 60,
  h: 60 * 60,
  d: 24 * 60 * 60,
} as const;

/** Перевод длительности `^\d+[smhd]$` в секунды; некорректное — ошибка. */
export function parseDurationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) {
    throw new Error(
      `Некорректная длительность "${value}": ожидается <целое><s|m|h|d>`,
    );
  }
  const amount = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(
      `Длительность должна быть положительным целым числом: "${value}"`,
    );
  }
  const unit = match[2] as keyof typeof DURATION_FACTORS;
  const seconds = amount * DURATION_FACTORS[unit];
  if (!Number.isSafeInteger(seconds)) {
    throw new Error(`Длительность "${value}" выходит за допустимый диапазон`);
  }
  return seconds;
}

/** `false`/`true`/целое >= 0 (число хопов) → значение Express trust proxy. */
export function parseTrustProxy(value: string | undefined): TrustProxySetting {
  if (value === undefined || value === 'false') {
    return false;
  }
  if (value === 'true') {
    return true;
  }
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (Number.isSafeInteger(hops) && hops >= 0) {
      return hops;
    }
  }
  throw new Error(
    `TRUST_PROXY: некорректное значение "${value}" (ожидается false, true или целое >= 0)`,
  );
}

/**
 * CORS_ORIGINS → Set точных origin-ов. В production список обязателен
 * (схема также падает на этом до запуска); в dev/test без ключа — дефолт
 * http://localhost:5173.
 */
export function resolveCorsOrigins(
  raw: string | undefined,
  nodeEnv: Env['NODE_ENV'],
): Set<string> {
  if (raw === undefined || raw.trim() === '') {
    if (nodeEnv === 'production') {
      throw new Error('CORS_ORIGINS: в production список обязателен');
    }
    return new Set([DEFAULT_CORS_ORIGIN]);
  }
  const entries = raw.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry.length === 0)) {
    throw new Error('CORS_ORIGINS: пустой элемент списка origin-ов');
  }
  return new Set(entries);
}

/** Резолвит итоговую auth-конфигурацию из валидированного env. */
export function resolveAuthConfig(env: AuthEnv): AuthConfig {
  const isProduction = env.NODE_ENV === 'production';
  const captchaEnabled = env.AUTH_CAPTCHA_ENABLED === 'true';

  return {
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    jwtAccessTtlSeconds: parseDurationToSeconds(env.JWT_ACCESS_TTL),
    refreshSlidingTtlSeconds: parseDurationToSeconds(env.REFRESH_SLIDING_TTL),
    refreshAbsoluteTtlSeconds: parseDurationToSeconds(env.REFRESH_ABSOLUTE_TTL),
    refreshGraceWindowSeconds: parseDurationToSeconds(env.REFRESH_GRACE_WINDOW),
    registrationEnabled: env.AUTH_REGISTRATION_ENABLED === 'true',
    captchaEnabled,
    captchaSecret: env.AUTH_CAPTCHA_SECRET,
    captchaRequiresAdapter: captchaEnabled,
    swaggerEnabled:
      env.SWAGGER_ENABLED === undefined
        ? !isProduction
        : env.SWAGGER_ENABLED === 'true',
    cookieSecure:
      env.COOKIE_SECURE === undefined
        ? isProduction
        : env.COOKIE_SECURE === 'true',
    corsOrigins: resolveCorsOrigins(env.CORS_ORIGINS, env.NODE_ENV),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    issuer: AUTH_ISSUER,
    audience: AUTH_AUDIENCE,
  };
}
