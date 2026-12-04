# Tasks

Реализация: apply в новой сессии, по пайплайнам ниже — каждый подпункт плана отдельным запуском. Спеки — `specs/backend-foundation/spec.md`, решения — `design.md` (D1–D9). Отступления от плана согласованы в proposal.

## Пайплайны apply (согласованы)

Один change; каждый подпункт плана 2.1–2.9 — отдельный запуск apply со своим ревью и локальным коммитом. Продолжение — в новой сессии: принести имя change `phase2-backend-init` и номер пайплайна. Группа 1 (окружение) выполняется вместе с 2.1.

- **Пайплайн 2.1 — группы 1–2** (скаффолд): `npm run build` зелёный, файлы фазы 1 целы. Коммит.
- **Пайплайн 2.2 — группа 3** (зависимости): `npm ls` без peer-конфликтов, class-validator/class-transformer/swagger-ui-express отсутствуют. Коммит.
- **Пайплайн 2.3 — группа 4** (ConfigModule): старт с валидным env; отсутствие/некорректность переменной прерывает старт до открытия порта. Коммит.
- **Пайплайн 2.4 — группа 5** (TypeORM): подключение к БД, сценарии retry, схема БД не изменилась. Коммит.
- **Пайплайн 2.5 — группа 6** (Swagger): `/api/docs` отдаёт HTML, `/api-json` — валидный OpenAPI. Коммит.
- **Пайплайн 2.6 — группа 7** (логирование): JSON в консоль и файл, уровни dev/prod проверены. Коммит.
- **Пайплайн 2.6b — аддендум A1 (группа 7, задача 7.4)**: pino `redact` секретных заголовков + тест. Отдельный запуск apply (расширение scope по решению пользователя 02.12), коммит. Выполнить ДО фазы 4 — раньше первого токена.
- **Пайплайн 2.7 — группа 8** (ошибки и валидация): единый формат, 400/404/500, тесты зелёные. Коммит.
- **Пайплайн 2.8 — группа 9** (health): `/health` 200 при живой БД, 503 при остановленной. Коммит.
- **Пайплайн 2.9 — группа 10** (финал): полный цикл, README, финальный коммит (10.4); затем архивация по Workflow follow-up.

## 1. Подготовка окружения

- [x] 1.1 Node 26.13.1 (LTS) подключён через nvm-windows — проверка: `node -v` показывает 26.13.1 (CLI v12 требует 22.22.3+ / 24.15+ / 26+)
- [x] 1.2 Обновить глобальный CLI: `npm i -g @nestjs/cli@latest` — проверка: `nest --version` показывает 12.x
- [x] 1.3 Проверить `nest new --help`: точные флаги неинтерактивного выбора ESM и npm — проверка: команда скаффолдинга записана и не требует интерактивного ввода

## 2. Скаффолдинг и очистка (план 2.1, D2)

- [x] 2.1 `nest new` во временную папку (npm, ESM-вариант) — проверка: в шаблоне `package.json` с `"type": "module"`, Vitest, oxlint, tsconfig `nodenext`, `strict: true`
- [x] 2.2 Перенести сгенерированные файлы в `backend/`, сохранив артефакты фазы 1 — проверка: `docker-compose.yml`, `.env`, `.env.example`, `backups/`, README не изменены (`git diff` по ним пуст)
- [x] 2.3 Удалить hello-world (`app.controller.ts`, `app.service.ts`, `app.controller.spec.ts`) и шаблонный README — проверка: в `src/` только `app.module.ts` и `main.ts`
- [x] 2.4 Создать `src/common/`, `src/config/`; зафиксировать Node в `engines`/`.nvmrc` — проверка: `npm install` и `npm run build` в `backend/` проходят
- [x] 2.5 Убедиться, что корневой `.gitignore` покрывает `node_modules/`, `dist/`, `.env`, `logs/` — проверка: `git status` не показывает их как untracked

## 3. Зависимости (план 2.2, D1/D3/D4/D7)

- [x] 3.1 Установить `@nestjs/typeorm@12`, `typeorm@1.1.3`, `pg`, `@nestjs/config@12`, `zod`, `@nestjs/swagger@12`, `pino`, `nestjs-pino`, `pino-http`, `pino-pretty` (dev) — проверка: `npm ls` без peer-конфликтов; `class-validator`, `class-transformer`, `swagger-ui-express` отсутствуют

## 4. Конфигурация (план 2.3, D3/D9)

