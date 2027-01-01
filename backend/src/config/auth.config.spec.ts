import { describe, expect, it } from 'vitest';
import {
  parseDurationToSeconds,
  parseTrustProxy,
  resolveAuthConfig,
  resolveCorsOrigins,
} from './auth.config.js';
import { envSchema } from './env.schema.js';

const VALID_JWT_SECRET = 'pkb-test-secret-0123456789-abcdefghijklmnop';

function baseEnv(overrides: Record<string, string> = {}) {
  return envSchema.parse({
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: '5432',
    POSTGRES_USER: 'pkb',
    POSTGRES_PASSWORD: 'test-password-20-chars-ok',
    POSTGRES_DB: 'pkb',
    JWT_ACCESS_SECRET: VALID_JWT_SECRET,
    ...overrides,
  });
}

describe('parseDurationToSeconds', () => {
  it.each([
    ['1s', 1],
    ['30s', 30],
    ['15m', 15 * 60],
    ['2h', 2 * 60 * 60],
    ['7d', 7 * 24 * 60 * 60],
    ['30d', 30 * 24 * 60 * 60],
  ])('переводит %s в %i секунд', (value, expected) => {
    expect(parseDurationToSeconds(value)).toBe(expected);
  });

  it.each(['0s', '00d', 'abc', '15', '15x', '-1m', '1.5h', ''])(
    'отклоняет некорректную длительность "%s"',
    (value) => {
      expect(() => parseDurationToSeconds(value)).toThrow();
    },
  );
});

describe('parseTrustProxy', () => {
  it('undefined и false дают false', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
  });

  it('true даёт true (вне production)', () => {
    expect(parseTrustProxy('true')).toBe(true);
  });

  it.each([
    ['0', 0],
    ['1', 1],
    ['3', 3],
  ])('число хопов %s даёт %i', (value, expected) => {
    expect(parseTrustProxy(value)).toBe(expected);
  });

  it.each(['yes', '-1', '1.5', ''])(
    'отклоняет некорректное значение "%s"',
    (value) => {
      expect(() => parseTrustProxy(value)).toThrow(/TRUST_PROXY/);
    },
  );
});

describe('resolveCorsOrigins', () => {
  it('в dev/test без ключа даёт дефолт http://localhost:5173', () => {
    expect(resolveCorsOrigins(undefined, 'development')).toEqual(
      new Set(['http://localhost:5173']),
    );
    expect(resolveCorsOrigins(undefined, 'test')).toEqual(
      new Set(['http://localhost:5173']),
    );
  });

  it('в production без ключа бросает ошибку с именем CORS_ORIGINS', () => {
    expect(() => resolveCorsOrigins(undefined, 'production')).toThrow(
      /CORS_ORIGINS/,
    );
    expect(() => resolveCorsOrigins('   ', 'production')).toThrow(
      /CORS_ORIGINS/,
    );
  });

  it('разбирает список через запятую, обрезает пробелы и убирает дубли', () => {
    expect(
      resolveCorsOrigins(
        ' http://localhost:5173 , https://app.example ,http://localhost:5173 ',
        'development',
      ),
    ).toEqual(new Set(['http://localhost:5173', 'https://app.example']));
  });

  it('отклоняет пустой элемент списка', () => {
    expect(() =>
      resolveCorsOrigins(
        'http://localhost:5173,,https://app.example',
        'development',
      ),
    ).toThrow(/CORS_ORIGINS/);
  });
});

describe('resolveAuthConfig', () => {
  it('dev-дефолты: TTL в секундах, флаги, CORS Set, issuer/audience', () => {
    const config = resolveAuthConfig(baseEnv());

    expect(config).toMatchObject({
      jwtAccessSecret: VALID_JWT_SECRET,
      jwtAccessTtlSeconds: 15 * 60,
      refreshSlidingTtlSeconds: 7 * 24 * 60 * 60,
      refreshAbsoluteTtlSeconds: 30 * 24 * 60 * 60,
      refreshGraceWindowSeconds: 30,
      registrationEnabled: true,
      captchaEnabled: false,
      captchaSecret: undefined,
      captchaRequiresAdapter: false,
      swaggerEnabled: true,
      cookieSecure: false,
      trustProxy: false,
      issuer: 'pkb',
      audience: 'pkb-api',
    });
    expect(config.corsOrigins).toEqual(new Set(['http://localhost:5173']));
  });

  it('prod-дефолты: Swagger выключен, COOKIE_SECURE=true, CORS явный https', () => {
    const config = resolveAuthConfig(
      baseEnv({
        NODE_ENV: 'production',
        CORS_ORIGINS: 'https://app.example',
      }),
    );

    expect(config.swaggerEnabled).toBe(false);
    expect(config.cookieSecure).toBe(true);
    expect(config.trustProxy).toBe(false);
    expect(config.corsOrigins).toEqual(new Set(['https://app.example']));
    expect(config.registrationEnabled).toBe(true);
    expect(config.captchaEnabled).toBe(false);
  });

  it('явные флаги перекрывают дефолты окружения', () => {
    expect(
      resolveAuthConfig(
        baseEnv({
          SWAGGER_ENABLED: 'false',
          COOKIE_SECURE: 'true',
          TRUST_PROXY: '1',
        }),
      ),
    ).toMatchObject({
      swaggerEnabled: false,
      cookieSecure: true,
      trustProxy: 1,
    });

    expect(
      resolveAuthConfig(
        baseEnv({
          NODE_ENV: 'production',
          CORS_ORIGINS: 'https://app.example',
          SWAGGER_ENABLED: 'true',
          TRUST_PROXY: 'false',
        }),
      ),
    ).toMatchObject({
      swaggerEnabled: true,
      trustProxy: false,
    });
  });

  it('в dev TRUST_PROXY=true разбирается в true, false — в false', () => {
    expect(resolveAuthConfig(baseEnv({ TRUST_PROXY: 'true' })).trustProxy).toBe(
      true,
    );
    expect(
      resolveAuthConfig(baseEnv({ TRUST_PROXY: 'false' })).trustProxy,
    ).toBe(false);
  });

  it('регистрация и CAPTCHA резолвятся из флагов; включённая CAPTCHA требует адаптер', () => {
    const config = resolveAuthConfig(
      baseEnv({
        AUTH_REGISTRATION_ENABLED: 'false',
        AUTH_CAPTCHA_ENABLED: 'true',
        AUTH_CAPTCHA_SECRET: 'captcha-secret-0123456789-abcdefghij',
      }),
    );

    expect(config.registrationEnabled).toBe(false);
    expect(config.captchaEnabled).toBe(true);
    expect(config.captchaSecret).toBe('captcha-secret-0123456789-abcdefghij');
    expect(config.captchaRequiresAdapter).toBe(true);
  });

  it('использует настроенные длительности (в секундах)', () => {
    const config = resolveAuthConfig(
      baseEnv({
        JWT_ACCESS_TTL: '1s',
        REFRESH_SLIDING_TTL: '2m',
        REFRESH_ABSOLUTE_TTL: '3h',
        REFRESH_GRACE_WINDOW: '4d',
      }),
    );

    expect(config.jwtAccessTtlSeconds).toBe(1);
    expect(config.refreshSlidingTtlSeconds).toBe(120);
    expect(config.refreshAbsoluteTtlSeconds).toBe(3 * 3600);
    expect(config.refreshGraceWindowSeconds).toBe(4 * 24 * 3600);
  });
});
