import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { registerRootNotFound } from './common/root-not-found.js';
import { configureApp } from './configure-app.js';
import type { Env } from './config/env.schema.js';

async function bootstrap() {
  // bufferLogs: старт-логи Nest копятся, пока логгер не подключён, и
  // сливаются после useLogger (канонический приём nestjs-pino, README) —
  // иначе системные строки инициализации уйдут дефолтным ConsoleLogger.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  // Дефолтный логгер Nest заменяется на pino (D7): все this.logger.* и
  // системные логи идут в JSON-поток. До listen()/init() — иначе буфер
  // сольётся в старый логгер.
  app.useLogger(app.get(Logger));

  // Единая HTTP-обвязка (design.md D9, src/configure-app.ts): trust proxy,
  // cookie-parser, no-store для /api/auth/*, глобальный фильтр ошибок,
  // пайп валидации, префикс /api (health вне префикса) и Swagger. Вызывается
  // после useLogger, чтобы logger.error внутри фильтра тоже шёл в pino.
  const config = app.get(ConfigService);
  configureApp(app, {
    TRUST_PROXY: config.getOrThrow<Env['TRUST_PROXY']>('TRUST_PROXY'),
  });

  // Порт из валидированной конфигурации, не из process.env напрямую
  // (спека «Старт с валидной конфигурацией»: «зашиваться в код» запрещено).
  // generic Env типизирует ключи схемы, getOrThrow — схема точно прошла.
  const port = config.getOrThrow<Env['PORT']>('PORT');

  // Порядок для «последней двери» (задача 8.4): init() регистрирует контроллеры,
  // notFound-слой и error-слой Nest; после этого app.use() попадает в конец
  // Express-стека и ловит только бесхозные пути (вне /api). listen() после
  // init() не переинициализирует приложение — маршрут «сначала всё, потом мы»
  // не ломается.
  await app.init();
  registerRootNotFound(app);
  await app.listen(port);
}
await bootstrap();
