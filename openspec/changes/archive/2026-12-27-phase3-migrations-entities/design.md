# Design

## Context

См. proposal.md — Why. Текущее состояние: `backend/src/` содержит config/common/health,
доменных сущностей нет; TypeORM 1.1.3 подключён (`synchronize:false`, `autoLoadEntities`),
БД — PostgreSQL 17 + pgvector (контейнер `pkb-db-1`). Стек ESM (`"type":"module"`),
Node 26.13.1, сборка `nest build`. Решения схемы приняты в explore-серии 08–11.12
(`SCRATCHPAD.md` «Решения»); требования — в `specs/domain-model/spec.md`. Этот документ
фиксирует технические выборы (как), не дублируя требования (что).

## Goals / Non-Goals

**Goals:**
- Единые конвенции схемы для всех таблиц фазы (id, время, имена, FK, индексы).
- Надёжное исполнение CLI миграций на ESM/Node 26 без хрупких загрузчиков.
- Точный контроль DDL join-таблиц (составной PK, CHECK, индексы в обе стороны).
- Обратимость каждой миграции; проверяемость на живой БД.

**Non-Goals:**
- Embedding/FTS-колонки и поиск (фаза 8); auth-логика, ротация/reuse/grace и TTL (фаза 4).
- CRUD-сервисы и scoped-репозитории (фазы 5–7) — здесь только схема.
- Multi-device refresh (post-MVP backlog); RLS и DB-hardening ownership (отложены).
- Лишние поля «на будущее» (YAGNI): display_name/role/is_verified/soft-delete у users;
  иерархия/цвет у tags; source_url/provenance у notes — не добавляем, колонка = дешёвая
  миграция при реальной потребности. Дубликаты title заметок разрешены (идентификатор — id).

## Decisions

### D1: Идентификаторы — uuid v4
Все таблицы: `id uuid` PK, default `gen_random_uuid()` (встроен в PG с 13; наличие в образе
сверить при apply). Альтернативы: bigserial — перечислим (утечка количества) и коллизии при
слиянии инстансов; uuidv7 — локальность индекса, но выигрыш нулевой при персональном масштабе,
генератор в PG17 не проверен. Выбор: не перечислим, merge-safe, цена невидима.

### D2: Время — timestamptz
`created_at`/`updated_at` — `timestamptz` default `now()`; `updated_at` авто-обновление
(механизм TypeORM, напр. `@UpdateDateColumn`, сверить при apply). Альтернатива: `timestamp`
без зоны — неоднозначно при деплое (C-2 deployment-ready). Выбор: момент времени с зоной.
Исключение: `tags` — только `created_at` (rename в MVP нет, `updated_at` не нужен;
появится rename — добавится миграцией).

### D3: Типы и лимиты колонок
`email varchar(254)` (лимит RFC 5321), `title varchar(300)`, `tag.name varchar(50)`
(лимиты продуктовые, зеркалить в Zod), `password_hash text` (алгоритм — фаза 4, колонка
не зависит от него), `content text` (markdown, практически без лимита). Альтернатива:
`text` везде — без DB-лимита. Выбор: varchar документирует контракт + бесплатный CHECK.

### D4: Нормализация — вариант A (app-layer)
`email` и `tag.name`: trim + lowercase в Zod на границе записи; обычный UNIQUE.
Альтернативы B/C: expression index `lower(...)` / citext — гарантия регистра на уровне БД,
но усложняют запросы (B) или добавляют расширение (C). Выбор: A — единственный путь записи
на MVP; B/C — записанный апгрейд-путь при появлении seed/импорта (дешёвая миграция).

### D5: Уникальность — constraint БД
UNIQUE(email), UNIQUE(user_id, name) у tags, PK-пары у join. Не SELECT-перед-INSERT
(гонка двух параллельных вставок); сервис ловит `unique_violation 23505` → человеческая
ошибка (фазы 4/6). Constraint — единственный настоящий турникет.

### D6: FK и каскады — ON DELETE CASCADE
Все FK CASCADE: users→notes/tags, notes→note_tags/note_links, tags→note_tags,
note_links обе FK→notes. Альтернатива: RESTRICT (блокировать удаление родителя). Выбор:
персоналка — удаление владельца сносит его мир; БД гарантирует зачистку (ручная очистка
связей в сервисах не нужна, план 5.8/6.2 упрощается).

### D7: Join-таблицы — составной PK без суррогатного id
`note_tags` PK(note_id, tag_id), без created_at. `note_links` PK(source_note_id,
target_note_id) + created_at + CHECK(source<>target). Альтернатива: суррогатный uuid id
+ UNIQUE (буквально по плану 7.6 `:linkId`) — лишний столбец у чистой join-таблицы.
Выбор: составной PK (конвенция); 📌 план 7.6 `:linkId`→`:targetNoteId` — ripple при explore фазы 7.

### D8: Индексы
- notes: составной `(user_id, created_at DESC, id DESC)` — scoped-список + сортировка +
  offset/keyset (id — tiebreaker). Отдельный индекс на user_id избыточен (левый префикс).
- tags: UNIQUE(user_id, name) сам является индексом (ownership + алфавитный порядок).
- note_tags: PK(note_id, tag_id) + доп. `(tag_id, note_id)` — «заметки с тегом».
- note_links: PK(source, target) + доп. `(target_note_id, source_note_id)` — backlinks.
Postgres НЕ индексирует FK автоматически; join читается с обеих сторон → индексы в обе стороны.

