import type { Options } from 'pino-http';
import type { Level } from 'pino';
import type { Env } from './env.schema.js';

// Уровень и цели вывода логов (спека «Структурированное логирование», D7).
// Логика выбора живёт здесь, а не в env-схеме: у LOG_LEVEL намеренно нет
// default в схеме — «уровень по окружению выбирает группа 7» (урок 2.3).

/** Файл JSON-логов; путь относительно cwd запуска — приложение стартует из backend/. */
export const LOG_FILE = 'logs/app.log';

export type LoggerEnv = Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>;

/**
 * Явный LOG_LEVEL всегда главнее окружения; иначе default по NODE_ENV:
 * production → info, development/test → debug (в тестах подробность полезна).
 */
export function resolveLogLevel(env: LoggerEnv): Level {
  if (env.LOG_LEVEL) {
    return env.LOG_LEVEL;
  }
  return env.NODE_ENV === 'production' ? 'info' : 'debug';
}

/**
 * pino `redact` секретных заголовков (спека «Редактирование чувствительных
 * данных в логах», задача 7.4).
 *
 * Пути соответствуют СЕРИАЛИЗОВАННОЙ структуре pino-http, а не исходным
 * объектам Node: дефолтные сериализаторы pino-std-serializers@7 переносят
 * заголовки как есть — req.js:88 (`_req.headers = req.headers`) и res.js:38
 * (`_res.headers = res.getHeaders()`); Node в обоих случаях опускает имена
 * заголовков, поэтому пути — строчные authorization/cookie/set-cookie, а
 * ключ с дефисом — в скобках (синтаксис поддержан в @pinojs/redact@0.4).
 * Пино применяет redact после сериализаторов и в основном потоке
 * (pino lib/tools.js: в asJson сначала serializers[key], затем
 * stringifiers[key]) — цензор доходит и до консоли, и до файла независимо
 * от transport-целей.
 *
 * Цензор по умолчанию в pino и так '[Redacted]' (lib/redaction.js:9), но
 * фиксируем явно — форма закреплена спекой и задачей.
 *
 * Конвенция (аддендум A1, design.md D7): прикладные логи НЕ пишут пароли и
 * токены явно. Query-строка URL, поля `query`/`params` и query из `Referer`
 * срезаются отдельным req-сериализатором ниже (D9, query-redaction): redact
 * их не спасает — секреты в query сериализуются как обычные поля.
 */
const LOG_REDACT: NonNullable<Options['redact']> = {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
  ],
  censor: '[Redacted]',
};

/**
 * Форма запроса после std-сериализатора pino-std-serializers@7 (req.js):
 * id/method/url/query/params/headers/remoteAddress/remotePort. Поля необязательны,
 * потому что сериализатор может получить и сырой req (если pino-http не
 * оборачивает его — wrapSerializers: false).
 */
interface LoggableRequest {
  url?: unknown;
  query?: unknown;
  params?: unknown;
  headers?: unknown;
}

/**
 * Query-redaction для request-логов (спека «Редактирование чувствительных
 * данных в логах», D9):
 * - `url` (std-сериализатор берёт req.originalUrl/req.path) — режем на '?'
 *   безопасным split, без парсинга URL (не падает на невалидной строке);
 * - поля `query` и `params` удаляем целиком: pino-std-serializers копирует
 *   req.query в лог отдельным полем (req.js:60), и одного url мало;
 * - заголовок `referer` (Node нормализует имена к нижнему регистру) чистим
 *   от query тем же split. std-сериализатор кладёт сюда сам объект
 *   req.headers (req.js:88), поэтому делаем копию, а не мутируем исходный
 *   запрос; остальные заголовки (включая секретные для redact) остаются на
 *   месте — пути redact `req.headers.authorization/cookie` продолжают
 *   срабатывать после сериализатора.
 *
 * pino-http по умолчанию оборачивает кастомный `serializers.req` через
 * wrapRequestSerializer (logger.js): на вход приходит уже результат
 * std-сериализатора, поэтому мутируем его поля и возвращаем тот же объект.
 */
function redactRequestForLog(req: LoggableRequest): LoggableRequest {
  delete req.query;
  delete req.params;

  if (typeof req.url === 'string') {
    req.url = req.url.split('?')[0];
  }

  if (req.headers && typeof req.headers === 'object') {
    const headers = req.headers as Record<string, unknown>;
    if (typeof headers.referer === 'string') {
      req.headers = {
        ...headers,
        referer: headers.referer.split('?')[0],
      };
    }
  }

  return req;
}

/**
 * Опции pino для pino-http (Params.pinoHttp в LoggerModule).
 *
 * transport.targets — несколько приёмников одной записи (pino docs):
 * консоль + файл. Файл всегда JSON (требование спеки); mkdir делает
 * sonic-boom, которого pino/file достигает через pino.destination.
 * Консоль: в development — pino-pretty (читаемость; машина читает файл),
 * в остальных окружениях — 'pino/file' без destination = stdout как есть,
 * т.е. тоже JSON (проверено в node_modules/pino/file.js: dest: opts.destination || 1).
 *
 * ⚠ level у каждой цели обязателен: при двух и более целях pino строит
 * multistream, а цель без level в нём молча получает info (pino
 * lib/multistream.js: DEFAULT_INFO_LEVEL) и режет debug/trace даже при
 * разрешённом уровне логгера. Одна цель multistream не проходит
 * (lib/worker.js) — поэтому ловушка видна только при >=2 целей.
 */
export function createPinoHttpOptions(env: LoggerEnv): Options {
  const level = resolveLogLevel(env);
  const consoleTarget =
    env.NODE_ENV === 'development'
      ? {
          target: 'pino-pretty',
          level,
          options: {
            colorize: true,
            translateTime: 'SYS:HH:MM:ss.l',
            ignore: 'pid,hostname',
          },
        }
      : { target: 'pino/file', level };

  return {
    level,
    redact: LOG_REDACT,
    serializers: {
      req: redactRequestForLog,
    },
    transport: {
      targets: [
        consoleTarget,
        {
          target: 'pino/file',
          level,
          options: { destination: LOG_FILE, mkdir: true },
        },
      ],
    },
  };
}
