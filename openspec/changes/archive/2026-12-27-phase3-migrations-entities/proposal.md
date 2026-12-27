# Proposal

## Why

Фаза 3 плана `.docs/dev-plan-phases.md`: приложению нужна постоянная схема данных —
пользователи, заметки, теги и связи, — которой сейчас нет (в `backend/src/` только
config/common/health). Без управляемых миграций и доменных таблиц нельзя строить CRUD
заметок (фаза 5), теги (6), связи (7) и поиск (8). Решения по схеме приняты в explore-серии
08–11.12 (`SCRATCHPAD.md` «Решения»); этот change фиксирует их в спеке и реализует.

## What Changes

- Новая capability `domain-model`: процесс управляемых миграций + 5 доменных таблиц.
- Инфраструктура миграций (пайплайн 3.1): standalone `data-source.ts` (вне Nest-контекста),
  скрипты `migration:*` в манифесте, исполнение CLI через **compile-to-JS**
  (`nest build` → `typeorm -d dist/data-source.js`); содержимое миграций пишется руками
  (up/down, обратимость); spike end-to-end на Node 26; `migration:run` в CI e2e на чистой БД.
- Таблицы с миграциями и проверками на живой БД: `users` (3.2, включая refresh-колонки
  варианта A — одна сессия), `notes` (3.3), `tags` (3.4), `note_tags` (3.5), `note_links` (3.6).
- Конвенции схемы: uuid v4 PK (`gen_random_uuid()`), `timestamptz`, snake_case plural,
  FK `ON DELETE CASCADE`, составные PK join-таблиц без суррогатного id, индексы в обе стороны,
  ownership по B2 (user_id, владелец ставит сервер, скоуп во всех запросах).
- Финальная сборка (3.7): ERD vs живая БД, revert-прогон, дамп/restore, уборка `phase1_probe`,
  README, CI зелёный.
- Каждый пайплайн 3.1–3.7 — отдельная задача с требованием в спеке; apply по пайплайнам
  в новых сессиях (как фаза 2).
- **Вне scope:** embedding/FTS-колонки (фаза 8), auth-логика и TTL refresh (фаза 4),
  CRUD-сервисы (5–7); multi-device refresh — post-MVP (`.docs/post-mvp-backlog.md`).

## Capabilities

### New Capabilities

- `domain-model`: схема доменных данных PKB (таблицы `users`/`notes`/`tags`/`note_tags`/
  `note_links` — поля, constraints, индексы, связи и каскады, ownership) и процесс
  управляемых миграций (создание/применение/откат, исполнение на чистой БД, обратимость).
  Дополняет требование `backend-foundation` «схема меняется только управляемыми миграциями»,
  предоставляя сам механизм.

### Modified Capabilities

(нет — требования существующих спек не меняются. `migration:run` в CI e2e — деталь
подготовки чистой БД в рамках существующего требования `delivery-pipeline` «сквозные
проверки на живой базе», не spec-level изменение; `backend-foundation` «неизменность схемы
при работе приложения» остаётся как есть.)

## Impact

- **Код:** `backend/src/` — entity (users/notes/tags + join-таблицы), `data-source.ts`,
  каталог миграций; `package.json` — скрипты `migration:*`; `tsconfig` —
  `emitDecoratorMetadata`/`experimentalDecorators` (сверить); `backend/README.md` — раздел
  про миграции.
- **CI:** `.github/workflows/ci.yml` job `e2e` — `migration:run` на чистой БД
  (future-пометка D6 архива `supply-chain-ci`).
- **Зависимости:** новых runtime не требуется; ts-node/tsx НЕ добавляем (compile-to-JS);
  чтение env для standalone data-source (dotenv или plain — решить в design).
- **БД:** схема создаётся миграциями; артефакт фазы 1 `phase1_probe` убирается в 3.7;
  расширение `vector` не трогаем (нужно фазе 8). Дамп перед миграциями обязателен (план 1.4).
- **План:** раздел «Фаза 3» переписан 11.12; ripple-правки соседних фаз вносятся при их
  explore (процесс 11.12), не здесь.
