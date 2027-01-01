import { z } from 'zod';

// Значение-заглушка из backend/.env.example: схема отклоняет его в любом
// окружении, чтобы забытая строка-пример не стала реальным секретом.
export const JWT_ACCESS_SECRET_PLACEHOLDER =
  'CHANGE_ME_generate_with_openssl_rand_base64_48';

// Контракт POSTGRES_* зафиксирован спекой database-infrastructure (фаза 1)
// и читается docker-compose.yml: имена и семантика не меняются, ключи
// добавляются только аддитивно (design.md, D9).
//
// Все значения приходят из окружения строками, поэтому числовые порты —
// z.coerce.number(): "5432" станет 5432, а "abc" — ошибкой валидации с
// именем переменной в сообщении (@nestjs/config форматирует issues как
// "PORT: <текст>"). Пустая строка приводится к 0 и отсекается min(1):
// POSTGRES_PASSWORD= не считается заданным.

const DURATION_PATTERN = /^(\d+)[smhd]$/;

function isValidDuration(value: string): boolean {
  const match = DURATION_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const amount = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(amount) && amount > 0;
}

const durationSchema = z.string().refine(isValidDuration, {
  message: 'ожидается положительное целое число с единицей s|m|h|d',
});

const envBooleanSchema = z.enum(['true', 'false']);

function isValidTrustProxy(value: string): boolean {
  if (value === 'false' || value === 'true') {
    return true;
  }
  if (!/^\d+$/.test(value)) {
    return false;
  }
  const hops = Number(value);
  return Number.isSafeInteger(hops) && hops >= 0;
}

const trustProxySchema = z.string().refine(isValidTrustProxy, {
  message: 'ожидается false, true или целое число хопов >= 0',
});

function parseCorsOriginsEntries(raw: string): string[] | null {
  const entries = raw.split(',').map((entry) => entry.trim());
  if (entries.some((entry) => entry.length === 0)) {
    return null;
  }
  return entries;
}

function isValidCorsOrigin(entry: string, requireHttps: boolean): boolean {
  try {
    const url = new URL(entry);
    const allowedProtocols = requireHttps ? ['https:'] : ['http:', 'https:'];
    if (!allowedProtocols.includes(url.protocol)) {
      return false;
    }
    // Точный origin: отсекает пути, query, hash, хвостовой слэш, userinfo
    // и неканоническую запись (сравнение с нормализованным origin URL).
    return url.origin === entry;
  } catch {
    return false;
  }
}

function isWeakJwtAccessSecret(value: string): boolean {
  const trimmed = value.trim();
  const normalized = trimmed.toLowerCase();
  return (
    trimmed === JWT_ACCESS_SECRET_PLACEHOLDER ||
    normalized === 'changeme' ||
    normalized === 'secret' ||
    new Set(Array.from(value)).size < 8
  );
}

export const envSchema = z
  .object({
    POSTGRES_HOST: z.string().min(1),
    POSTGRES_PORT: z.coerce.number().int().min(1).max(65535),
    POSTGRES_USER: z.string().min(1),
    POSTGRES_PASSWORD: z.string().min(1),
    POSTGRES_DB: z.string().min(1),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    // Уровень логов без default: выбор по умолчанию (dev → debug, prod → info)
    // делает конфигурация логирования в группе 7, а не схема.
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
      .optional(),

    // --- Аутентификация и безопасность (фаза 4, design.md D6) ---
    // Секрет обязателен, без default: сервер без него падает на старте до порта.
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'минимум 32 символа')
      .refine(
        (value) => !isWeakJwtAccessSecret(value),
        'слишком слабое значение: заглушка, changeme/secret или менее 8 различных символов',
      ),
    JWT_ACCESS_TTL: durationSchema.default('15m'),
    REFRESH_SLIDING_TTL: durationSchema.default('7d'),
    REFRESH_ABSOLUTE_TTL: durationSchema.default('30d'),
    REFRESH_GRACE_WINDOW: durationSchema.default('30s'),
    AUTH_REGISTRATION_ENABLED: envBooleanSchema.default('true'),
    AUTH_CAPTCHA_ENABLED: envBooleanSchema.default('false'),
    // Проверяется всегда, если задан; обязательность при включённой капче —
    // в superRefine ниже (cross-field правило).
    AUTH_CAPTCHA_SECRET: z.string().min(32, 'минимум 32 символа').optional(),
    // Дефолты по NODE_ENV (dev/test true, prod false) резолвит auth.config.ts
    // — как LOG_LEVEL, чтобы схема не прятала магические константы окружения.
    SWAGGER_ENABLED: envBooleanSchema.optional(),
    COOKIE_SECURE: envBooleanSchema.optional(),
    CORS_ORIGINS: z.string().optional(),
    TRUST_PROXY: trustProxySchema.default('false'),
  })
  .superRefine((env, ctx) => {
    const isProduction = env.NODE_ENV === 'production';

    if (
      env.AUTH_CAPTCHA_ENABLED === 'true' &&
      env.AUTH_CAPTCHA_SECRET === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_CAPTCHA_SECRET'],
        message:
          'обязателен при AUTH_CAPTCHA_ENABLED=true и не короче 32 символов',
      });
    }

    if (env.CORS_ORIGINS !== undefined) {
      const entries = parseCorsOriginsEntries(env.CORS_ORIGINS);
      if (entries === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message:
            'ожидается список origin-ов через запятую без пустых элементов',
        });
      } else {
        for (const entry of entries) {
          if (!isValidCorsOrigin(entry, isProduction)) {
            ctx.addIssue({
              code: 'custom',
              path: ['CORS_ORIGINS'],
              message: isProduction
                ? `origin "${entry}" должен быть https:// без пути, query, hash и слэша на конце`
                : `некорректный origin "${entry}": ожидается scheme://host[:port] без пути`,
            });
          }
        }
      }
    } else if (isProduction) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'обязателен в production (только https:// origin-ы)',
      });
    }

    if (isProduction && env.COOKIE_SECURE === 'false') {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE=false запрещён в production',
      });
    }

    if (isProduction && env.TRUST_PROXY === 'true') {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY'],
        message:
          'TRUST_PROXY=true запрещён в production (допустимы false или число хопов)',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
