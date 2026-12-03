import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DestinationStream } from 'pino';
import { pino } from 'pino';
import type { Options } from 'pino-http';
import { stdSerializers } from 'pino-http';
import { createPinoHttpOptions, resolveLogLevel } from './logger.config.js';

interface TransportTarget {
  target: string;
  level?: string;
  options?: Record<string, unknown>;
}

// Options.transport — union (targets | одиночная цель | функция);
// в этих тестах ожидаем именно targets-массив, иначе — ошибка теста.
function targetsOf(options: Options): TransportTarget[] {
  const transport = options.transport;
  if (transport && typeof transport === 'object' && 'targets' in transport) {
    return transport.targets as TransportTarget[];
  }
  throw new Error('ожидался transport.targets');
}

describe('resolveLogLevel', () => {
  it('development без LOG_LEVEL → debug (спец. сценарий «Уровень для разработки»)', () => {
    expect(resolveLogLevel({ NODE_ENV: 'development' })).toBe('debug');
  });

  it('production без LOG_LEVEL → info (сценарий «Уровень для продакшена»)', () => {
    expect(resolveLogLevel({ NODE_ENV: 'production' })).toBe('info');
  });

  it('test без LOG_LEVEL → debug (подробность в тестах полезна)', () => {
    expect(resolveLogLevel({ NODE_ENV: 'test' })).toBe('debug');
  });

  it('явный LOG_LEVEL главнее окружения (production + debug → debug)', () => {
    expect(resolveLogLevel({ NODE_ENV: 'production', LOG_LEVEL: 'debug' })).toBe(
      'debug',
    );
    expect(resolveLogLevel({ NODE_ENV: 'development', LOG_LEVEL: 'warn' })).toBe(
      'warn',
    );
  });
});

describe('createPinoHttpOptions', () => {
  it('уровень из resolveLogLevel попадает в pinoHttp.level', () => {
    expect(createPinoHttpOptions({ NODE_ENV: 'production' }).level).toBe('info');
    expect(
      createPinoHttpOptions({ NODE_ENV: 'production', LOG_LEVEL: 'trace' }).level,
    ).toBe('trace');
  });

  it('development: консоль — pino-pretty, плюс JSON-файл', () => {
    const targets = targetsOf(createPinoHttpOptions({ NODE_ENV: 'development' }));
    expect(targets.map((t) => t.target)).toEqual(['pino-pretty', 'pino/file']);
    // вторая цель — файл: destination задан, каталог создаётся
    expect(targets[1].options?.destination).toBe('logs/app.log');
    expect(targets[1].options?.mkdir).toBe(true);
  });

  it('production: консоль — pino/file без destination (stdout, JSON), файл тот же', () => {
    const targets = targetsOf(createPinoHttpOptions({ NODE_ENV: 'production' }));
    expect(targets.map((t) => t.target)).toEqual(['pino/file', 'pino/file']);
    expect(targets[0].options).toBeUndefined();
    expect(targets[1].options?.destination).toBe('logs/app.log');
  });

  // Цель без level в multistream pino получает молча info и режет debug —
  // ловушка подтверждена прогоном (pino lib/multistream.js DEFAULT_INFO_LEVEL).
  it('каждая цель наследует разрешённый уровень (ловушка multistream)', () => {
    const dev = targetsOf(createPinoHttpOptions({ NODE_ENV: 'development' }));
    expect(dev.map((t) => t.level)).toEqual(['debug', 'debug']);
    const prod = targetsOf(createPinoHttpOptions({ NODE_ENV: 'production', LOG_LEVEL: 'warn' }));
    expect(prod.map((t) => t.level)).toEqual(['warn', 'warn']);
  });
});

