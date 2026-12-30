# Design

## Context

См. `proposal.md` — Why. Текущее состояние и ограничения, влияющие на подход:

- Бэкенд: NestJS 12 (ESM) + TypeScript 6, TypeORM 1.1.3 (`synchronize: false`,
  `autoLoadEntities: true`, миграции compile-to-JS), PostgreSQL 17 + pgvector, Zod 4 +
  `StandardSchemaValidationPipe`, pino/nestjs-pino, `@nestjs/swagger` 12, Vitest, oxlint.
- Фаза 3 уже создала таблицу `users`: `id uuid`, `email varchar(254) UNIQUE`
  (`UQ_97672ac88f789774dd47f7c8be3`), `password_hash text`, пять nullable refresh-колонок
  (`refresh_token_hash`, `refresh_token_prev_hash`, `refresh_expires_at`,
  `refresh_family_started_at`, `refresh_rotated_at`), `created_at`/`updated_at`. Схема
  менять не требуется — миграций в фазе 4 нет.
- В `backend/src/` пока нет фич-модулей/контроллеров (только `config/`, `common/`,
  `health/`, `migrations/` и entity-папки). `TypeOrmModule.forFeature` ещё не используется.
- `main.ts` вручную собирает глобальный фильтр/пайп/префикс/Swagger; e2e-тесты дублируют
  эту обвязку. `root-not-found.ts` пишет `message` с `rawUrl` (включая query);
  `logger.config.ts` редактирует только заголовки, `req.url` в pino идёт с query.
- `env.schema.ts` знает только `POSTGRES_*`, `PORT`, `NODE_ENV`, `LOG_LEVEL`.
- Политика `allowScripts` в `backend/package.json` блокирует install-скрипты без явного
  одобрения (менять её в этой фазе не планируем).
- Решения, принятые при подготовке фазы 4 (30.12.2026), и факты разведки зависимостей
  сведены в Decisions ниже.
- Конвенции OpenSpec: артефакты на русском, структурные заголовки и SHALL/MUST — на
  английском; пользователь ревьюит артефакты до apply.

## Goals / Non-Goals

**Goals:**

- Реализовать поведение спек `auth` и дельты `backend-foundation` без изменения схемы БД.
- Заложить конвенции фаз 5–7: `AuthModule`, глобальный guard + `@Public()`,
  `@CurrentUser()`/`AuthPrincipal`, хелпер маппинга ошибок БД, `configureApp`.
- Закрыть в этой фазе находки обзоров, необходимые для безопасной auth; остальные явно
  зафиксировать реестром и отдельным change (см. §Реестр находок).
- Не менять `allowScripts`: все новые пакеты без install-скриптов (кроме проверки факта).

**Non-Goals:**

- CRUD заметок/тегов/связей и scoped-репозитории (фазы 5–7).
- Таблица `refresh_tokens`/multi-device (D12 вариант B, post-MVP).
- Реальный провайдер CAPTCHA и фронтенд-виджет (фаза 10/11); email-верификация (post-MVP).
- M1 (интеграционные тесты схемы + CI revert→run), таймаут `/health`, shutdown hooks,
  дедупликация env `data-source.ts`, правки формулировок D4/D13, нейтрализация git-файлов,
  форматирование/README-ниты — отдельный change (см. реестр).
- RLS/DB-hardening ownership, `UsersModule`, профиль/смена пароля, MFA, `__Host-`-cookie.

## Decisions

### D1: Модульная граница и состав `src/auth/`

Один фич-модуль `AuthModule` (без отдельного `UsersModule` — второй потребитель появится
в фазах 5–7; не плодим pass-through). `AuthModule` импортирует `TypeOrmModule.forFeature([User])`
и `PassportModule`. Состав:

```
src/auth/
  auth.module.ts
  auth.controller.ts          # register/login/refresh/logout/me
  auth.service.ts             # регистрация/логин/выдача access/профиль
  refresh-sessions.service.ts # D4: ротация/grace/reuse/отзыв, вся работа с колонками users
  password-hasher.ts          # D3: Argon2id hash/verify
  registration-bot-check.ts   # D8: RegistrationBotCheck (абстрактный) + NoopRegistrationBotCheck
  jwt.strategy.ts             # D2: Passport JWT strategy
  jwt-auth.guard.ts           # D2: extends AuthGuard('jwt'), @Public() через Reflector
  decorators/public.decorator.ts
  decorators/current-user.decorator.ts
  auth.types.ts               # AuthPrincipal = { userId, email, createdAt }
  auth.schemas.ts             # registerSchema/loginSchema (Zod, strictObject)
  auth.config.ts              # resolve TTL/флаги/issuer/audience из Env
  origin-check.ts             # D5: проверка Origin/Referer/Sec-Fetch-Site
```

`@Public()` кладётся на `HealthController` (иначе `/health` и e2e сломаются) и на
register/login/refresh/logout; `/auth/me` и будущие контроллеры защищены глобальным
`APP_GUARD` (`JwtAuthGuard`). Swagger-маршруты — middleware, гард их не касается; их
доступность решает `SWAGGER_ENABLED` (D9).

`src/common/db-errors.ts`: `isUniqueViolation(error, constraint)` — проверяет
`QueryFailedError`/`driverError.code === '23505'` и точное имя констрейнта
(`UQ_97672ac88f789774dd47f7c8be3`); не разбирает человекочитаемый `detail`. Используется
только в регистрации; прочие ошибки БД пробрасываются в фильтр → 500.

На `User` ставим `select: false` на `passwordHash` и 5 refresh-колонках: обычные
`find`/`findOne` их не вернут, а login/refresh/JwtStrategy явно добавляют нужные колонки
через query builder `addSelect`. DDL это не меняет (`migration:check` обязан остаться
нулевым — проверить при apply; если TypeORM 1.1.3 поведёт себя иначе, fallback — строгий
маппинг ответов без `select:false`). Ответы `/auth/*` и `AuthPrincipal` не содержат
секретных полей.

Альтернативы: `UsersModule` + `UsersService` (pass-through сейчас, YAGNI) — отклонено;
`@EntityRepository`-кастомные репозитории (удалены в TypeORM 1.x) — не используем.

### D2: Access-токен, Passport, глобальный guard, проверка сессии

- **Passport** (`@nestjs/passport` 12.0.3, `passport` 0.7.0, `passport-jwt` 4.0.1 +
  `@nestjs/jwt` 12.0.6 + типы; версии — разведка 30.12.2026). Альтернатива — свой тонкий
  guard на `@nestjs/jwt` — отклонена: выбран документированный путь Nest (рецепт Passport),
  меньше собственной ответственности за краевые случаи.
- `JwtStrategy extends PassportStrategy(Strategy, 'jwt')`: `ExtractJwt.fromAuthHeaderAsBearerToken()`,
  `secretOrKey: JWT_ACCESS_SECRET`, `algorithms: ['HS256']`, `issuer: 'pkb'`,
  `audience: 'pkb-api'`, `ignoreExpiration: false`. Константы `issuer`/`audience` — в
  `auth.config.ts` (не env: менять не планируем).
- Подпись access: `JwtService.signAsync({ sub: userId, typ: 'access' }, { expiresIn: TTL,
  algorithm: 'HS256', issuer, audience })`. Payload без email/ролей. TTL — из env
  `JWT_ACCESS_TTL` (дефолт 15m).
