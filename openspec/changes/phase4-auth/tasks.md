# Tasks

## 1. Пайплайн 1 — зависимости, env-контракт, auth-конфиг (план 4.1, Q18)

- [x] 1.1 Установить зависимости фазы 4 без изменения `allowScripts`:
  `@nestjs/jwt`, `@nestjs/passport`, `passport`, `passport-jwt`, `@types/passport`,
  `@types/passport-jwt`, `@node-rs/argon2`, `@nestjs/throttler`, `cookie-parser`,
  `@types/cookie-parser`, `helmet`; проверить, что install-скриптов нет и lockfile чистый.
  Проверка: `npm ls` без peer-конфликтов, `allowScripts` в `package.json` не менялся,
  smoke-скрипт на Node 26 импортирует пакеты (argon2 hash/verify, passport-jwt, cookie-parser,
  helmet, throttler).
- [x] 1.2 Расширить `backend/src/config/env.schema.ts` ключами D6 (`JWT_ACCESS_SECRET`,
  `JWT_ACCESS_TTL`, `REFRESH_SLIDING_TTL`, `REFRESH_ABSOLUTE_TTL`, `REFRESH_GRACE_WINDOW`,
  `AUTH_REGISTRATION_ENABLED`, `AUTH_CAPTCHA_ENABLED`, `AUTH_CAPTCHA_SECRET`,
  `SWAGGER_ENABLED`, `COOKIE_SECURE`, `CORS_ORIGINS`, `TRUST_PROXY`) с Zod-валидацией:
  TTL — `^\d+[smhd]$` и >0; `JWT_ACCESS_SECRET` ≥32, отклоняются placeholder из
  `.env.example`, `changeme`/`secret`, строки с <8 различными символами;
  `AUTH_CAPTCHA_SECRET` ≥32 при включённой капче; `CORS_ORIGINS` — dev/test default
  `http://localhost:5173`, prod обязателен и только https, без путей/`*`/`null`; в
  production `COOKIE_SECURE=false` и `TRUST_PROXY=true` запрещены; `TRUST_PROXY` — `false`/
  `true`/целое ≥0 (вне production `true` допустим). Проверка: unit-тесты покрывают дефолты,
  валидные/невалидные значения, слабый секрет и fail-fast prod-правила с именем ключа.
- [x] 1.3 Добавить `auth.config.ts` (парсер длительностей `s/m/h/d` → секунды, резолв
  дефолтов по `NODE_ENV`, `CORS_ORIGINS` → `Set`, `issuer='pkb'`/`audience='pkb-api'`,
  разбор `TRUST_PROXY`, признак «CAPTCHA включена без адаптера»). Проверка: unit-тесты
  парсера и резолва (dev/prod, границы, невалидный формат, `TRUST_PROXY=1/false`).
- [x] 1.4 Обновить `backend/.env.example` (новые ключи с комментариями и
  плейсхолдером-примером секрета, который схема отклоняет), раздел env в
  `backend/README.md` (генерация `JWT_ACCESS_SECRET`, prod-правила) и env e2e-job в
  `.github/workflows/ci.yml` (не-placeholder `JWT_ACCESS_SECRET` ≥32 фиктивной
  константой, при необходимости `NODE_ENV=test`), иначе существующий e2e-job упадёт на
  валидации env. Проверка: список ключей в `.env.example`/README совпадает с `envSchema`;
  пример-заглушка не проходит валидацию независимо от окружения; CI e2e-job с новым env
  валиден (dry-run/ревью YAML).

## 2. Пайплайн 2 — `configureApp`, foundation-исправления (D9, foundation-исправления — план 4.2)

- [ ] 2.1 Вынести `src/configure-app.ts` с `configureApp(app, env)`: глобальный фильтр,
  `StandardSchemaValidationPipe`, `cookieParser`, `setGlobalPrefix('api', {exclude:['health']})`,
  `trust proxy`, middleware `Cache-Control: no-store` для всех ответов под `/api/auth/*`
  включая ошибки; подключить в `main.ts` и перевести существующие e2e
  (`health.e2e-spec.ts`, `errors-and-validation.spec.ts`) на `configureApp` (helmet/CORS/
  Swagger-gating добавляются в 7.2–7.3; до завершения 7 обвязка не production-ready).
  Проверка: существующие unit/e2e зелёные; `/health` вне `/api`; 404/ошибки/валидация не
  изменились; тест на `no-store` для успешного и ошибочного ответа `/api/auth/*`.
