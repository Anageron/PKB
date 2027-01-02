import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

// Единый формат ошибки (спека «Единый формат ошибок», план 2.7, D9):
// {statusCode, message, timestamp, path}. Известные HttpException сохраняют
// свой статус и сообщение (в т.ч. массив сообщений пайпа валидации),
// неизвестные ошибки схлопываются в 500 без внутренних подробностей —
// стек и текст оригинала уходят только в лог (pino, см. main.ts/useLogger).

/** Тело ошибки в едином формате. */
export interface ErrorPayload {
  statusCode: number;
  message: string;
  timestamp: string;
  path: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // Полный путь запроса без query. req.path брать нельзя: Express обрезает
    // его до точки монтирования, и глобальный префикс /api из URL исчезает
    // (живой прогон 03.12: 404 на /api/ давал path "/"; req.originalUrl —
    // исходный URL, не тронутый монтированием). Query исключаем намеренно:
    // секреты в URL — конвенция аддендума A1, в лог/ответ им места нет.
    const path = (request.originalUrl ?? request.url ?? request.path).split(
      '?',
    )[0];

    let statusCode = 500;
    let message = 'Internal server error';
    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      message = this.extractMessage(exception);
      // 404 маршрутизации Nest (notFound-слой) кладёт в message originalUrl
      // целиком, включая query («Cannot GET /api/nope?token=…», см.
      // routes-resolver.js). Собираем сообщение заново из method + path без
      // query (query-redaction D9); кастомные 404-сообщения не трогаем —
      // переписываем только шаблон «Cannot <METHOD> …».
      if (
        statusCode === 404 &&
        message.startsWith(`Cannot ${request.method} `)
      ) {
        message = `Cannot ${request.method} ${path}`;
      }
      // 5xx-исключения (явные GatewayTimeout и т.п.) — тоже события сервера,
      // печатаем, иначе в логе останется только ответ клиенту.
      if (statusCode >= 500) {
        this.logger.error(exception.stack ?? message);
      }
    } else {
      // Неизвестная ошибка: оригинал (текст + стек) — только в лог.
      this.logger.error(
        exception instanceof Error
          ? (exception.stack ?? exception.message)
          : String(exception),
      );
    }

    const payload: ErrorPayload = {
      statusCode,
      message,
      timestamp: new Date().toISOString(),
      path,
    };
    response.status(statusCode).json(payload);
  }

  /**
   * Сообщение из HttpException: getResponse() — строка, массив (пайп
   * валидации кидает BadRequestException(messages[]), см.
   * bad-request.exception.js → createBody ветка Array.isArray) или объект
   * {message}. Массив склеиваем через '; ' — поле message единого формата
   * обязано быть строкой (спека «Единый формат ошибок»).
   */
  private extractMessage(exception: HttpException): string {
    const raw = exception.getResponse();
    const candidate =
      typeof raw === 'string' || Array.isArray(raw)
        ? raw
        : ((raw as { message?: string | string[] })?.message ??
          exception.message);
    return Array.isArray(candidate) ? candidate.join('; ') : String(candidate);
  }
}