- **Проверка в `validate(payload)` (Q4=B + Q14=B; Passport проверяет подпись, `algorithms`,
  `exp`, `iss`, `aud`):**
  1. `payload.sub` — непустая строка, `payload.iat` — число, `payload.typ === 'access'`
     (иначе 401).
  2. Ищем пользователя по `id` (с `addSelect` `refresh_family_started_at` и
     `refresh_expires_at`); нет → 401.
  3. Активная сессия: `refresh_family_started_at == null` или `refresh_expires_at == null`
     или `refresh_expires_at <= now` → 401 (logout или истечение refresh-сессии).
  4. Если `payload.iat < Math.floor(refresh_family_started_at.getTime() / 1000)` → 401
     (токен выдан раньше текущей сессии). Равенство пропускаем: свежий access,
     выданный в ту же секунду, что и логин, не должен отсекаться. 📌 Осознанный край:
     старый access, выданный в ту же секунду, что и новый логин, принимается до своего
     `exp` (≤ TTL) — записать в README/риски и покрыть тестом.
  5. Возвращаем `AuthPrincipal = { userId, email, createdAt }` — без сущности `User`,
     чтобы секреты не утекли в `request.user`/логи; `/auth/me` отдаёт
     `{ id: userId, email, createdAt }` (явный маппинг `userId → id`, без второго запроса).
- `JwtAuthGuard extends AuthGuard('jwt')`: в `canActivate` проверяет метаданные `@Public()`
  через `Reflector`; публичные — `return true`, остальные — `super.canActivate(context)`.
  Регистрируется глобально `{ provide: APP_GUARD, useClass: JwtAuthGuard }` в `AuthModule`.
  `@CurrentUser()` — `createParamDecorator`, читает `request.user`.
- 401 от Passport/guard проходит через `AllExceptionsFilter` (единый формат). Текст для
  неверных учётных данных login/refresh — «Неверный email или пароль»; для access-гарда —
  единый 401 без деталей.
- Альтернативы D2: (а) свой guard на `@nestjs/jwt` — отклонён (см. выше); (б) доверять
  `sub` без запроса в БД — отклонено (удалённый пользователь жил бы ≤15 мин, нет `/auth/me`
  без доп. запроса); (в) отзыв access при logout принять окном ≤15 мин — отклонено в пользу
  мгновенной проверки сессии (Q14=B); цена — +1 запрос в БД (уже есть по Q4=B) и
  описанный край `iat` (старый access в ту же секунду живёт до своего `exp` ≤ TTL);
  (г) RS256 — отклонён как лишняя инфраструктура ключей для одного
  сервиса; (д) `@UseGuards` на каждом контроллере — отклонено (default-open, легко забыть).

### D3: Пароль — политика, Argon2id, `PasswordHasher`, dummy-хэш

- Пакет **`@node-rs/argon2` 2.2.2** (без install-скриптов; разведка 30.12.2026), тип
  `argon2id`, параметры OWASP: **m=19456 KiB, t=2, p=1** (точные имена опций сверить при
  apply). Argon2id — memory-hard KDF (OWASP-рекомендация). Альтернативы: `bcryptjs` — legacy
  bcrypt с лимитом 72 байта и медленным pure-JS; встроенный `node:crypto.argon2` — сырой KDF
  без PHC-формата/verify (нужна своя крипто-обвязка); нативные `bcrypt`/`argon2` — install-
  скрипты под `allowScripts` без выигрыша. `PasswordHasher` — инжектируемый класс с
  `hash(password)` и `verify(hash, password)` — изолирует библиотеку и позволяет мокать в
  unit-тестах. Политика пароля: альтернативы min 8 / min 15 / block-list частых паролей
  отклонены — 12–128 без composition-правил даёт баланс UX и стойкости для персонального
  инструмента; статический block-list частых паролей осознанно отложен (запись в
  post-MVP backlog, не потерян; см. реестр/бэклог).
- **Политика (Q2=B):** `registerSchema`: email → `trim().toLowerCase()` + формат + max 254;
  password — строка `min(12)`, `max(128)`, без composition-правил, без trim/lowercase,
  Unicode допустим; `captchaToken` — `z.string().min(1).max(4096).optional()`;
  `z.strictObject` (неизвестные поля → 400 пайпом). `loginSchema`: email нормализуется
  так же; password `min(1).max(128)` (не ломаем поведение старых паролей), strict.
  `createUserSchema` в `users/user.schema.ts` остаётся сервисной схемой входа с
  `passwordHash` и **не** навешивается на HTTP-параметр.
- **Dummy-хэш:** при старте/инициализации модуля считаем один фиксированный PHC-хэш
  (`PasswordHasher.hash` от константной строки) и сохраняем; при логине с несуществующим
  email выполняем `verify(dummyHash, password)` и отдаём тот же 401 — время ответа не
  выдаёт существование аккаунта. Хэш не секрет, но не логируется.
- В unit-тестах `PasswordHasher` мокается; e2e использует реальный Argon2id (несколько
  операций — приемлемо); если время станет заметным, тестовый модуль может подменить
  провайдер, но **прод-параметры не ослабляются env-ключом**.

### D4: `RefreshSessionsService` (шов D12, выбор пользователя Q22 = B) и state machine

Один глубокий сервис без порта/адаптера; `AuthService`/контроллер не знают про колонки
`users`. Намеренческие методы:

- `start(userId): Promise<{ token }>` — новый логин/регистрация: генерируем
  `token = randomBytes(32).toString('base64url')`, `h = sha256hex(token)`;
  `refresh_token_hash = h`, `prev = NULL`, `family_started_at = now`, `rotated_at = now`,
  `expires_at = min(now + sliding, now + absolute)` (абсолютный потолок = from family start).
  Новый логин перезаписывает все refresh-колонки → одна активная сессия.
- `rotate(presentedToken): Promise<{ token, principal: AuthPrincipal }>` — вся логика
  refresh по state machine этой фазы:
  - `h = sha256hex(presentedToken)`. В транзакции (`dataSource.transaction`) ищем строку
    `users` с `refresh_token_hash = h OR refresh_token_prev_hash = h` с блокировкой
    `pessimistic_write` (`SELECT ... FOR UPDATE` через query builder; `addSelect` refresh
    колонок). Нет строки → 401 (незнакомый токен), **ничего не меняем**.
  - `now >= expires_at` или `now >= family_started_at + absolute` → обнуляем все refresh
    колонки, возвращаем доменную ошибку `refresh_expired` (`clearCookie: true`); внешний
    маппинг — D10 (401 «Неверный email или пароль»).
  - `h == current_hash` → **ротация**: новый `T2`, `prev_hash = current_hash`,
    `current_hash = sha256hex(T2)`, `rotated_at = now`,
    `expires_at = min(now + sliding, family_started_at + absolute)`; update.
  - `h == prev_hash` и `now - rotated_at <= grace` → **grace**: ещё одна ротация — новый
    `T3`, `prev_hash = current_hash` (прежний текущий), `current_hash = sha256hex(T3)`,
    `rotated_at = now`, `expires_at = min(...)`; update.
  - `h == prev_hash` и `now - rotated_at > grace` → **reuse**: обнулить все refresh
    колонки, warn-лог (`auth.refresh.reuse_detected` без сырого токена и хэша), доменная
    ошибка `refresh_reuse` (`clearCookie: true`); внешний маппинг — D10.
  - Сравнения сроков — серверное время (`Date.now()`), строгие границы:
    `now < expires_at`, `now < family_started_at + absolute`, `now - rotated_at <= grace`.
  - При сыром/query-builder UPDATE, если он не проходит через `save()`, явно обновить
    `updated_at = now()` (иначе `@UpdateDateColumn` не сработает — находка архитектора).