- [ ] 2.2 Закрыть query-redaction: `root-not-found.ts` — `message` без query;
  `AllExceptionsFilter` — для 404 внутри `/api` собирать `message` из `method + path` без
  query (Nest `NotFoundException` кладёт `originalUrl` с query); `logger.config.ts` —
  кастомный `serializers.req`: срезать query из `url`, **удалять поля `query` и `params`**
  (pino-std-serializers копирует `req.query` отдельно), чистить query из `Referer`
  безопасным `split('?')[0]` (redact заголовков не ломается). Проверка: тесты 404 для
  `/nope?token=secret`, `/api/nope?token=secret`, `/api/auth/nope?token=secret`, неверного
  метода `/health?token=secret` — `message`/`path` без `secret`; тест через реальный
  Express + pino-http (или объект с `query`) — вся строка лога без `secret`, при этом
  `Authorization`/`Cookie`/`Set-Cookie` по-прежнему `[Redacted]`, несекретные заголовки на
  месте.
- [ ] 2.3 Обновить `backend/README.md` (раздел тестов/обвязки, если нужно) и комментарии
  `main.ts`/тестов под `configureApp`. Проверка: `npm run lint`, `npm run build` и
  unit/e2e зелёные.

## 3. Пайплайн 3 — пароль, HTTP-схемы, маппинг ошибок, `select: false`

- [ ] 3.1 Реализовать `PasswordHasher` на `@node-rs/argon2` (Argon2id: m=19456 KiB, t=2,
  p=1; `hash`/`verify`; dummy-хэш считается один раз при инициализации). Проверка:
  unit-тесты `hash`/`verify` (верный/неверный пароль, разные соли у одинаковых паролей,
  формат PHC, dummy-хэш валиден и не пересчитывается на каждый запрос); в unit-тестах
  хэшер мокается, e2e использует реальный Argon2id, прод-параметры не ослабляются env.
- [ ] 3.2 Добавить `src/auth/auth.schemas.ts`: `registerSchema` (email trim+lower+формат+
  max254, password 12–128 без composition/trim, `captchaToken` 1–4096 optional,
  strictObject) и `loginSchema` (email нормализуется/формат/max254, password 1–128,
  strictObject); `createUserSchema` оставить сервисной (не на HTTP). Проверка:
  unit-тесты границ пароля 12/128 и 1/128 (5-символьный пароль проходит схему входа),
  Unicode/пробелы не обрезаются, нормализация/формат/max254 email, неизвестные поля
  отклоняются, `captchaToken` optional/границы.
- [ ] 3.3 Добавить `src/common/db-errors.ts` (`isUniqueViolation(error, constraint)`) с
  проверкой `QueryFailedError`/`code=23505`/имени `UQ_97672ac88f789774dd47f7c8be3`;
  поставить `select: false` на `passwordHash` и 5 refresh-колонках `User`. Проверка:
  unit-тесты 23505 (нужный/чужой констрейнт, не-БД ошибка); `npm run migration:check` = 0
  (если `select:false` ломает подход — зафиксировать fallback-маппинг в design/комментарии).

## 4. Пайплайн 4 — `RefreshSessionsService` (D4, state machine)

- [ ] 4.1 Реализовать в `RefreshSessionsService` генерацию/хэширование токена
  (`randomBytes(32)` base64url → SHA-256 hex), `start(userId)` (новая сессия, одна активная,
  `family_started_at`, `expires_at = min(sliding, absolute)`), `revokeByToken(token)`
  (logout: совпадение current/prev → обнуление колонок, иначе ничего). Проверка:
  unit-тесты с моком транзакции/репозитория — старт заполняет все поля, новый старт
  перезаписывает, revoke по current/prev/неизвестному токену.