// Аддендум A1 (задача 7.4): секретные заголовки не должны попадать в лог.
describe('redact секретных заголовков (спека «Редактирование чувствительных данных в логах»)', () => {
  it('redact входит в опции pino-http: три пути и censor [Redacted]', () => {
    expect(createPinoHttpOptions({ NODE_ENV: 'production' }).redact).toEqual({
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
      ],
      censor: '[Redacted]',
    });
  });

  // Функциональная проверка: тот же конвейер, что у pino-http (logger.js:227
  // передаёт opts, включая redact, прямо в pino; сериализаторы — std).
  // transport здесь не нужен: pino редактирует В ОСНОВНОМ ПОТОКЕ (lib/tools.js:
  // в asJson сначала serializers[key], затем stringifiers[key]), поэтому
  // консоль и файл получают уже отредактированную строку — цели на redact
  // влиять не могут.
  function logRequestThroughRedaction(): string {
    const options = createPinoHttpOptions({ NODE_ENV: 'production' });
    const lines: string[] = [];
    const dest: DestinationStream = {
      write: (chunk) => {
        lines.push(chunk);
      },
    };
    const logger = pino(
      {
        level: options.level,
        redact: options.redact,
        serializers: { req: stdSerializers.req, res: stdSerializers.res },
      },
      dest,
    );

    // Имитация Node-объектов: имена заголовков строчные — Node их так
    // нормализует и на входе (req.headers), и на выходе (getHeaders());
    // именно этот объект сериализатор переносит в запись (req.js:88, res.js:38).
    const rawReq = {
      method: 'POST',
      url: '/api/notes',
      headers: {
        authorization: 'Bearer token-S3Cr3t',
        cookie: 'session=cookie-S3Cr3t',
        'user-agent': 'curl/8.19.1',
        'content-type': 'application/json',
      },
    } as unknown as IncomingMessage;
    const rawRes = {
      statusCode: 201,
      headersSent: true,
      // getHeaders() для set-cookie отдаёт массив строк — редокт цензит всё поле.
      getHeaders: () => ({
        'set-cookie': ['session=cookie-S3Cr3t; Path=/; HttpOnly', 'theme=dark'],
        'content-type': 'application/json; charset=utf-8',
        'x-request-id': 'req-42',
      }),
    } as unknown as ServerResponse;

    // Как в реальном запросе (pino-http передаёт в logger.info исходные
    // объекты, а сериализатор превращает их внутри asJson — pino lib/tools.js).
    // Двойная сериализация (вручную + сериализатором логгера) ломает res:
    // второй resSerializer не находит getHeaders() и теряет headers —
    // этот прогон это и подтверждает.
    logger.info({ req: rawReq, res: rawRes }, 'request completed');
    if (lines.length !== 1) {
      throw new Error(`ожидалась 1 строка лога, получено ${lines.length}`);
    }
    return lines[0];
  }

  interface SerializedLogEntry {
    req: { headers: Record<string, unknown> };
    res: { headers: Record<string, unknown> };
  }

  it('Authorization и Cookie запроса отредактированы (сценарий «Запрос с токеном»)', () => {
    const entry = JSON.parse(logRequestThroughRedaction()) as SerializedLogEntry;
    expect(entry.req.headers.authorization).toBe('[Redacted]');
    expect(entry.req.headers.cookie).toBe('[Redacted]');
  });

  it('Set-Cookie ответа отредактирован (сценарий «Ответ, устанавливающий cookie»)', () => {
    const entry = JSON.parse(logRequestThroughRedaction()) as SerializedLogEntry;
    expect(entry.res.headers['set-cookie']).toBe('[Redacted]');
  });

  it('несекретные заголовки сохранены как есть (сценарий «Несекретные заголовки сохраняются»)', () => {
    const entry = JSON.parse(logRequestThroughRedaction()) as SerializedLogEntry;
    expect(entry.req.headers['user-agent']).toBe('curl/8.19.1');
    expect(entry.req.headers['content-type']).toBe('application/json');
    expect(entry.res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(entry.res.headers['x-request-id']).toBe('req-42');
  });

  // Главный смысл спеки: секрет не должен остаться в записи нигде (не только
  // под своим путём) — проверяем сырую строку, а не разобранный объект.
  it('в строке лога не остаётся ни токена, ни значения cookie', () => {
    const raw = logRequestThroughRedaction();
    expect(raw).not.toMatch(/token-S3Cr3t|cookie-S3Cr3t/);
    expect(raw).toContain('[Redacted]');
    // 'theme=dark' — второй cookie в массиве set-cookie: цензор заменяет
    // всё поле (весь массив) одной строкой, ни один элемент не виден.
    // 'req-42' (x-request-id) — отдельный несекретный заголовок, он остаётся.
    expect(raw).not.toContain('theme=dark');
  });
});
