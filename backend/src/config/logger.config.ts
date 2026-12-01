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