- [x] 4.1 Zod-схема env в `src/config/` (`POSTGRES_*` обязательные, `PORT` default 3000, `NODE_ENV`, `LOG_LEVEL`); `ConfigModule.forRoot` с `validationSchema`, `isGlobal` — проверка: старт с валидным `.env` успешен
- [x] 4.2 Негативные проверки старта: убрать обязательную переменную / задать `PORT=abc` — проверка: запуск прерывается до открытия порта, сообщение указывает имя переменной (сценарии спеки «Старт с валидной конфигурацией»)
- [x] 4.3 Добавить новые ключи в `backend/.env.example` с комментариями — проверка: набор ключей шаблона совпадает со схемой; `.env` в git не попадает
- [x] 4.4 Unit-тесты Zod-схемы env (валидные/невалидные наборы) — проверка: `npm run test` зелёный

## 5. TypeORM (план 2.4, D4)

- [x] 5.1 `TypeOrmModule.forRootAsync` через `ConfigService` (ключи `POSTGRES_*`, адрес не хардкодить), `synchronize: false`, `autoLoadEntities: true`; цикл повторных попыток подключения при старте — проверка: старт при работающей БД подключается (запись в логе)
- [x] 5.2 Проверить сценарии retry: БД остановлена → попытки → явное падение с понятным сообщением; БД поднимается во время попыток → подключение — проверка: оба сценария воспроизведены вручную (спека «Устойчивое подключение»)
- [x] 5.3 Проверить неизменность схемы: после старта и остановки приложения состав таблиц в БД не изменился — проверка: `\dt` до/after совпадает (тестовые артефакты фазы 1 на месте)
- [x] 5.4 Unit-тест логики retry с моком подключения — проверка: тест покрывает успех с N-й попытки и исчерпание попыток

## 6. Swagger и URL-схема (план 2.5, D5/D6)

- [x] 6.1 `main.ts`: `setGlobalPrefix('api', { exclude: ['health'] })`; `DocumentBuilder` (title PKB API, version, description); `SwaggerModule.setup('api/docs', app, documentFactory, { jsonDocumentUrl: 'api-json' })`, документ — фабрикой — проверка: `GET /api/docs` отдаёт HTML, `GET /api-json` отдаёт валидный OpenAPI JSON (проверено 01.12). Проверка «в спеке есть путь `/health`» перенесена в 9.1: в фазе 2 нет ни одного контроллера, `paths` в документе пуст (решение пользователя от 01.12)
- [x] 6.2 Зафиксировать в README: нативная конвертация Zod → OpenAPI проверится на первом DTO в фазе 3 — проверка: заметка в `backend/README.md` (в фазе 2 бизнес-эндпоинтов со схемами нет)

## 7. Логирование (план 2.6, D7)

