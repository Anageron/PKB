import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.schema.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Порт из валидированной конфигурации, не из process.env напрямую
  // (спека «Старт с валидной конфигурацией»: «зашиваться в код» запрещено).
  // generic Env типизирует ключи схемы, getOrThrow — схема точно прошла.
  const port = app.get(ConfigService).getOrThrow<Env['PORT']>('PORT');
  await app.listen(port);
}
await bootstrap();
