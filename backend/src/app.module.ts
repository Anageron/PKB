import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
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
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