- [x] 7.1 Подключить `nestjs-pino`: JSON в консоль + файл (`logs/`), `pino-http` для запросов, `pino-pretty` в dev; уровни dev → debug, prod → info через `LOG_LEVEL`/`NODE_ENV` — проверка: записи в консоли и файле — JSON с временем, уровнем, сообщением (проверено 01.12: файл — всегда JSON; консоль — JSON в prod, pino-pretty в dev по требованию самой задачи; запрос-лог `request completed` виден на `/api/*`, swagger-роуты обходят middleware как зарегистрированные на адаптере раньше)
- [x] 7.2 Проверить уровни: `NODE_ENV=production` → debug-события не попадают в лог — проверка: сценарий спеки «Уровень для продакшена» воспроизведён (01.12: временный debug в сборке — отсутствует в консоли и файле при NODE_ENV=production; в dev — level=20 присутствует)
- [x] 7.3 Unit-тест выбора уровня логирования по окружению — проверка: `npm run test` зелёный (28/28; в т.ч. регрессия на найденную ловушку: у каждой transport-цели level должен быть явен, иначе multistream pino молча режет debug)
- [x] 7.4 Аддендум A1 (explore 02.12): pino `redact` в `logger.config.ts` — пути `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, censor `[Redacted]`; конвенция «прикладные логи не пишут секреты явно» — проверка: unit-тест подтверждает, что секретные заголовки отредактированы, а несекретные (`User-Agent`/`Content-Type`) сохранены (сценарии спеки «Редактирование чувствительных данных в логах»). Сверить точные пути redact под сериализованную структуру pino-http при apply (03.12: пути сверены по исходникам — pino-std-serializers@7.1.0 req.js:88/res.js:38, pino-http logger.js:227 (`pino(opts)` — redact проходит), pino lib/tools.js (redact после сериализаторов, в основном потоке), @pinojs/redact поддержан скобочная запись с дефисом; unit 33/33, в т.ч. 5 новых: конфиг + цензурa authorization/cookie/set-cookie + сохранение несекретных + отсутствие секрета в сырой строке)

## 8. Ошибки и валидация (план 2.7, D3/D9)

- [x] 8.1 Глобальный фильтр ошибок в `src/common/`: формат `{statusCode, message, timestamp, path}`; неизвестные ошибки → 500 без внутренних подробностей; регистрация в `main.ts` — проверка: запрос несуществующего маршрута возвращает 404 в едином формате (03.12: `AllExceptionsFilter` в `src/common/all-exceptions.filter.ts`, регистрация в `main.ts` после `useLogger`; живьём: `GET /api/` → `{"statusCode":404,"message":"Cannot GET /api/","timestamp":"…","path":"/api/"}`; найденная живой проверкой ловушка — `req.path` под глобальным префиксом обрезан до точки монтирования, фильтр берёт `originalUrl` без query)
- [x] 8.2 Глобальный `StandardSchemaValidationPipe`; строгие Zod-схемы (неизвестные поля отклоняются); ответы валидации приводятся к единому формату — проверка: unit-тесты фильтра и пайпа зелёные (03.12: пайп из `@nestjs/common` (существует в 12 — проверено в pipes/standard-schema-validation.pipe.js; схема через `@Body({schema})` → `metadata.schema`), регистрация в `main.ts`; строгость — `z.strictObject`; массив issues из пайпа фильтр склеивает в строку; API сверен по .d.ts установленных пакетов)
- [x] 8.3 Тесты на тестовом модуле (вне `src/`): невалидное тело → 400 в едином формате, неизвестное поле → 400, необработанное исключение → 500 без стек-трейса — проверка: `npm run test` покрывает сценарии спеки «Единый формат ошибок» и «Валидация входных данных» (03.12: `test/errors-and-validation.spec.ts` — модуль с префиксом `/api` как в проде; 6 тестов: happy-path, 400+поле, 400 unknown field, 500 без стек/подробностей, 404 в едином формате, path с префиксом без query; unit 39/39, build/lint зелёные; живой прогон подтвердил и redact A1 в реальном `app.log`)
- [x] 8.4 (расширение по ревью 2.7, решение пользователя 03.12): корневой catch-all вне глобального префикса — 404 в едином формате + warn в лог (путь вне `/api` отвечал HTML-страницей finalhandler Express и был невидим в request-логах); регистрация после `app.init()` в `main.ts` — проверка: unit подтверждает JSON-паспорт на путь вне `/api`; живой прогон — смонтированные раньше маршруты (`/api/*`, swagger) не затронуты (03.12: `registerRootNotFound` в `src/common/root-not-found.ts`, init→use→listen в `main.ts` (listen не переинициализирует — nest-application.js:307-309); unit 40/40; живьём: `GET /nope` → паспорт JSON + warn level=40 context=root-not-found в `app.log`, `/api/docs` 200 HTML, `/api-json` 200, `/api/live` без изменений; не тронуто: `X-Powered-By` (зона A4-helmet), невидимость битого-JSON в request-логе (парсер раньше pino-http — отдельный вопрос))

## 9. Health check (план 2.8, D8)

- [x] 9.1 `HealthController` `GET /health` (вне префикса): `SELECT 1` через DataSource; 200 `{status: "ok", timestamp}`; при ошибке БД — 503, статус отличен от ok — проверка: curl при работающей БД отдаёт 200 ok; **дополнительно (перенесено из 6.1): `/health` появляется в специ `/api-json` вне префикса `/api`** (04.12: `src/health/` — фичи-папка по D9, TypeOrmModule в HealthModule не нужен: токен DataSource = класс (getDataSourceToken), TypeOrmCoreModule глобальный; 503 ставится `res.status()` (passthrough), тело — контракт пробника `{status:"unavailable", timestamp}`, а не паспорт: сценарий спеки требует поле status ≠ ok, через ServiceUnavailableException фильтр заменил бы тело паспортом без status; API `query`/`isInitialized` сверены по .d.ts typeorm 1.1.3. Живьём: `/health` 200 ok; `/api-json` paths содержит только `/health` (без `/api` — exclude учтён сканером); `/api/health` 404 паспортом; оговорка 2.6 подтверждена: `/health` даёт request-лог в `app.log`. Косметика Nest: заголовок RoutesResolver печатает `{/api/health}` без учёта exclude (routes-resolver.js:49-53 не передаёт excluded), истинный маршрут — строка `Mapped {/health, GET}`)
- [x] 9.2 Остановить БД и запросить `/health` — проверка: 503, статус не ok (сценарий спеки «База недоступна»); вернуть БД (04.12: `docker stop pkb-db-1` → `/health` 503 `{"status":"unavailable",...}` + WARN `context=HealthController «База недоступна: connect ECONNREFUSED 127.0.0.1:5432»` в app.log (причина — только в лог); pino-http сам записал 5xx как `request errored` (logger.js:115); `docker start pkb-db-1` → 200 ок, контейнер healthy)
- [x] 9.3 E2E-тест `/health` (Vitest + supertest, каркас `test/` шаблона) — проверка: `npm run test:e2e` зелёный (04.12: `test/health.e2e-spec.ts`, 4/4: реальный AppModule — 200 ok, `/api/health` 404 паспортом, `/api-json` содержит `/health` не под `/api`; мок-ветка — 503 через `@Global()` тест-модуль с reject-ующим `query()` DataSource (провайдер корневой модули не виден контроллеру из импортированного модуля — DI скоупится объявителем; первая попытка дала «can't resolve dependencies of HealthController»); ловушка: `test/` не попадает в `nest build`, а vitest не проверяет типы — ошибку типа (`TestingModule` vs `TestingModuleBuilder`) поймал только `npx tsc --noEmit -p tsconfig.json`, добавить в финальные проверки))

## 10. Интеграционная проверка и коммит (план 2.9)

- [x] 10.1 Полный цикл: `docker compose up -d` → `npm run start:dev` → `/health`, `/api/docs`, `/api-json` отвечают, в логах нет ошибок — проверка: все адреса проверены вручную (04.12: `up -d` после ручных stop/start в 9.2 дал **Recreate** контейнера — проверено, что данные целы: том отдельный, `phase1_probe=1`, `vector 0.8.7`; healthy за 2 с. `start:dev`: `/health` 200 `{"status":"ok",...}`, `/api/docs` 200 HTML (маркер swagger-ui), `/api-json` 200 openapi 3.0.0 title «PKB API», paths — `/health`. Лог: отсечка по строкам до старта — 14 новых записей прогона, level ≥40 нет. Сессия погашена, порт свободен)
- [x] 10.2 `npm run build`, `npm run test`, `npm run test:e2e`, линт — проверка: всё зелёное (04.12: build 0 · unit 40/40 · e2e 4/4 · lint 0 · плюс **`npx tsc --noEmit -p tsconfig.json`** = 0 — уроки 2.8: `test/` не покрыт ни build, ни vitest)
- [x] 10.3 Дополнить `backend/README.md`: запуск (compose + start:dev), адреса docs/health, заметка про Zod → OpenAPI; раздел дамп/восстановление из фазы 1 сохранён — проверка: документированные команды выполняются как написаны (04.12: новый раздел «Приложение» (первый запуск, start:dev/start:prod, таблица адресов с /health, ключи env и валидация, логи, проверки/тесты), в секции Swagger снята устаревшая строка «paths пуст» (с 2.8 там `/health`), заметка Zod → OpenAPI про первый DTO фазы 3 осталась; фазовые разделы не тронуты. Все задокументированные команды прогнаны в этой сессии как написаны, включая `npm install` (exit 0; warn allowScripts — известная заблокированная телеметрия @scarf из 2.2) и `npm run start:prod` (отдельный smoke: `node dist/main` → `/health` 200, сессия погашена); `cp .env.example .env` на живом `.env` не выполнялся — задокументирован как шаг первого запуска)
- [x] 10.4 Коммит: `git status` — `.env`, `backups/`, личные файлы не в индексе; сообщение коммита с номером фазы и именем change — проверка: коммит создан, сводка изменений показана пользователю (04.12: сводка и диффы показаны на ревью, разрешение получено; коммит — этот; subject начинается со строчного — урок 2.8 про commitlint)

## Workflow follow-up

- Ревью кода пользователем; push — только по явной команде, с пре-пуш проверками из HANDOFF (репозиторий публичный).
- После ревью: `openspec archive phase2-backend-init`, проверить главную спеку `backend-foundation` (`openspec validate --specs --strict`).