- `revokeByToken(presentedToken): Promise<void>` — logout: ищем по хэшу current/prev; если
  найдено — обнуляем все refresh-поля; если нет — ничего не делаем (идемпотентно).
- Токен/хэш: непрозрачный random 32 байта base64url; в БД только SHA-256 hex (64 символа);
  сырой токен не логируется/не в БД.
- **Внешние ошибки refresh:** controller мапит любую ошибку refresh-токена/сессии
  (отсутствует, незнакомый, expired, reuse) в 401 «Неверный email или пароль» — внутренняя
  причина не раскрывается. Cookie очищается только для expired/reuse; для незнакомого —
  401 без `Set-Cookie` очистки и без изменения сессии. Проверка источника (403) и throttle
  (429) до этого слоя.
- **Атомарность:** транзакция + `SELECT ... FOR UPDATE` по строке пользователя (или
  условный `UPDATE ... WHERE hash = expected RETURNING` при проблемах с блокировкой OR;
  выбор конкретной формы — при apply, поведение — из спеки). Параллельные refresh с одним
  токеном сериализуются: первый ротирует, второй видит old как `prev` в grace и ротирует
  дальше без ложного reuse.
- **Ограничение:** храним один `prev_hash`, поэтому повтор токена «через две ротации» уже
  не распознаётся как кража — просто 401 (сессия не отзывается). Зафиксировано.
- Поиск по хэшу без индекса = seq scan `users`; на персональном масштабе невидимо;
  partial index — дешёвая будущая миграция (вне фазы).
- Альтернативы: порт `RefreshSessions` + адаптер (A) отклонён (Q22) — лишняя церемония
  для одной реализации; правила в `AuthService` — противоречит D12.
- Альтернативы формата refresh-токена: `userId.<random>` (быстрее поиск по PK, но раскрывает
  UUID в cookie и добавляет свой формат) и подписанный JWT refresh (второй секрет, риск
  путаницы с access, дубль `exp`) отклонены в пользу непрозрачного random; поиск по хэшу —
  seq scan на персональном масштабе, partial index — возможная будущая миграция.
- Альтернативы grace: без grace — потерянный сетевой ответ/ретрай = разлогин; «вернуть тот же
  новый токен» — невозможно при хранении только хэшей (нужна колонка с шифрованием/сырым
  токеном). Выбран grace через повторную ротацию 30 с.
- Альтернатива logout: под `JwtAuthGuard` — отклонено, иначе с истёкшим access нельзя выйти;
  выбран публичный logout по cookie, идемпотентный 204.
- Альтернативы TTL/чисел: комфорт 30д/90д/60с (длиннее окно украденного refresh) и строго
  1д/7д/10с (частые логины) отклонены в пользу 15м/7д/30д/30с — баланс для персонального
  инструмента; все значения — env с дефолтами.

### D5: Cookie, чтение cookie, CSRF/Origin, CORS

- **Cookie `pkb_refresh`:** `HttpOnly`, `SameSite=Lax`, `Secure` = `COOKIE_SECURE`
  (дефолт `NODE_ENV === 'production'`; в production `false` запрещён — D6),
  `Path=/api/auth`, `Max-Age` = `floor((expires_at - now) / 1000)` — берётся из
  фактического `expires_at` (уже клампится абсолютным потолком), не больше остатка сессии;
  при ротации ставится заново;
  `clearCookie` с **теми же** атрибутами. Установка/очистка — через Express
  `res.cookie`/`res.clearCookie`. Имя с префиксом — cookie на `localhost` общие для портов.
- **Чтение cookie:** `cookie-parser` 1.4.7 + `@types/cookie-parser` (middleware в
  `configureApp`); signed cookies не используем. Альтернатива — ручной разбор одного
  Cookie-заголовка — отклонена как лишний велосипед.
- **`CORS_ORIGINS`:** один env-ключ — comma-separated список точных origin'ов
  (`scheme://host[:port]`, без путей/`/`/query/`#`/`*`/`null`). Dev/test дефолт
  `http://localhost:5173`; в production список обязателен и допускает только `https://`
  (fail-fast при старте, ошибка называет `CORS_ORIGINS`). Используется и для CORS, и
  для проверки Origin.
- **CORS:** `enableCors({ origin: allowlist, credentials: true, methods: [GET, POST, PATCH,
  PUT, DELETE, OPTIONS], allowedHeaders: ['Content-Type', 'Authorization'] })` (точные
  методы/заголовки сверить с нуждами фронта; не `*`); проверить `Vary: Origin` в ответах;
  preflight `OPTIONS` обрабатывается CORS-middleware без гардов/сессии. CORS не считается
  CSRF-защитой (OWASP).
- **Проверка источника (`origin-check.ts`)** на всех изменяющих состояние auth-маршрутах:
  `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` — после проверки лимита
  (D7), до валидации, content-type и бизнес-логики (guard/helper вызывается раньше пайпа):
  1. Если есть `Sec-Fetch-Site: cross-site` → 403 (доп. слой; при отсутствии заголовка
     не блокируем).
  2. Если `Origin` есть: `Origin === 'null'` или не входит в allowlist точным сравнением
     (Set) → 403.
  3. Если `Origin` нет: берём `new URL(Referer).origin`; невалидный/не в списке → 403;
     нет Referer → 403.
  4. Ошибка — `ForbiddenException` (единый формат), состояние сессии/аккаунт не меняются.
  Никаких `startsWith`/регулярных префиксов; сравнение целиком.
  📌 Проверка Origin идёт первой: кросс-сайтовая HTML-форма получает 403 (а не 415/401).
- **JSON-only для `login`/`register`:** тело принимается только с
  `Content-Type: application/json` (допустим параметр charset); иной тип (включая
  `application/x-www-form-urlencoded`) → 415 «Ожидается application/json» до бизнес-логики.
  Реализация — проверка заголовка в guard/helper (до пайпа) и/или отключение
  urlencoded-парсера (`bodyParser: false` + `express.json()` в `configureApp`); выбрать
  форму по порядку middleware при apply, поведение — из спеки. JSON-only + Origin-check
  закрывают login/register CSRF (HTML-форма без preflight не проходит).
  API-клиентам (curl/Postman/e2e) нужно передавать `Origin`/`Referer` из allowlist —
  задокументировать в README.
- CSRF-токен/signed double-submit сейчас не вводим (same-origin в prod / same-site на
  localhost); вернуться, если топология станет cross-site (`SameSite=None`). Альтернативы:
  `SameSite=Strict` (ломает переходы извне), `SameSite=None` (нужен только cross-site),
  `csurf` (deprecated), только SameSite без Origin-проверки (OWASP: defense-in-depth, не
  замена), вывод target-origin из `Host`/`X-Forwarded-Host` (хрупко за прокси; OWASP
  рекомендует серверный конфиг) — отклонены; `Sec-Fetch-Site: cross-site` добавлен как
  дополнительный слой с fallback на Origin/Referer.
- `TRUST_PROXY`: env (`false`, `true` или целое число хопов; дефолт false; prod за Caddy →
  `1`), применяется к Express `trust proxy` для корректного IP в throttler/логах;
  в production `true` запрещён (fail-fast): он позволяет подделать `X-Forwarded-For` и
  обойти per-IP лимиты, а `false` за Caddy даёт общий счётчик на всех; допустимы `false`
  (прямой доступ) или явное число хопов. Origin-проверка не полагается на
  `Host`/`X-Forwarded-Host` (только конфиг-allowlist). Caddy должен перезаписывать/
  добавлять `X-Forwarded-For`; тест: подставной левый XFF не меняет бакет при `1`.

