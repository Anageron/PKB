# Proposal

## Why

Фаза 4 плана — модуль аутентификации: без него нельзя открыть CRUD заметок, тегов и связей
(фазы 5–7), потому что каждый доменный запрос должен быть привязан к владельцу (решение B2,
scoped-ownership). Схема БД и сущности фазы 3 уже готовы (таблица `users` с refresh-колонками
варианта A), но в приложении нет ни регистрации/входа, ни токенов, ни guard'а.

Одновременно обзоры перед фазой 4 (OWASP, code-review, архитектура, verify, разведка
зависимостей — 30.12.2026) нашли пробелы фундамента, которые нельзя оставлять при появлении
живых токенов и публичного API: Swagger открыт в любом окружении, нет защитных заголовков и
CORS-политики, query-строка утекает в 404-message и request-логи, bootstrap-обвязка
продублирована в тестах, сервисная Zod-схема `createUserSchema` провоцирует приём хэша
пароля из HTTP. Все находки сведены в реестр `design.md`; в этот change входит необходимое
для безопасной auth части, остальное выносится отдельным change.

## What Changes

- **Модуль аутентификации (`backend/src/auth/`):**
  - регистрация открытая (`AUTH_REGISTRATION_ENABLED` — аварийный kill switch), пароль
    хэшируется Argon2id (`@node-rs/argon2`, m=19456, t=2, p=1; `PasswordHasher` — шов),
    политика пароля 12–128 без composition-правил; соль/хэш только в БД;
  - логин: единый 401 «Неверный email или пароль» + dummy-хэш для несуществующего email;
    дубль email при регистрации → 409 по `23505` конкретного UNIQUE-констрейнта;
  - access JWT: HS256, TTL 15 мин, `JWT_ACCESS_SECRET` (≥32, обязателен), claims
    `sub`/`typ`/`iss`/`aud`, pinned `algorithms`; Passport (`@nestjs/passport` +
    `passport-jwt`), глобальный `APP_GUARD` + `@Public()`, `@CurrentUser()`;
    пользователь поднимается из БД на каждом запросе + проверка активной сессии (срок
    refresh-сессии не истёк, `iat >= floor(старт сессии)`, равенство допустимо; мгновенный
    отзыв access при logout/новом логине/истечении); `typ='access'`, `iss='pkb'`,
    `aud='pkb-api'` проверяются;
  - refresh-сессия (вариант A, колонки `users`): непрозрачный токен 32 байта, в БД SHA-256;
    `RefreshSessionsService` (шов D12) с атомарной ротацией, sliding 7д / absolute 30д,
    grace 30с (повторная ротация), reuse-отзыв, незнакомый хэш → 401 без отзыва;
  - эндпоинты `POST /api/auth/register|login|refresh|logout`, `GET /api/auth/me`;
    refresh — в httpOnly cookie `pkb_refresh` (SameSite=Lax, Secure=prod, Path=/api/auth,
    `Max-Age = min(sliding, остаток absolute)`), CSRF = SameSite + проверка
    `Origin`/`Referer` по `CORS_ORIGINS` на всех изменяющих состояние auth-запросах
    (`register`/`login`/`refresh`/`logout`; отсутствие/`null`/чужой → 403; доп. слой
    `Sec-Fetch-Site: cross-site` → 403) + `application/json`-only на login/register
    (иначе 415); ошибки refresh-токена/сессии → единый 401 «Неверный email или пароль»;
    `Cache-Control: no-store` на всех ответах `/api/auth/*` включая ошибки;
  - rate limiting на auth (`@nestjs/throttler`, in-memory): login 10/5 мин, register
    5/10 мин, refresh 60/5 мин, logout 60/5 мин per-IP (считаются все запросы);
    429 в едином формате ошибок; `/health`, `/me`, Swagger не лимитируются;
  - шов CAPTCHA для будущей фазы 10: `RegistrationBotCheck` +
    `NoopRegistrationBotCheck`, `captchaToken` (1–4096) в схеме регистрации, env
    `AUTH_CAPTCHA_ENABLED`/`AUTH_CAPTCHA_SECRET` (включение без адаптера — ошибка старта);
    email-верификация и статический block-list частых паролей — post-MVP backlog.
