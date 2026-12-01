import type { Options } from 'pino-http';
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
