# Backend

## База данных (Фаза 1)

PostgreSQL 17 с расширением pgvector поднимается этим каталогом через `docker-compose.yml`.
Нужен запущенный Docker Desktop: команды падают с ошибкой соединения, если демон не поднят.

Настройка в один раз:

```bash
cd backend
cp .env.example .env      # заполнить POSTGRES_USER, POSTGRES_DB, POSTGRES_PASSWORD
```

Запуск и проверка:

```bash
docker compose config                 # разобрать файл без запуска; видно итоговые имена и порты
docker compose up -d                  # поднять базу
docker compose ps                     # дождаться STATUS: healthy (не просто Up)
docker compose exec db psql -U pkb -d pkb -c "SELECT version();"
docker compose exec db psql -U pkb -d pkb -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

Остановка:

```bash
docker compose stop                   # остановить, контейнер и том остаются
docker compose down                   # удалить контейнер и сеть; ДАННЫЕ остаются в томе pkb_pgdata
docker compose down -v                # УДАЛЯЕТ ТОМ ВМЕСТЕ С ДАННЫМИ. Сначала резервная копия.
```

`-v` отличается от обычной `down` ровно одной удалённой сущностью — томом. В выводе это видно
по строке `Volume pkb_pgdata Removed`. Проверить том:

```bash
docker volume inspect pkb_pgdata
```

Физически данные лежат внутри виртуальной машины Docker (WSL2), а не папкой на `C:`; в проводнике
их не открыть, поэтому копия делается через `pg_dump` (ниже).

`up -d` возвращает управление ДО того, как база готова принимать подключения: при первичной
инициализации тома на это нужны единицы-десятки секунд (на этой машине наблюдения: ~6 с и ~23 с
при двух чистых стартах), и команды `psql` в этом окне возвращают `No such file or directory`
на сокет. Поэтому между `up -d` и любой работой с базой смотрят `docker compose ps`
(статус `healthy`).

## Резервная копия

Дамп обязателен перед любой операцией с `-v` и перед миграциями. Каталог `backups/`
игнорируется git (правило в `backups/.gitignore`), чтобы копии не попадали в историю.

Выгрузить работающую базу:

```bash
docker compose exec db pg_dump -U pkb -d pkb -Fc --no-owner -f /tmp/pkb-latest.dump
docker compose cp db:/tmp/pkb-latest.dump ./backups/pkb-latest.dump
docker compose exec db rm /tmp/pkb-latest.dump
```

Проверить копию, не подключаясь к серверу (версия сервера и список объектов):

```bash
docker compose cp ./backups/pkb-latest.dump db:/tmp/check.dump
docker compose exec db pg_restore -l /tmp/check.dump
docker compose exec db rm /tmp/check.dump
```

Восстановить на чистую базу (порядок команд предполагает пустой том после `down -v`):

```bash
docker compose down -v
docker compose up -d
docker compose ps                                  # ждать healthy
docker compose cp ./backups/pkb-latest.dump db:/tmp/restore.dump
docker compose exec db pg_restore -U pkb -d pkb --no-owner /tmp/restore.dump
docker compose exec db rm /tmp/restore.dump
```

Формат `-Fc` (custom) выбран потому, что он читается `pg_restore` без подключения к серверу и
переносится на более новую масть PostgreSQL — то же самое годится и для будущей смены версии сервера.
Плоский SQL-дамп нужен, если файл предстоит читать глазами: тот же `pg_dump` без `-Fc`.

## Миграции (Фаза 3)

Схема базы меняется только управляемыми миграциями: каждая обратима (up/down),
применение и откат — через TypeORM CLI. Приложение живёт с `synchronize: false`
и схему не трогает. **Перед миграциями обязателен дамп** (секция «Резервная копия»).

Исполнение — compile-to-JS: скрипты сначала собирают `dist/`, затем CLI грузит
`dist/data-source.js` (standalone-файл вне Nest, экспорт одного `DataSource`).
Нативный `import()` для `.js` в ESM-пакете не требует ts-загрузчиков — на Node 26
это единственный нехрупкий путь (ts-node/esm устарел, esbuild не пишет decorator
metadata). Команды запускаются из `backend/`.

| Команда | Что делает |
|---|---|
| `npm run migration:create -- src/migrations/AddUsers` | пустой шаблон `src/migrations/<timestamp>-AddUsers.ts` (класс `AddUsers<timestamp>`); SQL пишется руками |
| `npm run migration:generate -- src/migrations/AutoName` | миграция из diff entity↔БД (чёрный ящик — не источник миграций, см. ниже) |
| `npm run migration:show` | список: `[X]` применённые, `[ ]` ожидающие |
| `npm run migration:run` | применить все ожидающие (в транзакции) |
| `npm run migration:revert` | откатить последнюю (down) |
| `npm run migration:check` | страж дрейфа: diff entity↔БД должен быть пуст, иначе exit 1 |

Конвенция файлов: `src/migrations/<timestamp>-<Name>.ts`, timestamp — epoch-ms,
`migration:create` подставляет его сам. Схема фазы 3 создана пятью ручными
миграциями (`users`, `notes`, `tags`, `note_tags`, `note_links`); новые
таблицы добавляются тем же способом.

Содержимое миграций пишется **вручную**, а не берётся из `generate`: дифф-генератор
может не воспроизвести составной PK, CHECK и обратные индексы join-таблиц
(решение D10 change `phase3-migrations-entities`). `migration:check` при этом
работает как CI-страж: ручная миграция и entity-метаданные обязаны совпадать.

CI (job `e2e`) применяет `migration:run` к чистой базе `pgvector/pgvector:pg17`
и проверяет `migration:check` — схема собирается с нуля на каждом прогоне.

## Приложение

Требуется запущенная база (команды выше) и Node 26.13.1 — версия зафиксирована
в `.nvmrc` и `package.json` (`engines`).

Первый запуск:

```bash
cd backend
npm install                 # зависимости (после смены package.json — повторить)
cp .env.example .env        # если ещё не сделано при настройке базы
```

Режим разработки (компиляция с наблюдением за файлами):

```bash
npm run start:dev           # порт из PORT в .env (по умолчанию 3000)
```

Продакшен-запуск — из собранного `dist/`:

```bash
npm run build
npm run start:prod
```

Адреса приложения:

| Адрес | Что возвращает |
|---|---|
| `GET http://localhost:3000/health` | Пробник готовности: 200 `{"status":"ok","timestamp":"…"}`, если база отвечает; 503 `{"status":"unavailable",...}`, если недоступна |
| `http://localhost:3000/api/docs` | Swagger UI — интерактивная документация |
| `http://localhost:3000/api-json` | OpenAPI-спека в JSON (машиночитаемая) |