### D6: Env-контракт и валидация

Существующие ключи не меняются; новые — аддитивно в `env.schema.ts` (Zod, ошибки с именем
переменной), `.env.example` и README. Дефолты по `NODE_ENV` (dev/test vs prod) решает
`auth.config.ts`/config helper (паттерн `LOG_LEVEL`), а не «магические» константы в коде.

| Ключ | Тип/валидация | Дефолт | Назначение |
|---|---|---|---|
| `JWT_ACCESS_SECRET` | обязательный, строка ≥32 символов, без default; отклоняются placeholder из `.env.example`, `changeme`/`secret`, строки с <8 различными символами | — | подпись/проверка access JWT (HS256) |
| `JWT_ACCESS_TTL` | строка-длительность `^\d+[smhd]$`, >0 | `15m` | срок access |
| `REFRESH_SLIDING_TTL` | то же | `7d` | скользящий срок refresh |
| `REFRESH_ABSOLUTE_TTL` | то же | `30d` | абсолютный потолок от логина |
| `REFRESH_GRACE_WINDOW` | то же | `30s` | grace-окно на prev |
| `AUTH_REGISTRATION_ENABLED` | boolean (`true`/`false`) | `true` | аварийный kill switch регистрации (false → 403) |
| `AUTH_CAPTCHA_ENABLED` | boolean | `false` | включение проверки бота |
| `AUTH_CAPTCHA_SECRET` | строка ≥32; обязательна при `AUTH_CAPTCHA_ENABLED=true` (иначе fail-fast) | — | секрет будущего провайдера CAPTCHA |
| `SWAGGER_ENABLED` | boolean | dev/test `true`, prod `false` | доступность `/api/docs` и `/api-json` |
| `COOKIE_SECURE` | boolean; в production `false` запрещён (fail-fast) | prod `true`, иначе `false` | флаг `Secure` refresh-cookie |
| `CORS_ORIGINS` | comma-separated точные origin'ы; prod: обязателен, только `https://`; формат без путей/`*`/`null`/`/` | dev/test `http://localhost:5173`; prod — нет | CORS + Origin/Referer allowlist |
| `TRUST_PROXY` | `false`/`true`/целое ≥0; в production `true` запрещён (fail-fast) | `false` | Express `trust proxy` (IP за Caddy) |

Длительности парсятся маленьким хелпером `parseDurationToSeconds` (без новой зависимости;
поддержка `s/m/h/d`, положительное целое); Zod проверяет формат, хелпер — перевод.
Невалидное/нулевое значение любого ключа MUST прерывать старт до порта с именем переменной
(это же поведение закреплено в спеках `auth` и `backend-foundation`). Отдельный
`auth.config.ts` резолвит итоговые значения (TTL в секундах, флаги, allowlist `Set`,
`issuer='pkb'`, `audience='pkb-api'`). `AUTH_CAPTCHA_ENABLED=true` при отсутствии
сконфигурированного адаптера (D8) → ошибка старта до открытия порта. Секрет JWT: ≥32
символа, отклонять значение-заглушку из `.env.example`; в README — команда генерации
(например, `openssl rand -base64 48`).

### D7: Rate limiting

- **`@nestjs/throttler` 6.8.0** (in-memory; один инстанс). `ThrottlerModule.forRoot([...])`
  в `AuthModule`; `ThrottlerGuard` применяется к `register`/`login`/`refresh`/`logout`
  (через `@UseGuards` на методах или глобально с `@SkipThrottle` — выбрать по API v6 при
  apply; цель: не навешивать дефолтные лимиты на `/health`, `/me`, Swagger и будущие API).
  📌 **Порядок guard'ов:** throttler проверяется первым (считает все запросы и защищает
  дешёвые проверки), затем Origin/JSON-only guard; поэтому после исчерпания лимита 429
  может прийти раньше 403/415 (зафиксировано в спеке).
- Лимиты per-IP: login 10/5 мин, register 5/10 мин, refresh 60/5 мин, logout 60/5 мин;
  учитываются **все** запросы независимо от исхода (не только неудачные); 429 в едином
  формате (фильтр пропускает `HttpException`; сообщение 429 привести к понятному/единому
  виду при apply; 429 логируется событием `auth.rate_limited` без секретов). Трекер по IP
  учитывает `TRUST_PROXY`; без него за прокси все клиенты выглядят как прокси; в production
  `TRUST_PROXY=true` запрещён (D6).
- Лимиты — стартовые константы `auth.config.ts` (не env в этой фазе; при необходимости
  вынесем позже). Альтернативы отклонены: свой in-memory guard (велосипед: cleanup, trust
  proxy, тесты); блокировка аккаунта после N неудач (DoS на владельца — злоумышленник
  намеренно лочит аккаунт); отсутствие лимитов (противоречит deployment-ready/OWASP HIGH-1).

### D8: Шов CAPTCHA

- Абстрактный класс-токен `RegistrationBotCheck` (DI-токен; методы
  `isConfigured(): boolean` и `verify(token: string | undefined, ip?: string): Promise<void>`)
  + `NoopRegistrationBotCheck` (`isConfigured() === false`, `verify` бросает/не вызывается).
  Поле `captchaToken` в `registerSchema`: `z.string().min(1).max(4096).optional()`;
  при выключенной проверке необязательно и провайдер не вызывается, при включённой —
  обязательно и проверяется (400 «Проверка CAPTCHA не пройдена» при ошибке; unit-тесты с
  fake configured адаптером: valid → успех, invalid/missing → 400).
- `AuthModule` при инициализации: если `AUTH_CAPTCHA_ENABLED=true` и активный
  `RegistrationBotCheck.isConfigured() === false` → выбросить ошибку конфигурации (старт
  падает до порта). В фазе 4 адаптера провайдера нет — только шов; включение флага
  осознанно невозможно до фазы 10 (это и проверяет спека).
- `AuthService.register`: после валидации схемы (поле `captchaToken` уже в
  `registerSchema`, опциональное) и проверки `AUTH_REGISTRATION_ENABLED`: если проверка
  включена — `await botCheck.verify(captchaToken, ip)`; ошибка проверки →
  `BadRequestException('Проверка CAPTCHA не пройдена')` (400, единый формат); при
  выключенной — пропускаем. `ip` берётся из запроса (с учётом `trust proxy`).
- Будущая фаза 10: адаптер Turnstile/hCaptcha (HTTPS siteverify с таймаутом, проверка
  success) реализует `RegistrationBotCheck`; фронтенд-виджет шлёт `captchaToken`; env
  `AUTH_CAPTCHA_ENABLED/SECRET` уже есть. Выбор провайдера — фаза 10 (Open Questions).

### D9: `configureApp` и фундамент (middleware, Swagger, helmet, логи, 404)

- **`src/configure-app.ts`:** `configureApp(app, env)` — единая обвязка для `main.ts` и
  тестов: `useGlobalFilters(new AllExceptionsFilter())`, `useGlobalPipes(new
  StandardSchemaValidationPipe())`, `app.use(cookieParser())`, helmet, CORS, `trust proxy`,
  `setGlobalPrefix('api', { exclude: ['health'] })`, Swagger (условно). `app.useLogger` и
  `app.listen` остаются в `main.ts`; `registerRootNotFound(app)` — после `app.init()` (как
  сейчас) в `main.ts`/тестах. `env` передаётся явно (в `main.ts` — из `ConfigService`,
  в тестах — фикстура/результат `envSchema.parse`); существующие e2e
  (`health.e2e-spec.ts`, `errors-and-validation.spec.ts`) переводятся на `configureApp`,
  чтобы проверять прод-конвейер. Проверки Origin/JSON-only (D5) подключаются в правильном
  порядке до пайпа/бизнес-логики (сверить порядок middleware при apply).
