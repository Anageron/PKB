# Tasks

Пайплайны apply: каждая группа 1–7 (= пайплайны 3.1–3.7 плана) — отдельный apply-запуск
в НОВОЙ сессии со своим ревью и коммитом (как фаза 2). Решения — design.md (D1–D13);
требования — specs/domain-model/spec.md. Дамп перед миграциями обязателен (план 1.4).
Каждая группа закрывает свой урок §9 и коммит; финальная группа — только интеграция.

## 1. Инфраструктура миграций (пайплайн 3.1)

- [x] 1.1 Создать standalone `data-source.ts` (вне Nest, env dotenv/plain, экспорт одного DataSource, globs→dist); сверить tsconfig `emitDecoratorMetadata`+`experimentalDecorators`. Верификация: build проходит, файл экспортирует ровно один DataSource.
- [x] 1.2 Скрипты `migration:create/generate/run/revert/show` в package.json (build + `typeorm -d dist/data-source.js`). Верификация: `npm run migration:show` отрабатывает на dist.
- [x] 1.3 Spike end-to-end на Node 26: минимальная entity → build → `migration:show`/`run` на dist (подтверждение D9 compile-to-JS). Верификация: миграция применяется к живой БД; при сбое — разбор fallback до продолжения.
- [x] 1.4 Конвенция именования миграций (timestamp-name) + каталог. Верификация: `migration:create` создаёт файл по конвенции.
- [x] 1.5 CI e2e: `migration:run` на чистой БД в `ci.yml` (+ опц. `generate --check` drift-страж). Верификация: прогон CI e2e применяет миграции на чистой БД, job зелёный.
- [x] 1.6 README: раздел про миграции (команды, compile-to-JS, дамп). Верификация: документированные команды отрабатывают как написано.
- [x] 1.7 Урок §9 в `.docs/learning/03-…` (почему compile-to-JS, decorator metadata, loader-хрупкость), ревью диффов, коммит пайплайна (conventional).

## 2. User (пайплайн 3.2)

- [x] 2.1 Entity `users` по D1–D3/D12 (id uuid, email varchar(254), password_hash text, refresh-колонки варианта A, created_at/updated_at timestamptz). Верификация: build проходит, entity отражает design.
- [x] 2.2 Zod-схема `users` (строгая; email trim+lower по D4). Верификация: unit-тест — неизвестные поля отклоняются, email нормализуется.
- [x] 2.3 Ручная миграция `users` (up/down: UNIQUE email, NOT NULL, refresh-колонки). Верификация: `migration:run` создаёт таблицу; SQL up/down отревьюен.
- [x] 2.4 Проверки на живой БД: дубликат email отклоняется (23505); вариант регистра после нормализации коллизит; запись без email/password_hash отклоняется; refresh-состояние пишется/читается. Верификация: SQL/TypeORM-прогоны сценариев спеки.
- [x] 2.5 Урок §9 (constraint-турникет, гонка/23505, нормализация A vs B/C), ревью, коммит пайплайна.

## 3. Note (пайплайн 3.3)

- [ ] 3.1 Entity `notes` (id uuid, user_id FK CASCADE, title varchar(300) NOT NULL, content text NULL, timestamps; индекс `(user_id, created_at DESC, id DESC)` по D8). Верификация: build, entity+индекс отражают design.
- [ ] 3.2 Zod-схема `notes` (строгая; title trim+min(1), content опциональный). Верификация: unit-тест валидации.
- [ ] 3.3 Ручная миграция `notes` (up/down: FK→users CASCADE, индекс). Верификация: `migration:run`; FK и индекс присутствуют в БД.
- [ ] 3.4 Проверки на живой БД: вставка без владельца/заголовка отклоняется; content NULL допустим; удаление пользователя каскадно удаляет заметки; индекс в плане запроса списка (EXPLAIN). Верификация: SQL-прогоны сценариев спеки.
- [ ] 3.5 Урок §9 (FK не индексируется сам, составной индекс, каскад), ревью, коммит пайплайна.

## 4. Tag (пайплайн 3.4)

