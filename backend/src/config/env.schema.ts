import { z } from 'zod';

// Контракт POSTGRES_* зафиксирован спекой database-infrastructure (фаза 1)
// и читается docker-compose.yml: имена и семантика не меняются, ключи
// добавляются только аддитивно (design.md, D9).
//
// Все значения приходят из окружения строками, поэтому числовые порты —
// z.coerce.number(): "5432" станет 5432, а "abc" — ошибкой валидации с
// именем переменной в сообщении (@nestjs/config форматирует issues как
// "PORT: <текст>"). Пустая строка приводится к 0 и отсекается min(1):
// POSTGRES_PASSWORD= не считается заданным.
export const envSchema = z.object({
  POSTGRES_HOST: z.string().min(1),
  POSTGRES_PORT: z.coerce.number().int().min(1).max(65535),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),
  POSTGRES_DB: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  // Уровень логов без default: выбор по умолчанию (dev → debug, prod → info)
  // делает конфигурация логирования в группе 7, а не схема.
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).optional(),
});

export type Env = z.infer<typeof envSchema>;
