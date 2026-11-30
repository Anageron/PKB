import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { TypeOrmDataSourceFactory, TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

// Проект D4 (фаза 1): бэкенд на хосте не видит healthcheck Compose, поэтому
// готовность БД обеспечивает приложение — ограниченный цикл попыток при старте
// и явное падение после исчерпания (спека «Устойчивое подключение к БД»).
//
// В @nestjs/typeorm 12 есть встроенный retry (handleRetry: 10 попыток × 3 с,
// финальная ошибка — сырая от pg). Мы его отключаем (retryAttempts: 1) и
// делаем свой цикл здесь: спека требует ПОНЯТНОЕ сообщение о недоступности
// базы, а формулировку «сырой» ошибки драйвера мы не контролируем; свой цикл
// ещё и тестируется моком подключения (задача 5.4). Механика: хук
// dataSourceFactory позволяет создать DataSource самому, а модуль пропускает
// initialize() для уже инициализированного (typeorm-core.module.js).

export const DB_CONNECT_ATTEMPTS = 6;
export const DB_CONNECT_DELAY_MS = 3000;

interface RetryLogger {
  log(message: string): void;
  error(message: string): void;
}

/**
 * Подключается через connect() до успеха либо исчерпания attempts попыток,
 * между попытками пауза delayMs. Бросает ошибку с числом попыток — старт
 * приложения прерывается на её выбросе (порт ещё не открыт).
 */
export async function connectWithRetry(
  connect: () => Promise<DataSource>,
  attempts: number = DB_CONNECT_ATTEMPTS,
  delayMs: number = DB_CONNECT_DELAY_MS,
  logger: RetryLogger = new Logger('Database'),
): Promise<DataSource> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const dataSource = await connect();
      logger.log(`Подключение к базе выполнено (попытка ${attempt}/${attempts})`);
      return dataSource;
    } catch (error) {
      lastError = error;
      logger.error(
        `Попытка ${attempt}/${attempts}: ${(error as Error)?.message ?? error}`,
      );
    }
    if (attempt < attempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error(
    `База данных недоступна: исчерпано ${attempts} попыток подключения. ` +
      `Последняя ошибка: ${(lastError as Error)?.message ?? lastError}`,
  );
}

/**
 * Опции TypeOrmModule для forRootAsync: все координаты БД — из валидированной
 * конфигурации (ключи POSTGRES_*, контракт фазы 1), адрес не хардкодится.
 * retryAttempts: 1 отключает встроенный ретрай библиотеки — цикл делает
 * createDataSourceWithRetry, передаваемый в forRootAsync (см. app.module.ts).
 */
export function createTypeOrmOptions(
  config: ConfigService,
): TypeOrmModuleOptions {
  return {
    type: 'postgres',
    host: config.getOrThrow<string>('POSTGRES_HOST'),
    port: config.getOrThrow<number>('POSTGRES_PORT'),
    username: config.getOrThrow<string>('POSTGRES_USER'),
    password: config.getOrThrow<string>('POSTGRES_PASSWORD'),
    database: config.getOrThrow<string>('POSTGRES_DB'),
    // Схема БД неизменна: таблицы — только миграциями (фаза 3), спека
    // «Неизменность схемы базы при работе приложения».
    synchronize: false,
    autoLoadEntities: true,
    // Встроенный retry библиотеки гасим: цикл — в нашем хуке.
    retryAttempts: 1,
    // У pg по умолчанию НЕТ таймаута подключения (typeorm docs: undefined/0 — без
    // таймаута). Без него «висящий» порт (пережитый Docker Desktop публикует
    // порт, но не отвечает) навсегда подвешивает initialize(), и в наш цикл
    // попыток ошибка не прилетает вовсе. 5 с с запасом для локального старта.
    connectTimeoutMS: 5000,
  };
}

/**
 * Хук TypeOrmModule.forRootAsync: создаёт DataSource и подключает его с нашим
 * циклом попыток. Модуль пропускает initialize() для уже инициализированного
 * источника (typeorm-core.module.js), а при выброшенной ошибке старт
 * приложения прерывается до открытия порта.
 */
export const createDataSourceWithRetry: TypeOrmDataSourceFactory = async (
  options,
) => {
  if (!options) {
    throw new Error('dataSourceFactory: опции подключения не переданы');
  }
  // host/port есть не во всех вариантах union DataSourceOptions — сужаем через in.
  const target =
    'host' in options
      ? `${options.host}:${'port' in options ? options.port : '?'}`
      : '?';
  return connectWithRetry(
    () => new DataSource(options).initialize(),
    DB_CONNECT_ATTEMPTS,
    DB_CONNECT_DELAY_MS,
    new Logger(`Database ${target}`),
  );
};