- **helmet 9.0.0** глобально: базовые заголовки, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, HSTS только в production (вне production MUST NOT
  отправляться), CSP отключён (`contentSecurityPolicy: false`) — заголовок
  `Content-Security-Policy` не отправляется для JSON-API, Swagger UI в dev отвечает HTML
  200 (A4/C-2); точные опции helmet 9 сверить при apply. Если в production явно включить
  `SWAGGER_ENABLED=true`, документация публична и без CSP — предупредить в README. CORS —
  см. D5.
- **Swagger:** `SWAGGER_ENABLED` (дефолт dev/test true, prod false): при false
  `SwaggerModule.setup` не вызывается вовсе (маршруты не регистрируются → 404 в едином
  формате). В `DocumentBuilder` добавить `.addBearerAuth(...)`; на защищённых
  контроллерах/методах — `@ApiBearerAuth()`; Zod-схемы `registerSchema`/`loginSchema`
  через `@Body({ schema })` должны попасть в `/api-json` (проверить тестом — требование
  `backend-foundation` «Схемы входных данных в спеке»).
- **Query-redaction:** `root-not-found.ts` — `message` собирать из пути без query
  (`originalUrl.split('?')[0]`); `AllExceptionsFilter` — для 404 внутри `/api` (Nest
  `NotFoundException("Cannot GET " + originalUrl)`) санитизировать `message`, собирая его
  из `method + path` без query (а `path` уже без query); в `createPinoHttpOptions` кастомный
  `serializers.req`: брать `pino.stdSerializers.req`, заменять `url` на путь без query,
  **удалять поля `query` и `params`** (pino-std-serializers копирует `req.query` в лог
  отдельным полем!), очищать query из `req.headers.referer` безопасным `split('?')[0]`
  (не падать на невалидном URL; `Authorization`/`Cookie`/`Set-Cookie` redact остаются).
  Тесты через реальный Express + pino-http (или объект с `query`): вся строка лога не
  содержит `secret-value`; 404 `/nope`, `/api/nope`, `/api/auth/nope`, неверный метод
  `/health` с query — `message`/`path` без query.
- **`Cache-Control: no-store`** для всех ответов под `/api/auth/*`, включая ошибки
  (401/403/409/415/429) — middleware в `configureApp` (ставить заголовок до обработки)
  либо interceptor; проверить, что путь с глобальным префиксом матчится.
- **Auth-схемы/entities:** D1/D3; `env.schema.ts` — D6; README/`.env.example` — задачи.
- **Версии/доки для зависимостей** (разведка 30.12.2026; перед apply — spike/установка):
  `@nestjs/jwt` 12.0.6, `@nestjs/passport` 12.0.3, `passport` 0.7.0, `passport-jwt` 4.0.1,
  `@node-rs/argon2` 2.2.2, `@nestjs/throttler` 6.8.0, `cookie-parser` 1.4.7, `helmet` 9.0.0
  (+ типы). Все без install-скриптов → `allowScripts` не трогаем; факт проверить при
  установке.

### D10: HTTP-контракт и ошибки

- `POST /api/auth/register` → 201 `{ accessToken, user: { id, email } }` + refresh-cookie
  (авто-логин); `POST /api/auth/login` → 200 то же; в телах register/login нет refresh-токена,
  пароля и его хэша. `POST /api/auth/refresh` → 200 `{ accessToken }` + ротированная
  cookie (только поле `accessToken`, без refresh и профиля); `POST /api/auth/logout` → 204,
  cookie очищена; `GET /api/auth/me` → 200 `{ id, email, createdAt }` (маппинг
  `AuthPrincipal.userId → id`).
- Ошибки (точные тексты): неверный логин/ошибки refresh-токена и сессии → 401 «Неверный
  email или пароль» (причина не раскрывается; cookie очищается только при expired/reuse,
  при незнакомом токене — нет); нет/невалиден access → 401; дубль email → 409 «Email уже
  зарегистрирован» (только `23505` нужного констрейнта); регистрация выключена → 403
  «Регистрация отключена»; невалидный/отсутствующий captchaToken при включённой проверке →
  400 «Проверка CAPTCHA не пройдена»; тело не `application/json` на login/register → 415
  «Ожидается application/json»; невалидное тело → 400; превышение лимита → 429; чужой/
  отсутствующий Origin → 403. Формат — существующий фильтр
  `{statusCode, message, timestamp, path}`.
- Логи безопасности: `auth.login.ok` (userId), `auth.login.failed` (без email/пароля),
  `auth.register.ok`, `auth.register.failed`, `auth.logout`,
  `auth.refresh.reuse_detected` (warn), `auth.access.rejected` (грубая причина отказа
  guard), `auth.origin.rejected`, `auth.rate_limited` (429) — без паролей, токенов,
  cookie, сырых и хэшированных значений; pino redact + query/Referer-redaction
  сохраняются.
- Альтернативы контракта: регистрация без авто-логина (лишний шаг для пользователя) и
  refresh с `user` в теле (дублирование, лишняя связность) отклонены — авто-логин и
  `{ accessToken }`; 409 при дубле email формально раскрывает существование email — для
  персонального инстанса без почтовика принято осознанно (409 + rate limit), нейтральный
  ответ потребовал бы mailer вне MVP; SELECT-перед-INSERT отклонён (гонка, D1).

### D11: Тесты и проверки

- **Unit:** Zod-схемы (нормализация/формат email max254, границы регистрации 12/128,
  логина 1/128 и короткий неверный пароль → 401, strictObject, `captchaToken` 1–4096),
  `PasswordHasher` (hash/verify на реальном Argon2id, dummy-хэш считается один раз),
  `AuthService` (моки репозитория/hasher/jwt/session/bot-check: регистрация, 23505→409,
  точные тексты 409/400/403, dummy-хэш при несуществующем email, выключенная
  регистрация/капча, fake configured adapter: valid/invalid/missing), `RefreshSessionsService`
  (ветки: current/rotation, grace/повторная ротация, reuse, expired, unknown, absolute clamp,
  logout; ошибки маппятся в 401, unknown без очистки cookie, expired/reuse с очисткой),
  `JwtStrategy.validate` (нет пользователя, family null, refresh_expires_at истёк,
  typ/iss/aud, iat раньше/равен/позже, access в ту же секунду принимается),
  `origin-check` (все 4 маршрута: Origin, Referer, null, missing, cross-site, точное
  сравнение, `example.org.attacker.com` не матчится), JSON-only/415, `db-errors` (23505
  точный/чужой), `logger.config` (query и Referer-query не в логе; redact заголовков не
  сломан), env-конфиг (prod-правила, секреты/TTL), `Max-Age` clamp, `register/login/me`
  (поля `accessToken`, `user`, `/me.id`).
