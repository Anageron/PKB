# Proposal

Фаза 2, пункты 2.1–2.9 плана `.docs/dev-plan-phases.md`.

## Why

Фаза 1 закрыта: PostgreSQL 17 + pgvector поднят в Docker, контракт переменных `POSTGRES_*` зафиксирован спекой `database-infrastructure`. Бэкенда как приложения ещё нет. Все последующие фазы (3–9: сущности, аутентификация, заметки, поиск, ИИ) зависят от готового каркаса: конфигурации, подключения к БД, логов, обработки ошибок и OpenAPI-документации. Каркас нужно создать сейчас, до написания первой сущности.

## What Changes

- Создание проекта NestJS 12 (ESM, TypeScript 6, Vitest, oxlint) в `backend/`: скаффолд `nest new` во временную папку и перенос с сохранением артефактов фазы 1 (`docker-compose.yml`, `.env`, `.env.example`, `backups/`, README с процедурой восстановления). Удаление шаблонных hello-world примеров.
- Зависимости — актуальные мажоры (проверены по npm-реестру 28.11.2026): `@nestjs/typeorm` 12 + `typeorm` 1.1.3 + `pg`; `@nestjs/config` 12; `zod` 4.6; `@nestjs/swagger` 12; `pino` + `nestjs-pino` (+ `pino-http`, `pino-pretty` для dev). `class-validator`, `class-transformer`, `swagger-ui-express` НЕ устанавливаются.
- ConfigModule: чтение `backend/.env`, валидация переменных окружения при старте через Zod (Standard Schema). Ключи `POSTGRES_*` без изменений (контракт спеки фазы 1); новые ключи (`PORT`, `NODE_ENV`, уровень логов) — только аддитивно.
- TypeORM: подключение через `ConfigService`, `synchronize: false`, повторные попытки подключения на стороне приложения (решение D4 фазы 1: healthcheck Compose бэкенду на хосте не помогает).
- Swagger: UI на `/api/docs`, OpenAPI JSON на `/api-json` (опция `jsonDocumentUrl`). Генерация спеки из Zod-схем нативная (Zod ≥ 4.2 реализует Standard JSON Schema).
- Логирование: pino через `nestjs-pino`, структурированный JSON, консоль + файл, разные уровни для dev/prod.
- Редактирование секретов в логах (аддендум A1, explore 02.12): pino `redact` для `Authorization`/`Cookie`/`Set-Cookie`; прикладные логи не пишут пароли/токены явно. Расширение scope согласовано с пользователем; реализовать до фазы 4 (раньше первого токена). Требование спеки «Редактирование чувствительных данных в логах», задача 7.4 / пайплайн 2.6b.
- Глобальная обработка ошибок: единый формат ответа `{statusCode, message, timestamp, path}`; известные ошибки (BadRequest, Unauthorized, NotFound) и неизвестные (500).
- Health check: `GET /health` → `{status: "ok", timestamp}` + реальная проверка подключения к БД (`SELECT 1`).
- URL-схема: глобальный префикс `/api` с исключением для `health`; порт 3000 через переменную `PORT`.
- Отступления от плана, согласованные в explore: валидация DTO через Zod + `StandardSchemaValidationPipe` вместо class-validator (влияет на фазы 3–9); Vitest вместо Jest; ESM-конвенции (расширения `.js` в относительных импортах, `import.meta.dirname`; CLI миграций фазы 3 — через `tsx`).

## Capabilities

### New Capabilities

- `backend-foundation`: поведение каркаса бэкенд-приложения — старт с валидной конфигурацией, подключение к БД с повторными попытками, структурированное логирование, единый формат ошибок, health check и OpenAPI-документация по согласованным адресам.

### Modified Capabilities

Нет. Требования `database-infrastructure` не меняются: приложение лишь начинает читать уже зафиксированный контракт `POSTGRES_*` (требование «Единый источник конфигурации подключения» выполняется без правки спеки).

## Impact

- Код: `backend/` — новый проект (`src/`, `test/`, `package.json`, tsconfig'и, `nest-cli.json`, конфиги линтера и тестов). Файлы фазы 1 сохраняются без изменений.
- Спеки: новая capability `backend-foundation`; `database-infrastructure` не затрагивается.
- Окружение: Node 26.13.1 (LTS) через nvm-windows — CLI v12 поддерживает 22.22.3+ / 24.15+ / 26+; переключение выполнено 28.11.2026. Глобальный `@nestjs/cli` обновляется до 12.
- Личные файлы плана: `.docs/dev-plan-phases.md` (пп. 2.2, 2.3, пометки про Zod DTO и Vitest), `.docs/dev-plan-abstract.md` (таблица стека), `SCRATCHPAD.md` (журнал решений) — правятся под принятые решения, в git не попадают.
- Будущие фазы: 3–9 пишут DTO на Zod-схемах и тесты на Vitest; фаза 3 использует `tsx` для CLI миграций; фаза 11 генерирует API-клиент из `/api-json`.