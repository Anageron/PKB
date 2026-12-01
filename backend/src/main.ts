import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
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

  // URL-схема (design.md D6): бизнес-маршруты — под /api, /health — вне
  // префикса. exclude ссылаётся на маршрут будущего HealthController
  // (группа 9); контроллеров пока нет — исключение «мёртвое», но безопасное.
  // Порядок важен: префикс задаётся до SwaggerModule.setup — setup читает
  // зарегистрированный глобальный префикс приложения.
  app.setGlobalPrefix('api', { exclude: ['health'] });

  // OpenAPI-документация (спека «OpenAPI-документация»): DocumentBuilder —
  // «шапка» документа (title/version/description), createDocument — сканирует
  // контроллеры и строит paths. Документ — фабрикой (ленивая генерация по
  // запросу, рекомендация доков): при первом обращении к адресам приложение
  // уже инициализировано и все маршруты просканированы.
  const config = new DocumentBuilder()
    .setTitle('PKB API')
    .setDescription('REST API персональной базы знаний PKB')
    .setVersion('1.0')
    .build();
  const documentFactory = () => SwaggerModule.createDocument(app, config);
  // UI — /api/docs; JSON-спека — /api-json. Без jsonDocumentUrl спека
  // отдавалась бы на /api/docs-json (доки Nest), а план/фаза 11.2 ждут /api-json.
  SwaggerModule.setup('api/docs', app, documentFactory, {
    jsonDocumentUrl: 'api-json',
  });

  // Порт из валидированной конфигурации, не из process.env напрямую
  // (спека «Старт с валидной конфигурацией»: «зашиваться в код» запрещено).
  // generic Env типизирует ключи схемы, getOrThrow — схема точно прошла.
  const port = app.get(ConfigService).getOrThrow<Env['PORT']>('PORT');
  await app.listen(port);
}
await bootstrap();