- [ ] 4.2 Реализовать `rotate(presentedToken)` по D4: транзакция + `SELECT ... FOR UPDATE`,
  явный `addSelect` refresh-колонок (включая `refresh_expires_at`) при `select:false`;
  ветки current (ротация), prev в grace (повторная ротация), prev вне grace (reuse-отзыв +
  warn-лог `auth.refresh.reuse_detected`, единственный владелец события — этот сервис),
  expired/абсолютный потолок (очистка состояния + доменная ошибка `clearCookie`),
  незнакомый токен (ошибка без изменений и без очистки cookie), клампинг `expires_at`,
  явное `updated_at = now()` при raw update. Проверка: unit-тесты всех веток (граничные
  времена: `now < expires_at`/`now >= expires_at`, `now - rotated_at <= grace`,
  `>= family_started + absolute`), тест «параллельный refresh: оба 200, без ложного reuse,
  текущий — последний выданный, предыдущий — другой, следующий refresh последним токеном
  успешен» (на моках/интеграционно).
- [ ] 4.3 Проверить, что `AuthService` не обращается к refresh-колонкам `User` напрямую,
  и зафиксировать в `design.md`/README ограничение одного `prev_hash` и отсутствие индекса
  (seq scan). Проверка: grep по `refreshTokenHash`/`refreshTokenPrevHash` — только в
  `refresh-sessions.service.ts` и `user.entity.ts`/миграции; заметка в README.

## 5. Пайплайн 5 — Passport, `JwtStrategy`, глобальный guard (D2, Q4/Q14)

- [ ] 5.1 Создать `AuthModule` (`TypeOrmModule.forFeature([User])`,
  `JwtModule.registerAsync`/`PassportModule`) и `JwtStrategy` (`ExtractJwt.fromAuthHeaderAsBearerToken`,
  pinned `HS256`, `issuer='pkb'`, `audience='pkb-api'`, `ignoreExpiration:false`); в
  `validate(payload)` — проверка `sub` (непустая строка), `iat` (число), `typ === 'access'`;
  поиск пользователя по `id` с `addSelect` `refresh_family_started_at` и
  `refresh_expires_at`; проверка активной сессии (`family_started_at != null`,
  `refresh_expires_at > now`) и `iat >= floor(family_started_at/1000)` (равенство
  допустимо: старый access, выданный в ту же секунду, действует до своего `exp` ≤ TTL —
  край зафиксирован); возврат `AuthPrincipal { userId, email, createdAt }`. Проверка:
  unit-тесты `validate` (нет пользователя, family null, refresh-сессия истекла, неверный
  `typ`/`iss`/`aud`, iat раньше/равен/позже, нечисловой iat, access в ту же секунду
  принимается до `exp`).
- [ ] 5.2 Реализовать `JwtAuthGuard extends AuthGuard('jwt')` с `@Public()` через
  `Reflector`, декораторы `@Public()`/`@CurrentUser()`, зарегистрировать глобальный
  `APP_GUARD`; пометить `@Public()` `HealthController` (auth-эндпоинты — в задаче 6.2).
  Проверка: unit-тесты guard (public пропускает, не-public вызывает super), e2e `/health`
  без токена = 200, защищённый тестовый маршрут без токена = 401, preflight `OPTIONS` не
  даёт 401.

## 6. Пайплайн 6 — AuthService, AuthController, cookie/Origin, CAPTCHA-шов (D5, D8, D10)

- [ ] 6.1 Реализовать `AuthService`: регистрация (`AUTH_REGISTRATION_ENABLED=false` → 403
  «Регистрация отключена»; при включённой капче `botCheck.verify` → 400 «Проверка CAPTCHA
  не пройдена»; Argon2id hash; сохранение; 23505 по нужному констрейту → 409 «Email уже
  зарегистрирован»; `refreshSessions.start`; выдача access), логин (поиск по
  нормализованному email с `passwordHash` через `addSelect`; dummy-хэш для несуществующего; единый 401
  «Неверный email или пароль», в т.ч. короткий неверный пароль; `refreshSessions.start`;
  access), выдача access (`signAsync`, payload `sub`/`typ:'access'`, TTL/iss/aud,
  `algorithm:'HS256'`), профиль. Проверка: unit-тесты (успех/ошибки, 23505→409, точные
  тексты, dummy-хэш, выключенная регистрация, капча).