- **E2E (живая БД, `AppModule` + `configureApp`):** полный цикл register → me → refresh →
  logout (включая повторный logout 204, refresh без cookie 401); 401 без токена; 409 дубль;
  неверный пароль 401 и короткий неверный 401; cookie-атрибуты/очистка/Max-Age; Origin
  403 на login/register/refresh/logout и разрешённый Origin; form-urlencoded → 415;
  refresh reuse/grace и незнакомый токен без очистки cookie; logout/новый логин отзывают
  access; preflight OPTIONS без токена; Swagger включён/выключен; `X-Frame-Options`/
  `Referrer-Policy`/HSTS (prod-конфиг)/CORS-заголовки; 404 с query не светит секрет;
  `/me` отдаёт `id`, не `userId`. API-клиенты/e2e передают разрешённый `Origin`.
  Уникальные email на прогон + удаление созданных пользователей (каскад) в `afterAll`,
  чтобы не оставлять мусор в живой БД. Существующие e2e/health/errors переводятся на
  `configureApp`; `/health` остаётся публичным (и не лимитируется throttle).
- **Spike при apply:** установка новых пакетов и импорт на Node 26 (включая
  `@node-rs/argon2`), `passport-jwt` ESM-импорт, `cookie-parser` + Express 5,
  helmet 9 API, throttler 6 API, TypeORM `select:false` + `addSelect` + `migration:check`=0,
  `@nestjs/swagger` Bearer + Zod-схемы в `/api-json`.
- CI: существующий e2e прогон (`migration:run` на чистой базе + `migration:check` + тесты)
  покрывает новые тесты; новых CI-шагов в этой фазе нет (M1 — отдельно), но env e2e-job в
  `.github/workflows/ci.yml` расширяется: не-placeholder `JWT_ACCESS_SECRET` ≥32
  (фиктивная константа CI), при необходимости `NODE_ENV=test` — иначе обязательный секрет
  уронит существующий e2e-job.

### D12: Пайплайны apply (черновик для tasks.md)

Разбивка на пайплайны с ревью/коммитом каждого (как фаза 3), привязка к плану §4:

1. Зависимости (spike Node 26) + env-контракт D6 + `auth.config.ts` + `.env.example`.
2. `configureApp` (D9) + query/Referer-redaction + перевод e2e + foundation-тесты.
   ⚠️ helmet/CORS/Swagger-gating добавляются в пайплайне 7 — до его завершения обвязка не
   считается production-ready; промежуточные коммиты не выкатывать.
3. `PasswordHasher` + `registerSchema`/`loginSchema` + `db-errors` + `select:false`/запросы.
4. `RefreshSessionsService` (state machine + атомарность) + unit-тесты веток.
5. Passport `JwtStrategy` + `JwtAuthGuard` + `@Public()`/`@CurrentUser()` + проверка
   сессии (`iat`) + `/health` public.
6. `AuthService` + `AuthController` (register/login/refresh/logout/me) + cookie/Origin +
   `no-store` + CAPTCHA-шов + security-логи.
7. Rate limiting (D7) + Swagger gating/Bearer + helmet/CORS (D9) + тесты headers/CORS/docs.
8. E2E auth-цикл + тесты Origin/429/refresh (grace/reuse) + финальная сборка (README,
   `.env.example`, lint/build/tsc/migration:check/validate, обновление плана/регистрации
   решений вне git).

### D13: Открытая регистрация, анти-бот и отложенное

- Регистрация открыта по умолчанию (Q1/Q16): каждый пользователь приносит свой LLM-ключ
  (BYO-key, наш ключ не расходуется), поэтому экономического стимула для ботов нет; риск —
  мусор в БД/нагрузка/CPU. `AUTH_REGISTRATION_ENABLED` (дефолт `true`) — аварийный kill
  switch: `false` → 403, существующие аккаунты работают.
- Анти-бот сейчас (Q21=A): throttle на register (D7), Argon2 как цена попытки, dummy-хэш/401.
  CAPTCHA (D8) запланирована и заложена швом; провайдер Turnstile/hCaptcha и фронтенд-виджет
  — фаза 10. Подтверждение email (double opt-in) — после MVP (нужен SMTP/почтовик, токены,
  эндпоинты, миграция состояния; заведено в post-MVP backlog).
- Альтернативы регистрации отклонены: env-флаг с `false` в prod по умолчанию (противоречит
  решению «регистрация открыта»; kill switch оставлен для аварий); «только первый
  пользователь» (гонка двух регистраций на пустой таблице требует блокировки, для e2e
  второго пользователя всё равно нужен переключатель); только сид/CLI (сложнее первый
  запуск и тесты); инвайт-код (противоречит открытой регистрации); proof-of-work
  (свой протокол и фронтенд-расчёт, оверинжининг для персонального масштаба).
- Статический block-list частых паролей (OWASP ASVS 6.2.4) осознанно отложен, но не
  потерян: заведён в post-MVP backlog; политика длины + rate limit остаются сейчас.

## Risks / Trade-offs

- **[Seq scan `users` по refresh-хэшу]** → на персональном масштабе незаметно; при росте —
  partial index отдельной миграцией; зафиксировано в design.
- **[Храним один `prev_hash`]** → повтор токена «через две ротации» не детектится как кража
  (просто 401); принято ради варианта A (одна сессия, 5 колонок).
- **[Grace 30с даёт украденному `prev` шанс получить новый токен]** → окно короткое;
  повторное использование старого токена вне grace отзывает семью; мониторинг warn-лога.
- **[Край `iat` при мгновенном отзыве Q14=B]** → старый access, выданный в ту же секунду,
  что и новый логин, принимается и действует до своего `exp` (≤ `JWT_ACCESS_TTL`, по
  умолчанию 15 мин) — не «одну секунду»; задокументировать в README/дизайне и покрыть
  тестом; logout (обнуление family_started_at) отзывает сразу.
- **[Проверка сессии + пользователя на каждом запросе = +1 запрос в БД]** → персональный
  масштаб; осознанный выбор Q4=B/Q14=B; при необходимости кэш позже.
- **[In-memory throttler]** → счётчики сбрасываются при рестарте и не общие для нескольких
  инстансов; для одного инстанса ок; Redis/второй инстанс — вне MVP; за Caddy обязателен
  `TRUST_PROXY=1` (или иное число хопов), `true` в production запрещён (D6), Caddy должен
  перезаписывать/добавлять `X-Forwarded-For`, иначе лимит бьёт по IP прокси или подменяется.
- **[Открытая регистрация + отсутствие реальной CAPTCHA в фазе 4]** → сейчас throttle +
  kill switch + Argon2 + dummy-хэш; распределённые боты возможны; CAPTCHA — запланированный
  шов на фазу 10, `AUTH_CAPTCHA_ENABLED=true` без адаптера падает на старте.
- **[Нативные/новые зависимости не проверены в рантайме]** → spike в пайплайне 1;
  `@node-rs/argon2` без install-скриптов; fallback — `bcryptjs` или встроенный
  `node:crypto.argon2` (см. D3); `allowScripts` не меняем.
- **[`passport-jwt` 4.0.1 — старый CJS-пакет]** → ESM-импорт проверен на копии (разведка
  30.12); реальный запуск — spike/пайплайн 1 и тесты; при проблеме — свой guard (B).
- **[`select:false` + `addSelect` / `migration:check`]** → проверить, что метаданные не
  меняют DDL (страж нулевой); fallback — строгий маппинг ответов без `select:false`.
- **[Prod-конфигурация CORS_ORIGINS обязательна]** → забыли → приложение не стартует с
  именем переменной (fail-fast); README фиксирует, что в prod указывается публичный
  origin (даже при same-origin).
