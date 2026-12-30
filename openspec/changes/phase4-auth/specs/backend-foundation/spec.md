# Spec Delta

## MODIFIED Requirements

### Requirement: Редактирование чувствительных данных в логах

Система SHALL NOT писать учётные данные и секреты в логи: заголовки `Authorization`, `Cookie`
запроса и `Set-Cookie` ответа MUST редактироваться перед записью; query-строка URL (включая
поля `url` и `query`, а также `params`) и query-строка в `Referer` MUST NOT попадать в
request-логи. Прикладные логи MUST NOT содержать пароли и токены в явном виде; несекретные
заголовки сохраняются для отладки.

#### Scenario: Запрос с токеном в заголовке

- **WHEN** приложение логирует запрос, содержащий заголовок `Authorization`
- **THEN** значение этого заголовка в записи лога отредактировано и не содержит токен

#### Scenario: Ответ, устанавливающий cookie

- **WHEN** приложение логирует ответ с заголовком `Set-Cookie`
- **THEN** значение `Set-Cookie` в записи лога отредактировано

#### Scenario: Несекретные заголовки сохраняются

- **WHEN** приложение логирует запрос с заголовками `User-Agent` и `Content-Type`
- **THEN** эти заголовки остаются в записи лога в исходном виде

#### Scenario: Секрет в query-строке не попадает в лог

- **WHEN** приложение логирует запрос к `/api/anything?token=secret-value` (в т.ч. через реальный Express + pino-http)
- **THEN** вся запись лога (поля `url`, `query`, `params` и строка целиком) не содержит `secret-value`

#### Scenario: Query в Referer не попадает в лог

- **WHEN** приложение логирует запрос с `Referer: https://app.example/page?token=secret-value`
- **THEN** в записи лога `Referer` не содержит `secret-value` (остаётся origin/путь без query)

### Requirement: Единый формат ошибок

Любой ответ об ошибке SHALL иметь единый формат: код состояния, сообщение, отметка времени
и путь запроса. Неизвестные ошибки MUST возвращаться как 500 без внутренних подробностей
(стек-трейсы, тексты запросов к базе). Поле `path` MUST содержать путь без query-строки, а
сообщение ошибки маршрутизации (например, 404) MUST NOT включать query-строку.

#### Scenario: Известная ошибка

- **WHEN** запрос обращается к несуществующему ресурсу
- **THEN** ответ имеет код 404 и единый формат ошибки

#### Scenario: Неизвестная ошибка

- **WHEN** при обработке запроса возникает необработанное исключение
- **THEN** ответ имеет код 500 и единый формат ошибки
- **AND** внутренние подробности MUST NOT попадать в ответ клиенту

#### Scenario: 404 с query-строкой не раскрывает её

- **WHEN** запрошен несуществующий путь `/nope?token=secret-value`
- **THEN** ответ имеет код 404 в едином формате, его `path` и `message` не содержат query/`secret-value`

#### Scenario: 404 внутри /api тоже без query в message

- **WHEN** запрошен `/api/nope?token=secret-value`, `/api/auth/nope?token=secret-value` или неверный метод на `/health?token=secret-value`
- **THEN** ответ имеет код 404, его `path` и `message` не содержат query/`secret-value`

### Requirement: OpenAPI-документация

Приложение SHALL отдавать интерактивную документацию по адресу `/api/docs` и машиночитаемую
OpenAPI-спеку по адресу `/api-json`, когда документация включена (по умолчанию включена в
development/test и выключена в production; управляется `SWAGGER_ENABLED`). При выключенной
документации эти маршруты MUST NOT регистрироваться. Спека SHALL отражать объявленные
маршруты, схемы входных данных и схему аутентификации Bearer.

#### Scenario: Интерактивная документация

- **GIVEN** документация включена
- **WHEN** запрошен `GET /api/docs`
- **THEN** возвращается HTML-страница интерактивной документации API

#### Scenario: Машиночитаемая спека

- **GIVEN** документация включена
- **WHEN** запрошен `GET /api-json`
- **THEN** возвращается валидный OpenAPI-документ в формате JSON

#### Scenario: Схемы входных данных в спеке

- **GIVEN** документация включена и в приложении объявлен эндпоинт со схемой входных данных
- **WHEN** запрашивается `GET /api-json`
- **THEN** сгенерированная спека содержит эту схему

