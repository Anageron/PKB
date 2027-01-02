import { Logger } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ErrorPayload } from './all-exceptions.filter.js';

// «Последняя дверь» Express-стека (задача 8.4, решение по итогам 2.7).
// why: при глобальном префиксе notFound-слой Nest монтируется только внутри
// /api и на исключённых маршрутах (express-adapter.js:194-210). Пути вне
// префикса завершаются HTML-страницей finalhandler Express — мимо паспорта
// (спека «Единый формат ошибок») и невидимо в request-логах (pino-http там
// же, где и Nest-слой). Этот handler, повешенный ПОСЛЕ app.init(), дописан
// в конец стека: контроллеры, swagger и собственные 404 Nest смонтированы
// раньше и матчатся первыми — сюда долетает только бесхозное.

const logger = new Logger('root-not-found');

/**
 * Регистрирует корневой 404 в едином формате + warn-строку в лог (видно
 * сканирование/опечатки путей). Вызывать после await app.init() и до
 * app.listen() — listen не переинициализирует приложение
 * (nest-application.js:307-309, флаг isInitialized), поэтому порядок
 * «сначала все маршруты, потом мы» гарантирован.
 */
export function registerRootNotFound(app: INestApplication): void {
  // use() — обёртка adapter.use(), т.е. app.use() Express: аргумент-функция
  // с arity 2 — обычный middleware, а не error-обработчик (у того 4 аргумента).
  app.use((req: Request, res: Response) => {
    // path и message — без query (спека «Единый формат ошибок», query-redaction
    // D9): секреты не должны попадать ни в ответ, ни в лог. Сообщение
    // совпадает с notFound-слоем Nest («Cannot METHOD /path»), который теперь
    // тоже очищает query в AllExceptionsFilter.
    const rawUrl = req.originalUrl ?? req.url;
    const path = rawUrl.split('?')[0];
    const payload: ErrorPayload = {
      statusCode: 404,
      message: `Cannot ${req.method} ${path}`,
      timestamp: new Date().toISOString(),
      path,
    };
    logger.warn(`${req.method} ${payload.path} — ${req.ip}`);
    res.status(404).json(payload);
  });
}