- **[Swagger выключен в prod по умолчанию]** → документация недоступна публично; включение
  осознанное через env; ломает прежнее поведение — отмечено BREAKING в proposal.
- **[Секреты в `backend/.env`]** → локальная политика `opencode.jsonc` запрещает агенту
  править `.env`; новые ключи вписывает пользователь; в git — только `.env.example`.
- **[Origin/Referer обязателен для API-клиентов]** → браузеры шлют `Origin`; curl/Postman/
  e2e должны передавать разрешённый `Origin`/`Referer` и `Content-Type: application/json`
  на login/register — задокументировать в README и тестах.
- **[Block-list частых паролей отложен]** → политика длины 12–128 + rate limit сейчас;
  статический block-list заведён в post-MVP backlog (не потерян).
- **[Swagger при явном включении в production]** → по умолчанию выключен; если оператор
  включит `SWAGGER_ENABLED=true`, документация публична и без CSP — предупреждение в README.
- **[`TRUST_PROXY` за прокси]** → в production `true` запрещён fail-fast; допустимы `false`
  или число хопов; при числе хопов > реальной цепочки/без перезаписи XFF прокси возможна
  подмена IP — требование к Caddy в README и тест с подставным XFF.

## Migration Plan

- **Миграции БД не нужны:** колонки `users` из фазы 3 уже есть; `migration:check` должен
  остаться нулевым после `select:false`.
- **Порядок выкатки (для деплоя):** задать `JWT_ACCESS_SECRET` (≥32) и в production
  `CORS_ORIGINS` (https); при необходимости `TRUST_PROXY=1` за Caddy, `COOKIE_SECURE`
  (дефолт prod true), `SWAGGER_ENABLED=false` в prod; `AUTH_REGISTRATION_ENABLED=false`
  как аварийный выключатель; `AUTH_CAPTCHA_ENABLED=false` до фазы 10.
- **Локально:** обновить `backend/.env` (вписать `JWT_ACCESS_SECRET` и при желании
  TTL/флаги) по `.env.example`; `npm install` (новые зависимости), `migration:check`,
  unit/e2e.
- **Откат:** изменения кода обратимы (миграций и новых таблиц нет). При откате удалить
  новые маршруты/поля env; старые access-токены перестанут приниматься при смене
  `JWT_ACCESS_SECRET`; refresh-сессии останутся в колонках (при необходимости обнулить
  колонки SQL/новым входом). После отката — `migration:check` и существующие e2e зелёные.

## Реестр находок обзоров (30.12.2026)

Каждая находка получает судьбу: **в этом change** / **отдельный change** (зафиксировано в
proposal, вне scope) / **вне MVP**. Ни одна не потеряна.

| Источник / ID | Находка (кратко) | Судьба |
|---|---|---|
| OWASP HIGH-1 | Нет anti-automation и политики регистрации | **в этом change**: throttle (D7), `AUTH_REGISTRATION_ENABLED`, CAPTCHA-шов (D8) |
| OWASP HIGH-2 | JWT-секрет, алгоритм, claims не зафиксированы | **в этом change**: D2 (обязательный secret ≥32, pinned HS256, `iss`/`aud`, payload `sub`/`typ`) |
| OWASP MED-1 | Параметры хэширования/bcrypt-ловушки | **в этом change**: D3 (Argon2id m=19456/t=2/p=1, лимит пароля, `PasswordHasher`) |
| OWASP MED-2 | Протокол refresh не формализован/гонки | **в этом change**: D4 (state machine, FOR UPDATE, clamp, reuse только prev) |
| OWASP MED-3 | Cookie-флаги и CSRF не зафиксированы | **в этом change**: D5 (атрибуты, clearCookie, Origin/Referer/Sec-Fetch-Site) |
| OWASP MED-4 | User enumeration и timing | **в этом change**: D3/D10 (единый 401, dummy-хэш, 409 trade-off записан) |
| OWASP MED-5 | Swagger открыт в любом окружении | **в этом change**: D9 (`SWAGGER_ENABLED`, prod false) |
| OWASP MED-6 | Helmet не установлен | **в этом change**: D9 (helmet 9, CSP off API, HSTS prod) |
| OWASP MED-7 | Отзыв access при logout не определён | **в этом change**: D2/Q14=B (проверка активной сессии + `iat`; 1с край записан) |
| OWASP LOW-1 | Обработка 23505 по констрейнту | **в этом change**: D1/D10 (`isUniqueViolation`) |
| OWASP LOW-2 | Security-логирование | **в этом change**: D10 (события без секретов) |
| OWASP LOW-3 | Refresh только в cookie, `no-store`, не в URL | **в этом change**: D5/D10 (ответ `{accessToken}`, `Cache-Control: no-store`) |
| OWASP LOW-4 | CORS/trust proxy для деплоя | **в этом change**: D5/D6/D7 (`CORS_ORIGINS`, `TRUST_PROXY`) |
| OWASP LOW-5 | Supply chain нативных зависимостей | **в этом change**: D9/пайплайн 1 (версии, без install-скриптов, spike; тест-параметры не ослабляют прод) |
| OWASP LOW-6 | Guard по умолчанию | **в этом change**: D2 (глобальный `APP_GUARD` + `@Public()`) |
| OWASP LOW-7 | MFA, breach-check, смена пароля, `__Host-`, multi-device | **вне MVP** (зафиксировано; `__Host-` — возможный апгрейд) |
| CR M1 | Нет автотестов схемы/каскадов и CI revert→run | **отдельный change** (в proposal вне scope) |
| CR M2 | Bootstrap `main.ts` продублирован в тестах | **в этом change**: D9 (`configureApp`) |
| CR m1 | Query утекает в 404-message и pino | **в этом change**: D9 (query-redaction + тесты) |
| CR m2 | `/health` без таймаута запроса | **отдельный change** |
| CR m3 | Нет graceful shutdown | **отдельный change** |
| CR m4 | `createUserSchema` с `passwordHash` можно повесить на HTTP | **в этом change**: D3 (`registerSchema`/`loginSchema`, `createUserSchema` — сервисная) |
| CR m5 | Два разбора env (`data-source.ts` ↔ `env.schema.ts`) | **отдельный change** |
| CR n1 | `uuidExtension` только в CLI-DataSource | **отдельный change** (комментарий/паритет) |
| CR n2 | README-опечатки/противоречие JSON-логов | **отдельный change** |
| CR n3 | `allowScripts`-страж только на PR; `pino-pretty` в devDeps | **отдельный change** |
| CR фазы 3: env-дубль | `data-source.ts` дублирует env/опции | **отдельный change** (тот же m5) |
| CR фазы 3: посторонние отсылки | Посторонние отсылки в git-файлах | **отдельный change** (нейтрализация git-файлов) |
| CR фазы 3: D13 | «`user_id` во всех доменных таблицах» vs join-таблицы | **отдельный change** (формулировка D13/спеки) |
| CR фазы 3: нормализация | Спека сильнее реализации (D4 app-layer) | **отдельный change** (уточнение формулировки спеки) |
| CR фазы 3: ниты | Форматирование миграций, `timestamptz` vs `TIMESTAMP WITH TIME ZONE`, схема в `DROP INDEX` | **отдельный change** (гигиена) |
| Verify фазы 3: warning | Сценарии БД не закреплены автотестами | **отдельный change** (M1) |
| Verify фазы 3: note | Нормализация только в Zod; отзыв refresh — фаза 4 | **в этом change** (D3/D4) / **отдельный change** (текст спеки) |
| CR/verify: `migration:check` и `DESC` | Порядок колонок индекса `DESC` не выражается метаданными TypeORM 1.1.3; задокументировано, дрейфа нет | **без действия** (документировано в 3.3/3.7) |
| Arch F1 | Гард глобальный vs точечный | **в этом change**: D2 (глобальный `APP_GUARD` + `@Public()`) |
| Arch F2 | Шов refresh (порт+адаптер vs сервис) | **в этом change**: D4 (`RefreshSessionsService`, Q22=B) |
| Arch F3 | `PasswordHasher`, хэшер, passport vs guard, payload, env | **в этом change**: D2/D3/D6 (`@node-rs/argon2`, Passport A) |
| Arch F4 | `AuthModule` без `UsersModule`, без обобщённого scoped repo, error mapper, `select:false` | **в этом change**: D1/D3 |
| Arch F5 | Общий `configureApp` | **в этом change**: D9 |
| Arch observations | Нет индекса refresh-хэша; публичные поля `User`; `updated_at` только ORM; Swagger вне guard; forFeature | **в этом change** (select:false, `now()` при raw update, SWAGGER_ENABLED, forFeature) / **вне scope** (индекс — будущее) |
| Arch deferred | `UsersModule`, профиль/смена пароля, email-верификация, RLS, scoped repo, multi-device, CSRF-токен, single-flight фронта | **вне MVP/следующие фазы** (email-верификация — post-MVP backlog; single-flight — фаза 11.4 по B1) |
| Deps research | Версии/ESM/install-скрипты/ Node crypto.argon2 | **в этом change**: D9/пайплайн 1 (spike); факты 30.12 зафиксированы |

