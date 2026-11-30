import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createDataSourceWithRetry, createTypeOrmOptions } from './config/database.config.js';
import { envSchema } from './config/env.schema.js';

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