Бизнес-маршруты лежат под префиксом `/api`; `/health` — исключение: пробник держат вне
API-пространства, чтобы мониторингу не нужно было знать версию и префикс.

### Конфигурация (env)

Конфигурация читается из `.env` и валидируется Zod-схемой при старте: отсутствие или
некорректность обязательной переменной прерывает запуск до открытия порта (в сообщении —
имя переменной). Полный список ключей совпадает с `src/config/env.schema.ts`, шаблон —
`.env.example`.

База данных и приложение:

| Ключ | Что задаёт | По умолчанию |
|---|---|---|
| `POSTGRES_HOST` | хост PostgreSQL | обязателен |
| `POSTGRES_PORT` | порт PostgreSQL (1–65535) | обязателен |
| `POSTGRES_USER` | пользователь PostgreSQL | обязателен |
| `POSTGRES_PASSWORD` | пароль PostgreSQL | обязателен |
| `POSTGRES_DB` | имя базы | обязателен |
| `PORT` | порт HTTP-сервера (1–65535) | `3000` |
| `NODE_ENV` | `development` / `production` / `test` | `development` |
| `LOG_LEVEL` | уровень pino (`fatal`…`trace`) | по окружению: dev/test `debug`, prod `info` |

Аутентификация и безопасность (Фаза 4):

