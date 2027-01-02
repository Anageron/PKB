import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { Application, NextFunction, Request, Response } from 'express';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { parseTrustProxy } from './config/auth.config.js';
import type { Env } from './config/env.schema.js';

// Единая HTTP-обвязка приложения (design.md D9): main.ts и тесты собирают
// конвейер одним вызовом, чтобы e2e проверяли прод-порядок middleware, а не
// его копию (находка CR M2 — bootstrap дублировался в тестах).
//
// Пока в обвязку входят только foundation-части пайплайна 2; helmet, CORS и
// гейт Swagger по SWAGGER_ENABLED добавляются в задачах 7.2–7.3 (до их
// завершения обвязка не считается production-ready и промежуточные коммиты
// не выкатываются).

/** Минимум валидированного env, нужный configureApp (расширяется в 7.2–7.3). */
export type ConfigureAppEnv = Pick<Env, 'TRUST_PROXY'>;

const AUTH_PATH_PREFIX = '/api/auth';

/**
 * Собирает глобальный конвейер приложения:
 * - `trust proxy` из `TRUST_PROXY` (D5/D6): Express определяет IP клиента
 *   для throttler и логов; `false`/`true`/число хопов уже разобраны парсером;
 * - `cookie-parser` (D5): парсит `Cookie` в `req.cookies` (unsigned);
 * - `Cache-Control: no-store` для всех ответов под `/api/auth/*`, включая
 *   ошибки: middleware ставит заголовок до обработки, поэтому он остаётся и
 *   на ответе AllExceptionsFilter;
 * - глобальный фильтр ошибок и пайп валидации (единый формат ошибок, D3);
 * - глобальный префикс `/api` с исключением `/health`;
 * - Swagger UI `/api/docs` и машиночитаемая спека `/api-json`. Гейт по
 *   `SWAGGER_ENABLED` появится в задаче 7.2 — до неё маршруты безусловны.
 *
 * Вызывать до `app.init()`: middleware и префикс должны быть на месте к
 * регистрации контроллеров; `registerRootNotFound(app)` — после `app.init()`
 * (как и раньше, «последняя дверь»).
 */
export function configureApp(
  app: INestApplication,
  env: ConfigureAppEnv,
): void {
  // Express-настройка живёт на instance адаптера (интерфейс HttpServer метода
  // set() не объявляет — приводим instance к Express Application).
  const server = app.getHttpAdapter().getInstance() as Application;
  server.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

  app.use(cookieParser());

  // Путь — фактический URL запроса с глобальным префиксом: Express-монтирование
  // /api/auth срабатывает и на /api/auth/... вложенные маршруты, и на 404
  // внутри этой зоны (заголовок выставляется до notFound-слоя Nest).
  app.use(
    AUTH_PATH_PREFIX,
    (_req: Request, res: Response, next: NextFunction): void => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
  );

  // Глобальный фильтр ошибок (спека «Единый формат ошибок»): любой ответ об
  // ошибке — {statusCode, message, timestamp, path}; неизвестные исключения →
  // 500 без стек-трейса (оригинал — только в лог). Регистрируется после
  // useLogger в main.ts, чтобы logger.error внутри фильтра тоже шёл в pino.
  app.useGlobalFilters(new AllExceptionsFilter());

  // Валидация входных данных через Standard Schema (D3): схемы навешиваются
  // на параметры контроллеров — @Body({ schema: … }) (route-params.decorator.js,
  // metadata.schema) — и проверяются этим пайпом до бизнес-логики. Секрет
  // спеки «Валидация входных данных»: неизвестные поля отклоняются строгими
  // схемами (z.strictObject), а не пайпом; ответы пайпа (BadRequestException
  // с массивом сообщений) форматирует AllExceptionsFilter.
  app.useGlobalPipes(new StandardSchemaValidationPipe());

  // URL-схема (design.md D6): бизнес-маршруты — под /api, /health — вне
  // префикса (контроллер — src/health/, группа 9). exclude матчит маршрут
  // HealthController, поэтому /health не получает префикс.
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
}