### Повторное ревью артефактов (30.12.2026)

Три независимых ревью change (качество спеков, OWASP-ревью, аудит трассируемости);
все находки закрыты в артефактах до коммита, кроме осознанно отложенной.

| Источник / находка | Судьба |
|---|---|
| Security MED: CSRF на login/register + urlencoded-парсер Nest | **исправлено**: Origin-check на все 4 POST + JSON-only/415 (D5, спеки auth/foundation, tasks 6.2/8.1) |
| Security MED: `TRUST_PROXY` (true/false в prod) | **исправлено**: prod запрещает `true`, допустимы `false`/число хопов; fail-fast, тест XFF (D5/D6, спека, tasks 1.2/1.3/7.1/7.4) |
| Security LOW: `typ:'access'` не проверялся | **исправлено**: проверка `typ`/claims в `validate` (D2, спека, tasks 5.1) |
| Security LOW: `Max-Age` не клампился абсолютным потолком | **исправлено**: `Max-Age = min(sliding, absolute - now)` (D5, спека, tasks 6.2) |
| Security LOW: prod-правила env/секреты (`COOKIE_SECURE=false`, слабый JWT secret, captcha secret min1) | **исправлено**: prod-правила и минимумы в D6/спеке, placeholder отклоняется, тесты (tasks 1.2/1.3) |
| Security LOW: `logout` без rate-limit | **исправлено**: logout 60/5мин (D7, спека, tasks 7.1) |
| Security LOW: нет block-list частых паролей | **отложено осознанно**: запись в post-MVP backlog (D3/D13), не потеряно |
| Security LOW: логи register/429, `Referer` в pino | **исправлено**: события register/429, очистка query из Referer (D9/D10, спеки, tasks 2.2/6.4/7.1) |
| Security LOW: CSP off / Swagger prod | **исправлено**: спека проверяемо требует отсутствие CSP у JSON-API и HTML 200 Swagger dev; предупреждение в README про прод-включение (D9, foundation spec, tasks 7.3/7.4) |
| Security LOW: активная сессия не проверяла срок refresh | **исправлено**: `refresh_expires_at > now` в `validate` (D2, спека, tasks 5.1) |
| Spec BLOCKER: политика пароля не разделяла регистрацию и вход | **исправлено**: спек `auth` — регистрация 12–128, вход 1–128, короткий неверный на входе → 401 |
| Spec BLOCKER: «ошибки refresh → 401» конфликтовало с 403/429 | **исправлено**: сужено до ошибок refresh-токена/сессии, точный текст 401; Origin 403/throttle 429 отдельно (спека, D4/D10) |
| Spec MAJOR: env-контракт, точные JSON-ответы, значения claims, Origin-сценарии | **исправлено**: требования «Конфигурация…» в спеке auth, `accessToken`/форма ответов, `typ/iss/aud`, `GIVEN` разрешённого Origin, logout с чужим Origin → 403 |
| Spec MINOR/NIT (15+1): CORS credentials/методы/заголовки, HSTS вне prod, CSP, email max254, CAPTCHA сценарии/текст, точные тексты 409/400, absolute cap, атомарность, незнакомый токен без очистки cookie, throttle считает все запросы, события логов, `no-store` на ошибках, убрать имена колонок и т.п. | **исправлено** в спеках auth/foundation, D2–D11, tasks |
| Traceability MAJOR: `/auth/me` отдавал `userId` vs `id` | **исправлено**: явный маппинг `userId → id` в D2/D10, спеке и тестах 6.2/8.2 |
| Traceability MINOR/NIT: `@Public()` на auth-эндпоинтах, `no-store`/`addSelect` в задачах, владелец reuse-лога, имя `NoopRegistrationBotCheck`, Workflow follow-up про отдельный change, нейтрализация формулировок, неравенство `now < expires_at` в заметках, n1/n3 в proposal, точечные проверки | **исправлено** в tasks/design/proposal; заметки проекта синхронизированы |
| Контрольное ревью №2 — спеки (7 minor/7 nit): `TRUST_PROXY` формулировка, текст 415/charset, scope ошибок refresh, `GIVEN` источника, CAPTCHA пустой токен/нормативность, `passwordHash`, слабый секрет, CORS-заголовки, CSP/Swagger сценарий, 129-символьный пароль, `Max-Age` GIVEN, `D5→D1`, сценарии login.ok/register.failed/register-лимита | **исправлено** в спеках auth/foundation, design, tasks; `## Purpose` в дельту foundation не добавляется (OpenSpec: для существующей capability запрещено) |
| Контрольное ревью №2 — трассируемость (3 minor/5 nit): 429/отказы guard в спеке, `GIVEN` источника, `AuthPrincipal.createdAt` в заметках, placeholder-валидация независимо от окружения, `addSelect` в 6.1, «журнальные» → посторонние, ярлык плана 4.2 | **исправлено** в спеках/design/tasks и заметках |
| Контрольное ревью №2 — OWASP (1 medium/6 low): `req.query`/`params` в pino, 404 `/api` message без query, env e2e-job CI, честный край `iat` (до `exp`), логи 429/отказов guard/Origin, порядок throttle→Origin/JSON, правило слабого секрета | **исправлено** в спеках/design/tasks; CI env — в задаче 1.4/8.3 |

## Open Questions

- Провайдер CAPTCHA (Cloudflare Turnstile vs hCaptcha) и фронтенд-виджет — решается в
  фазе 10; шов D8/env-контракт от выбора не зависят.
- Частичный индекс на `refresh_token_hash`/`refresh_token_prev_hash` — при росте числа
  пользователей (вне MVP; на персональном масштабе seq scan приемлем).
- Точные опции `@node-rs/argon2`, `helmet` 9, `@nestjs/throttler` 6, `passport`/`passport-jwt`
  и TypeORM `select:false`/`addSelect` — сверить при apply (spike пайплайна 1);
  зафиксированные параметры/поведение от этого не меняются.