| Ключ | Что задаёт | По умолчанию |
|---|---|---|
| `JWT_ACCESS_SECRET` | секрет подписи access-JWT (HS256): обязателен, ≥32 символов и ≥8 различных; заглушка из `.env.example`, `changeme`/`secret` отклоняются | — (обязателен) |
| `JWT_ACCESS_TTL` | срок access-токена, `<целое><s\|m\|h\|d>` | `15m` |
| `REFRESH_SLIDING_TTL` | скользящий срок refresh-сессии | `7d` |
| `REFRESH_ABSOLUTE_TTL` | абсолютный потолок сессии от входа | `30d` |
| `REFRESH_GRACE_WINDOW` | grace-окно для предыдущего refresh-токена | `30s` |
| `AUTH_REGISTRATION_ENABLED` | kill switch регистрации (`true`/`false`) | `true` |
| `AUTH_CAPTCHA_ENABLED` | включение проверки регистрации от ботов | `false` |
| `AUTH_CAPTCHA_SECRET` | секрет провайдера CAPTCHA, ≥32 символов; обязателен при включённой проверке | — |
| `SWAGGER_ENABLED` | доступность `/api/docs` и `/api-json` (`true`/`false`) | dev/test `true`, prod `false` |
| `COOKIE_SECURE` | флаг `Secure` у refresh-cookie (`true`/`false`) | prod `true`, иначе `false` |
| `CORS_ORIGINS` | точные origin-ы через запятую (без путей, `*`, `null`) | dev/test `http://localhost:5173`; prod обязателен |
| `TRUST_PROXY` | Express `trust proxy`: `false` / `true` / целое число хопов ≥0 | `false` |

Секрет для локального запуска сгенерируй командой и впиши в `backend/.env`:

```bash
openssl rand -base64 48
```

Production-правила (fail-fast при старте с именем ключа в сообщении): `JWT_ACCESS_SECRET`
обязателен и не может быть заглушкой/слабым значением; `CORS_ORIGINS` обязателен и
содержит только `https://` origin-ы; `COOKIE_SECURE=false` запрещён; `TRUST_PROXY=true`
запрещён (допустимы `false` или число хопов; за Caddy укажи `1`); `AUTH_CAPTCHA_SECRET`
обязателен и ≥32 символов при `AUTH_CAPTCHA_ENABLED=true`. Некорректный или нулевой формат
любого TTL-ключа прерывает запуск.

Логи: консоль и файл `logs/app.log` (JSON всегда). Консоль в разработке читаемая
(pino-pretty), в остальных окружениях — тоже JSON. Уровень по умолчанию: dev/test —
`debug`, production — `info`; `LOG_LEVEL` перекрывает. Значения заголовков
`Authorization`/`Cookie`/`Set-Cookie` в логах редактируются (`[Redacted]`); query-строка
URL, поля `query`/`params` и query в `Referer` в request-логи не пишутся.

Проверки и тесты:

```bash
npm run build              # компиляция src/ → dist/
npm run lint               # oxlint (src/ и test/)
npm run test               # unit-тесты (Vitest)
npm run test:e2e           # HTTP-тесты поверх реального приложения: нужна запущенная база
npx tsc --noEmit -p tsconfig.json   # типы во всём проекте, включая test/
```

HTTP-обвязка приложения вынесена в `src/configure-app.ts` (`configureApp`): глобальный
префикс `/api` (health — вне префикса), фильтр ошибок, валидация входных данных,
`cookie-parser`, `trust proxy` из `TRUST_PROXY`, `Cache-Control: no-store` для всех
ответов `/api/auth/*` и Swagger. Её используют и `main.ts`, и HTTP-тесты, чтобы
проверять тот же конвейер middleware, что в приложении.

## Документация API (Swagger)

Приложение отдаёт интерактивную документацию на `http://localhost:3000/api/docs` (Swagger UI)
и машиночитаемую OpenAPI-спеку на `http://localhost:3000/api-json` (адрес рассчитан на генерацию
API-клиента фронтендом в фазе 11).

Документ строится сканированием контроллеров: после фазы 3 раздел `paths` содержит
только `/health` (вне префикса `/api`). Нативная конвертация Zod-схем в OpenAPI (без
class-validator и swagger-ui-express) проверится на первом же DTO бизнес-эндпоинтов
(фазы 4–5).