#### Scenario: Схема аутентификации Bearer

- **GIVEN** документация включена
- **WHEN** запрашивается `GET /api-json`
- **THEN** спека содержит security-схему Bearer и защищённые маршруты ссылаются на неё

#### Scenario: Документация выключена

- **GIVEN** документация выключена конфигурацией (в том числе production по умолчанию)
- **WHEN** запрошены `GET /api/docs` или `GET /api-json`
- **THEN** маршруты не зарегистрированы и ответ имеет код 404

## ADDED Requirements

### Requirement: Заголовки безопасности HTTP

Ответы приложения SHALL содержать базовые защитные HTTP-заголовки: `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`. В production MUST добавляться
`Strict-Transport-Security` (HSTS), а вне production HSTS MUST NOT отправляться. Для
JSON-API заголовок `Content-Security-Policy` MUST NOT отправляться (CSP отключён); страница
Swagger UI в development MUST отвечать HTML 200.

#### Scenario: Базовые заголовки на ответе API

- **WHEN** запрошен любой маршрут API
- **THEN** ответ содержит `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` и `Referrer-Policy: no-referrer`

#### Scenario: HSTS только в production

- **GIVEN** приложение запущено с `NODE_ENV=production`
- **WHEN** запрошен маршрут API
- **THEN** ответ содержит `Strict-Transport-Security`

#### Scenario: Вне production HSTS отсутствует

- **GIVEN** `NODE_ENV=development`
- **WHEN** запрошен маршрут API
- **THEN** ответ не содержит `Strict-Transport-Security`

#### Scenario: JSON-API без CSP

- **WHEN** запрошен JSON-эндпоинт API
- **THEN** ответ не содержит `Content-Security-Policy`

#### Scenario: Swagger UI доступен в development

- **GIVEN** development-окружение и включённая документация
- **WHEN** запрошен `GET /api/docs`
- **THEN** ответ имеет код 200 и HTML-содержимое Swagger UI

### Requirement: CORS: allowlist origin и credentials

Приложение SHALL разрешать CORS только для точных origin'ов из `CORS_ORIGINS`
(comma-separated; без путей, `*`, `null`), dev/test default `http://localhost:5173`.
В production список обязателен и только `https://`, иначе запуск прерывается. Разрешённый
origin получает точный `Access-Control-Allow-Origin` и `Access-Control-Allow-Credentials: true`
с `Vary: Origin`; недоверенный — без `Access-Control-Allow-*`.

#### Scenario: Разрешённый origin получает CORS-заголовки

- **GIVEN** `Origin` точно входит в `CORS_ORIGINS`
- **WHEN** браузер выполняет запрос к API с этим `Origin`
- **THEN** ответ содержит `Access-Control-Allow-Origin` с этим origin, `Access-Control-Allow-Credentials: true` и `Vary: Origin`

#### Scenario: Недоверенный origin не получает CORS-разрешения

- **GIVEN** `Origin` не входит в `CORS_ORIGINS`
- **WHEN** выполняется запрос к API с этим `Origin`
- **THEN** ответ не содержит `Access-Control-Allow-Origin` и `Access-Control-Allow-Credentials` (`Vary: Origin` допустим)

#### Scenario: Обязательный HTTPS-список в production

- **GIVEN** `NODE_ENV=production` и `CORS_ORIGINS` пуст или содержит не-`https://` origin
- **WHEN** приложение запускается
- **THEN** запуск прерывается до открытия порта с сообщением, указывающим `CORS_ORIGINS`

### Requirement: CORS: методы, заголовки и preflight

CORS-ответы SHALL разрешать только необходимые методы (`GET, POST, PATCH, PUT, DELETE,
OPTIONS`) и заголовки (`Content-Type, Authorization`) без `*`. Preflight `OPTIONS` MUST
обрабатываться CORS-слоем без сессии и без access-токена и не выполнять действия.

#### Scenario: Preflight без токена

- **WHEN** браузер отправляет `OPTIONS`-preflight от разрешённого origin на защищённый маршрут
- **THEN** preflight обрабатывается без требования access-токена

#### Scenario: Разрешённые методы и заголовки

- **WHEN** браузер выполняет preflight от разрешённого origin
- **THEN** ответ перечисляет только разрешённые методы и заголовки без `*`
