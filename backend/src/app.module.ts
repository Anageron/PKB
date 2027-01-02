import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import {
  createDataSourceWithRetry,
  createTypeOrmOptions,
} from './config/database.config.js';
import { envSchema } from './config/env.schema.js';
import type { Env } from './config/env.schema.js';
import { createPinoHttpOptions } from './config/logger.config.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    // Валидация env при старте (спека «Старт с валидной конфигурацией»):
    // Standard Schema нативна для @nestjs/config 12 (design.md, D3).
    // Ошибка валидации бросается на инициализации модуля — до открытия
    // порта. isGlobal: ConfigService доступен без импорта в каждом модуле.
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envSchema,
    }),
    // Структурированное логирование (спека «Структурированное логирование»,
    // D7): pino + pino-http (логи запросов монтирует сам LoggerModule).
    // Уровень и цели вывода — из env через createPinoHttpOptions (7.1–7.2).
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: createPinoHttpOptions({
          NODE_ENV: config.getOrThrow<Env['NODE_ENV']>('NODE_ENV'),
          LOG_LEVEL: config.get<Env['LOG_LEVEL']>('LOG_LEVEL'),
        }),
      }),
    }),
    // Health check (спека «Health check», план 2.8): GET /health; маршрут
    // вне /api за счёт exclude в setGlobalPrefix (configure-app.ts).
    HealthModule,
    // Подключение к БД с повторными попытками на старте (спека «Устойчивое
    // подключение», D4 фазы 1). Координаты — только из ConfigService;
    // цикл retry — в createDataSourceWithRetry (src/config/database.config.ts).
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createTypeOrmOptions,
      dataSourceFactory: createDataSourceWithRetry,
    }),
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