- **Фундамент (`backend/src/`, `backend/src/config/`):**
  - env-контракт фазы 4: `JWT_ACCESS_SECRET` (≥32, обязателен, placeholder/слабое
    отклоняется), `JWT_ACCESS_TTL`, `REFRESH_SLIDING_TTL`, `REFRESH_ABSOLUTE_TTL`,
    `REFRESH_GRACE_WINDOW`, `AUTH_REGISTRATION_ENABLED`, `SWAGGER_ENABLED`, `COOKIE_SECURE`,
    `CORS_ORIGINS`, `TRUST_PROXY`, `AUTH_CAPTCHA_ENABLED`, `AUTH_CAPTCHA_SECRET` (≥32 при
    включённой капче); Zod-валидация, fail-fast с именем ключа; prod-правила:
    `COOKIE_SECURE=false` и `TRUST_PROXY=true` запрещены;
  - `configureApp(app)` — единая обвязка для `main.ts` и e2e: префикс, фильтр, пайп,
    cookie-parser, helmet, CORS, trust proxy, Swagger, проверки Origin/JSON-only для auth;
    убрать дублирование в тестах;
  - `SWAGGER_ENABLED` (dev/test true, prod false): в prod маршруты `/api/docs` и
    `/api-json` не регистрируются; в спеке — Bearer-схема и auth-DTO;
  - `helmet` (базовые заголовки, `X-Frame-Options: deny`, `Referrer-Policy: no-referrer`,
    HSTS только в prod, CSP отсутствует у JSON-API; прод-включение Swagger — предупреждение
    в README);
  - CORS по точному allowlist `CORS_ORIGINS` (`credentials: true` mandatory, `Vary: Origin`,
    allowlist методов/заголовков без `*`, прод — только https, список обязателен,
    dev/test default `http://localhost:5173`; fail-fast);
  - query-redaction: 404-message без query, request-логи pino без query и query из
    `Referer`;
  - отдельные `registerSchema`/`loginSchema` (сырой пароль) для HTTP; `createUserSchema`
    остаётся сервисной (внутренней) схемой;
  - хелпер маппинга ошибок БД `23505` по имени констрейнта; `select: false` на
    `passwordHash` + refresh-колонках `User` (без изменения DDL; `migration:check` — ноль).
- **Вне scope (отдельный change по реестру design.md):** интеграционные тесты схемы + CI
  `revert → run` (M1), таймаут `/health` (m2), `enableShutdownHooks` (m3), дедупликация
  env `data-source.ts` (m5), `uuidExtension`-комментарий (n1), README-ниты (n2),
  `allowScripts`-страж/pino-pretty (n3), уточнение формулировок спеки D4/D13, нейтрализация
  посторонних отсылок в git-файлах, форматирование миграций; полный перечень — реестр в
  `design.md`. Отложено post-MVP: block-list частых паролей и email-верификация.

## Capabilities

### New Capabilities

- `auth`: регистрация и вход, access/refresh-токены, жизненный цикл refresh-сессии
  (ротация/grace/reuse/отзыв), guard и `/auth/me`, logout, rate limiting, cookie/CSRF,
  CAPTCHA-шов; поведение аутентификации PKB как контракт.

### Modified Capabilities

- `backend-foundation`: OpenAPI-документация (env-gating `SWAGGER_ENABLED`, Bearer-схема и
  схемы auth-DTO), редактирование чувствительных данных в логах (query/URL), единый формат
  ошибок (404-message без query), заголовки безопасности HTTP (`helmet`), CORS по
  allowlist.

## Impact

- **Код:** новый `backend/src/auth/*`; правки `backend/src/main.ts`, `app.module.ts`,
  `common/*` (фильтр, root-not-found, error-mapper), `config/*` (env, logger, auth-конфиг),
  `users/user.entity.ts` (`select: false`), тесты unit/e2e; `configureApp`;
  `.github/workflows/ci.yml` (env e2e-job: фиктивный не-placeholder `JWT_ACCESS_SECRET`).
- **API:** новые `/api/auth/register|login|refresh|logout|me`; `/api/docs` и `/api-json`
  условно доступны (по `SWAGGER_ENABLED`); новые заголовки ответов и CORS-поведение.
  **BREAKING (deployment config):** появляются обязательные env-ключи
  (`JWT_ACCESS_SECRET`, в production — `CORS_ORIGINS`), а Swagger в production по
  умолчанию выключен.
- **Зависимости:** `@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt`,
  `@types/passport`, `@types/passport-jwt`, `@node-rs/argon2`, `@nestjs/throttler`,
  `cookie-parser`, `@types/cookie-parser`, `helmet` (версии — разведка 30.12.2026 и
  lockfile при apply; install-скрипты не одобряем — `allowScripts` не меняется).
- **БД:** миграций нет — refresh-колонки и `users` уже в схеме фазы 3;
  `migration:check` должен остаться нулевым.
- **Документация:** `backend/README.md` (env-контракт, auth, Swagger/CORS/helmet),
  README корня при необходимости; `backend/.env.example` — новые ключи.
- **Вне scope:** см. раздел What Changes и реестр находок в `design.md`.
