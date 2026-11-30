import { vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { connectWithRetry, createDataSourceWithRetry, createTypeOrmOptions } from './database.config.js';

function fakeLogger() {
  return { log: vi.fn(), error: vi.fn() };
}

function resolved(value: unknown) {
  return value as DataSource;
}

describe('connectWithRetry', () => {
  it('подключается успешно с N-й попытки и останавливается на ней', async () => {
    const ds = resolved({ isInitialized: true });
    let calls = 0;
    const connect = vi.fn(async () => {
      calls += 1;
      if (calls < 3) {
        throw new Error('connect ECONNREFUSED 127.0.0.1:5432');
      }
      return ds;
    });
    const logger = fakeLogger();

    const result = await connectWithRetry(connect, 5, 1, logger);

    expect(result).toBe(ds);
    expect(connect).toHaveBeenCalledTimes(3);
    // Две неудачи залогированы, успех — тоже
    expect(logger.error).toHaveBeenCalledTimes(2);
    expect(logger.log).toHaveBeenCalledTimes(1);
    expect(logger.log.mock.calls[0][0]).toContain('попытка 3/5');
  });

  it('после исчерпания попыток бросает понятное сообщение о недоступности базы', async () => {
    const connect = vi.fn(async () => {
      throw new Error('connect ETIMEDOUT');
    });
    const logger = fakeLogger();

    // Сообщение: суть + число попыток + последняя ошибка драйвера (без стека, без пароля)
    await expect(connectWithRetry(connect, 3, 1, logger)).rejects.toThrow(
      /База данных недоступна: исчерпано 3 попыток подключения.*connect ETIMEDOUT/s,
    );
    expect(connect).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenCalledTimes(3);
  });

  it('при attempts=1 делает ровно одну попытку без пауз', async () => {
    const connect = vi.fn(async () => {
      throw new Error('boom');
    });
    const started = Date.now();

    await expect(connectWithRetry(connect, 1, 10_000, fakeLogger())).rejects.toThrow(
      /исчерпано 1 попыток/,
    );

    expect(connect).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('createTypeOrmOptions', () => {
  function fakeConfig(env: Record<string, unknown>): ConfigService {
    return {
      getOrThrow: (key: string) => {
        if (!(key in env)) throw new Error(`missing ${key}`);
        return env[key];
      },
    } as unknown as ConfigService;
  }

  const env = {
    POSTGRES_HOST: '10.0.0.5',
    POSTGRES_PORT: 6543,
    POSTGRES_USER: 'some_user',
    POSTGRES_PASSWORD: 'some_password',
    POSTGRES_DB: 'some_db',
  };

  it('берёт все координаты из ConfigService (адрес не хардкодится)', () => {
    const options = createTypeOrmOptions(fakeConfig(env));

    expect(options).toMatchObject({
      type: 'postgres',
      host: '10.0.0.5',
      port: 6543,
      username: 'some_user',
      password: 'some_password',
      database: 'some_db',
    });
  });

  it('фиксирует synchronize:false, autoLoadEntities и гасит встроенный retry библиотеки', () => {
    const options = createTypeOrmOptions(fakeConfig(env));

    expect(options.synchronize).toBe(false);
    expect(options.autoLoadEntities).toBe(true);
    expect(options.retryAttempts).toBe(1);
    // Без таймаута pg может висеть вечно — retry бы не запускался
    expect((options as { connectTimeoutMS?: number }).connectTimeoutMS).toBe(5000);
    // Наш цикл подключается через хук forRootAsync, а не через options
    expect(typeof createDataSourceWithRetry).toBe('function');
  });

  it('бросает на отсутствующем обязательном ключе', () => {
    const { POSTGRES_DB: _omit, ...partial } = env;

    expect(() => createTypeOrmOptions(fakeConfig(partial))).toThrow(
      'missing POSTGRES_DB',
    );
  });
});