- [ ] 4.1 Entity `tags` (id uuid, user_id FK CASCADE, name varchar(50) NOT NULL, created_at; UNIQUE(user_id,name) по D5/D8). Верификация: build, entity отражает design.
- [ ] 4.2 Zod-схема `tags` (строгая; name trim+lower по D4). Верификация: unit-тест нормализации.
- [ ] 4.3 Ручная миграция `tags` (up/down: FK CASCADE, UNIQUE(user_id,name)). Верификация: `migration:run`; constraint присутствует.
- [ ] 4.4 Проверки на живой БД: дубликат (user_id,name) отклоняется; одноимённые теги разных пользователей сосуществуют; удаление пользователя каскадно удаляет теги. Верификация: SQL-прогоны сценариев спеки.
- [ ] 4.5 Урок §9 (UNIQUE-как-индекс, скоуп уникальности, created_at vs updated_at), ревью, коммит пайплайна.

## 5. note_tags (пайплайн 3.5)

- [ ] 5.1 Join `note_tags` (составной PK(note_id,tag_id), обе FK CASCADE, доп. индекс `(tag_id,note_id)` по D7/D8; механизм TypeORM — явная entity/ручная миграция, сверить). Верификация: build/миграция отражают design.
- [ ] 5.2 Ручная миграция `note_tags` (up/down: PK, FK CASCADE, индекс). Верификация: `migration:run`; PK/FK/индекс в БД.
- [ ] 5.3 Проверки на живой БД: дубликат пары отклоняется; удаление заметки/тега каскадно чистит связи (сами заметки/теги остаются); индексы в обе стороны (EXPLAIN «теги заметки» и «заметки с тегом»). Верификация: SQL-прогоны сценариев спеки.
- [ ] 5.4 Урок §9 (many-to-many, составной PK, индексы в обе стороны), ревью, коммит пайплайна.

## 6. note_links (пайплайн 3.6)

- [ ] 6.1 Join `note_links` (составной PK(source,target), created_at, CHECK(source<>target), обе FK CASCADE, доп. индекс `(target,source)` по D7/D8). Верификация: build/миграция отражают design.
- [ ] 6.2 Ручная миграция `note_links` (up/down: PK, CHECK, FK CASCADE, индекс). Верификация: `migration:run`; CHECK/PK/FK/индекс в БД.
- [ ] 6.3 Проверки на живой БД: дубликат (source,target) отклоняется; A→B и B→A сосуществуют; self-link отклоняется CHECK; удаление заметки чистит связи где она source/цель; backlinks-индекс используется (EXPLAIN). Верификация: SQL-прогоны сценариев спеки.
- [ ] 6.4 Урок §9 (самореферентная связь, направленность/backlinks, CHECK self-link), ревью, коммит пайплайна.

## 7. Финальная сборка (пайплайн 3.7, интеграция)

- [ ] 7.1 ERD vs живая БД: таблицы/колонки/типы/индексы/constraints совпадают с design/spec. Верификация: сверка схемы (`\d`/information_schema) с решениями.
- [ ] 7.2 Revert-прогон: откат всех миграций возвращает пустую схему, повторный run восстанавливает. Верификация: `migration:revert` до нуля + `migration:run`.
- [ ] 7.3 Дамп→restore цикл на миграционной схеме (план 1.4). Верификация: pg_dump/pg_restore, содержимое совпадает.
- [ ] 7.4 Уборка `phase1_probe` (артефакт фазы 1); расширение `vector` не трогать. Верификация: probe удалён, vector на месте.
- [ ] 7.5 CI зелёный (quality/e2e/supply-chain), `openspec validate --strict` passed, README актуален. Верификация: прогон CI + validate.
- [ ] 7.6 «Итоги фазы» в журнале §9, ревью, финальный коммит фазы.

## Workflow follow-up

- Архивировать change после ревью и завершения apply (`openspec archive`).
- Синк дельты `domain-model` в главную спеку; проверить архивный результат.
- Ripple-правки соседних фаз (4/5/6/7/8/14/16) — при их explore (процесс 11.12), не здесь.
