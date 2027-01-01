import { describe, expect, it } from 'vitest';
import { envSchema, JWT_ACCESS_SECRET_PLACEHOLDER } from './env.schema.js';

const VALID_JWT_SECRET = 'pkb-test-secret-0123456789-abcdefghijklmnop';

// Минимальный валидный набор — как в backend/.env (значения из окружения
// всегда строки, в т.ч. числа).
function validEnv(): Record<string, string> {
  return {
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: '5432',
    POSTGRES_USER: 'pkb',
    POSTGRES_PASSWORD: 'test-password-20-chars-ok',
    POSTGRES_DB: 'pkb',
    JWT_ACCESS_SECRET: VALID_JWT_SECRET,
  };
}

function issuePaths(value: Record<string, string>): string[] {
  const result = envSchema.safeParse(value);
  expect(result.success).toBe(false);
  if (result.success) throw new Error('unreachable');
  return result.error.issues.map((issue) => String(issue.path[0]));
}

// Ошибки валидации должны называть переменную: у Zod-issues путь — её имя
// (@nestjs/config выводит "ИМЯ: текст" в сообщении о прерванном старте).

describe('envSchema', () => {
  it('принимает валидный набор, приводит порты к числам и даёт defaults', () => {
    const parsed = envSchema.parse(validEnv());
    expect(parsed.POSTGRES_PORT).toBe(5432);
    expect(parsed.PORT).toBe(3000);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.LOG_LEVEL).toBeUndefined();
    expect(parsed.JWT_ACCESS_SECRET).toBe(VALID_JWT_SECRET);
    expect(parsed.JWT_ACCESS_TTL).toBe('15m');
    expect(parsed.REFRESH_SLIDING_TTL).toBe('7d');
    expect(parsed.REFRESH_ABSOLUTE_TTL).toBe('30d');
    expect(parsed.REFRESH_GRACE_WINDOW).toBe('30s');
    expect(parsed.AUTH_REGISTRATION_ENABLED).toBe('true');
    expect(parsed.AUTH_CAPTCHA_ENABLED).toBe('false');
    expect(parsed.AUTH_CAPTCHA_SECRET).toBeUndefined();
    expect(parsed.SWAGGER_ENABLED).toBeUndefined();
    expect(parsed.COOKIE_SECURE).toBeUndefined();
    expect(parsed.CORS_ORIGINS).toBeUndefined();
    expect(parsed.TRUST_PROXY).toBe('false');
  });

  it('принимает явные PORT, NODE_ENV (production с https CORS), LOG_LEVEL', () => {
    const parsed = envSchema.parse({
      ...validEnv(),
      PORT: '8080',
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
      CORS_ORIGINS: 'https://app.example',
    });
    expect(parsed.PORT).toBe(8080);
    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.LOG_LEVEL).toBe('warn');
  });

  it('принимает явные значения всех новых ключей', () => {
    const parsed = envSchema.parse({
      ...validEnv(),
      JWT_ACCESS_TTL: '1s',
      REFRESH_SLIDING_TTL: '2m',
      REFRESH_ABSOLUTE_TTL: '3h',
      REFRESH_GRACE_WINDOW: '4d',
      AUTH_REGISTRATION_ENABLED: 'false',
      AUTH_CAPTCHA_ENABLED: 'true',
      AUTH_CAPTCHA_SECRET: 'captcha-secret-0123456789-abcdefghij',
      SWAGGER_ENABLED: 'false',
      COOKIE_SECURE: 'true',
      CORS_ORIGINS: 'http://localhost:5173, https://app.example',
      TRUST_PROXY: '2',
    });
    expect(parsed.JWT_ACCESS_TTL).toBe('1s');
    expect(parsed.REFRESH_SLIDING_TTL).toBe('2m');
    expect(parsed.REFRESH_ABSOLUTE_TTL).toBe('3h');
    expect(parsed.REFRESH_GRACE_WINDOW).toBe('4d');
    expect(parsed.AUTH_REGISTRATION_ENABLED).toBe('false');
    expect(parsed.AUTH_CAPTCHA_ENABLED).toBe('true');
    expect(parsed.AUTH_CAPTCHA_SECRET).toBe(
      'captcha-secret-0123456789-abcdefghij',
    );
    expect(parsed.SWAGGER_ENABLED).toBe('false');
    expect(parsed.COOKIE_SECURE).toBe('true');
    expect(parsed.CORS_ORIGINS).toBe(
      'http://localhost:5173, https://app.example',
    );
    expect(parsed.TRUST_PROXY).toBe('2');
  });

  it('игнорирует неизвестные переменные (PATH и прочее из process.env)', () => {
    const parsed = envSchema.parse({ ...validEnv(), PATH: 'C:\\Windows' });
    expect(parsed).not.toHaveProperty('PATH');
  });

  it.each([
    'POSTGRES_HOST',
    'POSTGRES_PORT',
    'POSTGRES_USER',
    'POSTGRES_PASSWORD',
    'POSTGRES_DB',
  ])('требует %s: отсутствующая переменная даёт ошибку с её именем', (key) => {
    const env = validEnv();
    delete env[key];
    expect(issuePaths(env)).toContain(key);
  });

  it('требует непустое значение: пустая строка не считается заданной', () => {
    const result = envSchema.safeParse({
      ...validEnv(),
      POSTGRES_PASSWORD: '',
    });
    expect(result.success).toBe(false);
  });

  it('отклоняет нечисловой PORT и называет переменную', () => {
    expect(issuePaths({ ...validEnv(), PORT: 'abc' })).toContain('PORT');
  });

  it.each(['0', '65536', '99999'])(
    'отклоняет порт вне диапазона: %s',
    (port) => {
      const result = envSchema.safeParse({
        ...validEnv(),
        POSTGRES_PORT: port,
      });
      expect(result.success).toBe(false);
    },
  );

  it('отклоняет неизвестные значения NODE_ENV и LOG_LEVEL', () => {
    expect(
      envSchema.safeParse({ ...validEnv(), NODE_ENV: 'staging' }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({ ...validEnv(), LOG_LEVEL: 'verbose' }).success,
    ).toBe(false);
  });

  it('требует JWT_ACCESS_SECRET и называет переменную', () => {
    const env = validEnv();
    delete env.JWT_ACCESS_SECRET;
    expect(issuePaths(env)).toContain('JWT_ACCESS_SECRET');
  });

  it.each([
    ['короче 32 символов', 'a'.repeat(31)],
    ['placeholder из .env.example', JWT_ACCESS_SECRET_PLACEHOLDER],
    ['changeme', 'changeme'],
    ['secret', 'secret'],
    ['2 различных символа', 'ab'.repeat(16)],
    ['7 различных символов', 'abcdefg'.repeat(5)],
  ])('отклоняет слабый JWT_ACCESS_SECRET: %s', (_name, secret) => {
    expect(issuePaths({ ...validEnv(), JWT_ACCESS_SECRET: secret })).toContain(
      'JWT_ACCESS_SECRET',
    );
  });

  it('принимает секрет ровно из 32 символов с 8 различными', () => {
    const parsed = envSchema.parse({
      ...validEnv(),
      JWT_ACCESS_SECRET: 'abcdefgh'.repeat(4),
    });
    expect(parsed.JWT_ACCESS_SECRET).toBe('abcdefgh'.repeat(4));
  });

  it.each([
    ['JWT_ACCESS_TTL', '0d'],
    ['JWT_ACCESS_TTL', 'abc'],
    ['REFRESH_SLIDING_TTL', '0s'],
    ['REFRESH_SLIDING_TTL', '30'],
    ['REFRESH_ABSOLUTE_TTL', '1.5h'],
    ['REFRESH_ABSOLUTE_TTL', '30w'],
    ['REFRESH_GRACE_WINDOW', '-1s'],
    ['JWT_ACCESS_TTL', ''],
  ])(
    'отклоняет некорректную длительность %s=%s с именем ключа',
    (key, value) => {
      expect(issuePaths({ ...validEnv(), [key]: value })).toContain(key);
    },
  );

  it.each([
    ['AUTH_REGISTRATION_ENABLED', 'yes'],
    ['AUTH_CAPTCHA_ENABLED', '1'],
    ['SWAGGER_ENABLED', 'on'],
    ['COOKIE_SECURE', 'TRUE'],
  ])('отклоняет не-boolean %s=%s с именем ключа', (key, value) => {
    expect(issuePaths({ ...validEnv(), [key]: value })).toContain(key);
  });

  it('требует AUTH_CAPTCHA_SECRET при включённой CAPTCHA', () => {
    const env = { ...validEnv(), AUTH_CAPTCHA_ENABLED: 'true' };
    expect(issuePaths(env)).toContain('AUTH_CAPTCHA_SECRET');
    expect(issuePaths({ ...env, AUTH_CAPTCHA_SECRET: 'short' })).toContain(
      'AUTH_CAPTCHA_SECRET',
    );
    expect(
      envSchema.safeParse({
        ...env,
        AUTH_CAPTCHA_SECRET: 'captcha-secret-0123456789-abcdefghij',
      }).success,
    ).toBe(true);
  });

  it('отклоняет короткий AUTH_CAPTCHA_SECRET даже при выключенной CAPTCHA', () => {
    expect(
      issuePaths({ ...validEnv(), AUTH_CAPTCHA_SECRET: 'too-short' }),
    ).toContain('AUTH_CAPTCHA_SECRET');
  });

  it('CORS_ORIGINS: в dev/test список необязателен и принимает http/https', () => {
    expect(envSchema.safeParse(validEnv()).success).toBe(true);
    expect(
      envSchema.safeParse({
        ...validEnv(),
        CORS_ORIGINS: 'http://localhost:5173,https://app.example',
      }).success,
    ).toBe(true);
  });

  it.each([
    'http://localhost:5173/',
    'http://localhost:5173/path',
    'http://localhost:5173?x=1',
    'http://localhost:5173#hash',
    'http://user:pass@localhost:5173',
    'http://localhost:5173,,https://app.example',
    '',
    '*',
    'null',
    'localhost:5173',
    'ftp://localhost:5173',
  ])('CORS_ORIGINS отклоняет некорректный элемент: %s', (origins) => {
    expect(issuePaths({ ...validEnv(), CORS_ORIGINS: origins })).toContain(
      'CORS_ORIGINS',
    );
  });

  it('production: требует CORS_ORIGINS и только https', () => {
    const prod = { ...validEnv(), NODE_ENV: 'production' };
    expect(issuePaths(prod)).toContain('CORS_ORIGINS');
    expect(
      issuePaths({ ...prod, CORS_ORIGINS: 'http://localhost:5173' }),
    ).toContain('CORS_ORIGINS');
    expect(
      issuePaths({
        ...prod,
        CORS_ORIGINS: 'https://app.example,http://localhost:5173',
      }),
    ).toContain('CORS_ORIGINS');
    expect(
      envSchema.safeParse({
        ...prod,
        CORS_ORIGINS: 'https://app.example',
      }).success,
    ).toBe(true);
  });

  it('production: запрещает COOKIE_SECURE=false с именем ключа', () => {
    const prod = {
      ...validEnv(),
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.example',
    };
    expect(issuePaths({ ...prod, COOKIE_SECURE: 'false' })).toContain(
      'COOKIE_SECURE',
    );
    expect(
      envSchema.safeParse({ ...prod, COOKIE_SECURE: 'true' }).success,
    ).toBe(true);
  });

  it('production: запрещает TRUST_PROXY=true, но false и число хопов допустимы', () => {
    const prod = {
      ...validEnv(),
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.example',
    };
    expect(issuePaths({ ...prod, TRUST_PROXY: 'true' })).toContain(
      'TRUST_PROXY',
    );
    expect(envSchema.safeParse({ ...prod, TRUST_PROXY: 'false' }).success).toBe(
      true,
    );
    expect(envSchema.safeParse({ ...prod, TRUST_PROXY: '1' }).success).toBe(
      true,
    );
  });

  it('вне production TRUST_PROXY=true допустим', () => {
    expect(
      envSchema.safeParse({ ...validEnv(), TRUST_PROXY: 'true' }).success,
    ).toBe(true);
  });

  it.each(['abc', '-1', '1.5', ''])(
    'отклоняет некорректный TRUST_PROXY=%s с именем ключа',
    (value) => {
      expect(issuePaths({ ...validEnv(), TRUST_PROXY: value })).toContain(
        'TRUST_PROXY',
      );
    },
  );
});