### D9: Исполнение CLI миграций — compile-to-JS
`nest build` (tsc, emitDecoratorMetadata) → `typeorm -d dist/data-source.js` (чистый ESM JS).
Заземлено: `ImportUtils.js:32–43` — для `.js` при `type:module` CLI делает нативный
`import()`, loader не нужен; `.ts` ESM нативно не импортируется (декораторы). Альтернативы:
`typeorm-ts-node-esm` (`--loader ts-node/esm`; ts-node не установлен, `--loader` устарел на
Node 26, issues #10537/#11090); tsx (esbuild не эмитит emitDecoratorMetadata — design:type
для колонок/связей); Node native type-strip (декораторы не поддерж.). Выбор: обойдены и
хрупкость loader, и metadata-gap; проект уже собирается.

### D10: Содержимое миграций — ручное
`migration:create` → пустой файл → свой SQL up/down. Альтернатива: `migration:generate`
(diff entities↔БД) — чёрный ящик, может не воспроизвести составной PK/CHECK/reverse-индексы
join-таблиц. Выбор: learning (§6) + точный контроль. generate не выбрасываем: через
compile-to-JS работает; опц. `generate --check` в CI как drift-страж (exit 1 при расхождении).

### D11: data-source.ts — standalone
Самостоятельный файл вне Nest: env через dotenv/plain-опции (НЕ ConfigService — CLI вне
Nest-контекста); экспорт ровно одного DataSource (loadDataSource требует); entities/migrations
globs → `dist`; tsconfig `emitDecoratorMetadata`+`experimentalDecorators` (сверить).
Альтернатива: переиспользовать `database.config.ts` — завязан на ConfigService, нельзя.

### D12: refresh-хранилище — вариант A (колонки users)
Одна активная сессия: хэш текущего токена, хэш предыдущего (grace), sliding expires_at,
старт семьи (абсолютный потолок), момент ротации; отзыв = обнуление. Хэш, не сырой токен.
Альтернатива B: таблица `refresh_tokens` (multi-device) — post-MVP backlog. Шов: хранение
refresh изолируется в одном модуле (фаза 4), переход A→B не трогает остальную auth-логику.
Точный DDL — при apply 3.2; TTL/sliding/потолок — фаза 4.

### D13: Ownership — B2 service-layer
`user_id` во всех доменных таблицах; владелец ставит сервер; скоуп во всех запросах;
cross-entity (тег→заметка, source→target) — обе стороны scoped-lookup. DB-hardening
(составные FK с user_id) и RLS отложены (оверинжиниринг для персоналки). Реализация
scoped-репозиториев — фазы 5–7; здесь только наличие user_id и каскады.

## Risks / Trade-offs

- [ESM CLI на Node 26 не проверен end-to-end] → spike в 3.1 (build → migration:show/run на
  dist); compile-to-JS подтверждён исходником ImportUtils, но живой прогон обязателен.
- [Ручные миграции ↔ entity drift] → ревью SQL + опц. `generate --check` в CI; рассинхрон ловится.
- [gen_random_uuid / citext наличие в образе] → сверить при apply (gen_random_uuid встроен с PG13).
- [TypeORM @JoinTable не воспроизводит составной PK/CHECK/reverse-index] → join как явная
  entity / ручная миграция; точный механизм сверить при apply 3.5/3.6.
- [varchar лимиты title/tag продуктовые] → зеркалить в Zod; смена лимита = миграция.
- [refresh вариант A — одна сессия] → multi-device post-MVP; шов-модуль (фаза 4) снижает цену A→B.

## Migration Plan

1. Дамп перед миграциями обязателен (план 1.4).
2. Spike 3.1: data-source + минимальная entity → build → `migration:show`/`run` на dist (Node 26).
3. Миграции по пайплайнам: users (3.2) → notes (3.3) → tags (3.4) → note_tags (3.5) →
   note_links (3.6); каждая up/down, проверка на живой БД (constraints/каскады/индексы).
4. 3.7: revert-прогон всех миграций, дамп→restore, уборка `phase1_probe` (vector не трогать),
   ERD vs живая БД, README, CI зелёный.
5. CI e2e: `migration:run` на чистой БД (future-пометка D6 архива supply-chain-ci).
- Rollback: `migration:revert` (down каждой миграции); аварийно — дамп/restore (план 1.4).

## Open Questions

- Точные имена/типы refresh-колонок (каркас решён в D12) — уточняются при apply 3.2 / фазе 4,
  подход и спеку не меняют.
- Механизм TypeORM для join-таблиц (явная entity vs кастомизация @JoinTable) — сверить при
  apply 3.5/3.6; подход ручных миграций не меняется.
- ~~dotenv vs plain-чтение env для data-source — деталь 3.1.~~ **Закрыт при apply 3.1:**
  plain + нативный `process.loadEnvFile` (не перезаписывает переменные окружения CI,
  отсутствует файл → guard; dotenv не добавляем — он только транзитивная зависимость).
- Конкретные TTL/sliding/абсолютный потолок refresh — параметры фазы 4 (не закрыт здесь).
- Находка apply 3.1 (гейт-спайк): `@PrimaryGeneratedColumn('uuid')` без опции эмитит
  `uuid_generate_v4()` (расширение uuid-ossp), вопреки D1; в `data-source.ts` стоит
  `uuidExtension: 'pgcrypto'` → `gen_random_uuid()` (PostgresDriver.js:1311–1315).
  Скрипты `migration:*` и drift-страж покрыты; учитывать при 3.2+ (entity-метаданные
  должны совпадать с ручной миграцией, иначе `migration:check` краснеет).