- [ ] 6.2 Реализовать `AuthController` (`register/login/refresh/logout/me`) и
  `origin-check.ts`: проверка источника на `register`/`login`/`refresh`/`logout` после
  throttle-проверки, до валидации/content-type/бизнес-логики (Origin точный,
  Referer-fallback, `null`/отсутствие/cross-site → 403); JSON-only для `login`/`register`
  (иной Content-Type → 415 «Ожидается application/json», charset допустим); `@Public()` на
  4 auth-эндпоинтах; cookie `pkb_refresh` (`HttpOnly`, `SameSite=Lax`, `Secure` из env,
  `Path=/api/auth`, `Max-Age = floor((expires_at - now)/1000)` из фактического `expires_at`,
  `clearCookie` с теми же атрибутами); refresh — только cookie, ответ `{ accessToken }`,
  ошибки refresh-токена/сессии → 401 «Неверный email или пароль» (expired/reuse очищают
  cookie, незнакомый — нет); logout — 204 идемпотентно после проверки источника; `me` —
  маппинг `{ id: userId, email, createdAt }`; `@ApiBearerAuth()` на защищённых.
  Проверка: unit-тесты `origin-check` (все 4 маршрута, точное сравнение, `null`, отсутствие,
  cross-site, `https://example.org.attacker.com` не матчится), JSON-only/415, cookie/
  Max-Age clamp/очистка, маппинг ошибок без очистки cookie у незнакомого токена, `me.id`,
  `no-store` на успехе и ошибке.
- [ ] 6.3 Реализовать `registration-bot-check.ts`: `RegistrationBotCheck` (абстрактный),
  `NoopRegistrationBotCheck` (`isConfigured=false`), проверка на старте
  `AUTH_CAPTCHA_ENABLED=true` без адаптера → ошибка запуска; `AUTH_CAPTCHA_SECRET` ≥32 при
  включённом флаге (схема/конфиг). Проверка: unit-тесты (disabled — пропуск; enabled +
  fake configured adapter: valid → регистрация, invalid/missing → 400 с точным текстом;
  enabled + Noop → ошибка инициализации), e2e с дефолтным false.
- [ ] 6.4 Добавить security-логи `auth.login.ok`, `auth.login.failed`, `auth.register.ok`,
  `auth.register.failed`, `auth.logout`, `auth.access.rejected` (грубая причина отказа
  guard), `auth.origin.rejected` без паролей/токенов/cookie/сырых и хэшированных значений;
  warn-лог reuse эмитится в `RefreshSessionsService` (4.2), здесь не дублируется.
  Проверка: unit-тесты со spy на логгер (секреты и хэши не вызываются), проверка вывода
  pino; 429 (`auth.rate_limited`) логируется в задаче 7.1.
- [ ] 6.5 Обновить `backend/README.md`: эндпоинты/статусы/точные тексты ошибок, cookie/
  Origin/JSON-only (API-клиентам нужен `Origin`/`Referer`), refresh-ошибки, env-флаги,
  ограничения (одна сессия, окно `iat`, истечение refresh-сессии, CAPTCHA-шов). Проверка:
  README соответствует тестам/контракту (ревью; grep ключевых путей/статусов).

## 7. Пайплайн 7 — rate limiting, Swagger gating, helmet, CORS (D5, D7, D9, Q18)

- [ ] 7.1 Подключить `@nestjs/throttler` (in-memory) и применить `ThrottlerGuard` +
  лимиты к `register` (5/10 мин), `login` (10/5 мин), `refresh` (60/5 мин), `logout`
  (60/5 мин) per-IP с учётом `TRUST_PROXY`; **throttle проверяется раньше Origin/JSON
  guard** (429 может предшествовать 403/415), считаются все запросы независимо от исхода;
  429 в едином формате и логируется событием `auth.rate_limited` без секретов. Проверка:
  тесты (unit/HTTP) — превышение даёт 429 с единым паспортом для register/login/refresh/
  logout; не-auth маршруты (health/me/docs) не получают auth-лимиты; при `TRUST_PROXY=1`
  IP берётся из XFF и подставной левый XFF не меняет бакет; `TRUST_PROXY=true` в prod
  отклонён (1.2).
- [ ] 7.2 Включить `SWAGGER_ENABLED` в `configureApp`: при false не регистрировать
  `/api/docs` и `/api-json`; при true — `addBearerAuth`, `@ApiBearerAuth`, Zod-схемы
  `registerSchema`/`loginSchema` в `/api-json`. Проверка: тесты/HTTP — enabled отдаёт
  docs/спеку с bearer-схемой и схемами; disabled → 404 в едином формате.
