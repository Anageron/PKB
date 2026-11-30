import { describe, expect, it } from 'vitest';
import { envSchema } from './env.schema.js';

// Минимальный валидный набор — как в backend/.env (значения из окружения
// всегда строки, в т.ч. числа).
function validEnv(): Record<string, string> {
  return {
    POSTGRES_HOST: '127.0.0.1',
    POSTGRES_PORT: '5432',
    POSTGRES_USER: 'pkb',
    POSTGRES_PASSWORD: 'test-password-20-chars-ok',
    POSTGRES_DB: 'pkb',
  };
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
  });

  it('принимает явные PORT, NODE_ENV, LOG_LEVEL', () => {
    const parsed = envSchema.parse({
      ...validEnv(),
      PORT: '8080',
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
    });
    expect(parsed.PORT).toBe(8080);
    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.LOG_LEVEL).toBe('warn');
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
    const result = envSchema.safeParse(env);
    expect(result.success).toBe(false);
    if (result.success) throw new Error('unreachable');
    expect(result.error.issues.map((i) => String(i.path[0]))).toContain(key);
  });

  it('требует непустое значение: пустая строка не считается заданной', () => {
    const result = envSchema.safeParse({ ...validEnv(), POSTGRES_PASSWORD: '' });
    expect(result.success).toBe(false);
  });

  it('отклоняет нечисловой PORT и называет переменную', () => {
    const result = envSchema.safeParse({ ...validEnv(), PORT: 'abc' });
    expect(result.success).toBe(false);
    if (result.success) throw new Error('unreachable');
    expect(result.error.issues.map((i) => String(i.path[0]))).toContain('PORT');
  });

  it.each(['0', '65536', '99999'])('отклоняет порт вне диапазона: %s', (port) => {
    const result = envSchema.safeParse({ ...validEnv(), POSTGRES_PORT: port });
    expect(result.success).toBe(false);
  });

  it('отклоняет неизвестные значения NODE_ENV и LOG_LEVEL', () => {
    expect(
      envSchema.safeParse({ ...validEnv(), NODE_ENV: 'staging' }).success,
    ).toBe(false);
    expect(
      envSchema.safeParse({ ...validEnv(), LOG_LEVEL: 'verbose' }).success,
    ).toBe(false);
  });
});