- [ ] 7.3 Добавить в `configureApp` helmet 9 (базовые заголовки, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, HSTS только prod и отсутствует в dev, CSP-заголовок
  отсутствует у JSON-API, Swagger dev HTML 200) и CORS по точному allowlist `CORS_ORIGINS`
  (dev/test default `http://localhost:5173`, prod обязателен/только https, `credentials: true`,
  `Vary: Origin`, allowlist методов/заголовков без `*`, preflight без токена, недоверенный
  origin не получает `Access-Control-Allow-Origin`/`Allow-Credentials`, никакого отражения).
  Проверка: тесты заголовков (dev/prod), CORS разрешённый/чужой/preflight/методы/заголовки,
  `Vary: Origin`; prod-валидация пустого/http `CORS_ORIGINS` падает на старте с именем ключа.
- [ ] 7.4 Обновить `backend/README.md`: throttle-лимиты (включая logout), Swagger
  env-gating + предупреждение, что явное включение в prod делает docs публичными без CSP,
  helmet/CORS, `TRUST_PROXY`/Caddy (перезапись XFF), prod-правила `CORS_ORIGINS` и секретов,
  ограничения (старый access в ту же секунду живёт до `exp` ≤ TTL, одна сессия, seq scan).
  Проверка: README-примеры команд/значений соответствуют коду; линтер/тесты зелёные.

## 8. Пайплайн 8 — e2e, интеграционные проверки и финал фазы

- [ ] 8.1 Написать e2e auth-цикл на живой БД (`AppModule` + `configureApp`, запросы с
  разрешённым `Origin` и JSON): register → me → refresh → logout; 401 без токена; 409
  дубль/нормализация; неверный пароль 401 и короткий неверный 401; cookie-атрибуты/очистка/
  `Max-Age`; Origin 403 на login/register/refresh/logout и разрешённый Origin; form-urlencoded
  → 415; refresh без cookie 401; незнакомый токен без очистки cookie; refresh grace/reuse;
  logout/новый логин отзывают старый access; повторный logout 204; `me` отдаёт `id`, не
  `userId`; уборка созданных пользователей в `afterAll`. Проверка: `npm run test:e2e`
  зелёный; после прогона созданных тестовых пользователей в живой БД нет.
- [ ] 8.2 Проверить интеграционно: throttle 429 (login/register/refresh/logout, включая
  приоритет 429 над 403/415), Swagger enabled/disabled, helmet/CORS-заголовки (включая
  HSTS prod и отсутствие CSP у JSON), `no-store` на успехе и ошибках, 404 с query без
  утечки (в т.ч. внутри `/api`), query/Referer-query не в логе (включая `req.query`), `me`
  без секретных полей, preflight `OPTIONS` без токена, логи 429/отказов guard/Origin.
  Проверка: соответствующие e2e/HTTP-тесты зелёные; ручной прогон ключевых сценариев
  зафиксирован в отчёте пайплайна.
- [ ] 8.3 Финальная локальная проверка: `npm run lint`, `npm run build`, `npm run test`,
  `npm run test:e2e`, `npm run migration:check` = 0, `openspec validate --all --strict`
  passed; `git diff` не включает `.env`/неотслеживаемые локальные файлы; README/
  `.env.example`/`.github/workflows/ci.yml` (env e2e-job) актуальны. Проверка: все команды
  зелёные, вывод/дифф просмотрены; README/`.env.example` и итоговая сводка состояния
  проекта обновлены.

## Workflow follow-up

- Каждый пайплайн 1–8 — отдельный apply-запуск с ревью диффов/сообщения коммита и явным
  «да» пользователя; коммит — только после подтверждения, состояние проекта обновляется
  после коммита (вне git).
- После завершения фазы 4: сверить план фазы 4 (ripple-правки), архивация change
  (`openspec archive`) и синк спек `auth`/`backend-foundation` — по решению пользователя;
  push — только по явному слову.
- Завести отдельный change по вне-scope матрице реестра `design.md` (M1 schema-тесты +
  CI revert→run, m2 health timeout, m3 shutdown hooks, m5 env dedup, n1–n3, формулировки
  D4/D13, гигиена git-файлов/форматирование) — не потерять.
