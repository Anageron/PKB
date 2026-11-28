# Verification

Сверка сценариев `specs/database-infrastructure/spec.md` с наблюдаемым поведением.
Все проверки выполнены 27.11.2026 на рабочей машине (Windows, Docker Desktop 29.1.2,
Compose v2.40.3), образ `pgvector/pgvector:pg17`, проект `pkb`, том `pkb_pgdata`.

## 1. Воспроизводимый запуск окружения базы данных

| Сценарий | Наблюдаемый результат |
|---|---|
| Запуск на чистой машине | `docker compose up -d` при отсутствующем томе создал `Network pkb_default`, `Volume pkb_pgdata`, `Container pkb-db-1`; подключение к `127.0.0.1:5432` успешно (`SELECT version()` → PostgreSQL 17.12). `docker-compose.yml` в процессе не изменялся (`git status` чист по нему). |
| Обязательное значение не задано | В копии каталога без `.env` и `docker compose config`, и `docker compose up -d` вернули exit=1: `error while interpolating services.db.environment.POSTGRES_USER: required variable POSTGRES_USER is missing a value: не задан — скопируй backend/.env.example в backend/.env`. `docker ps -a` не пополнился контейнером, `docker volume ls` не пополнился томом. |

## 2. Персистентность данных вне контейнера

| Сценарий | Наблюдаемый результат |
|---|---|
| Пересоздание контейнера | `docker compose down` вывел `Container pkb-db-1 Removed` + `Network pkb_default Removed`, том `pkb_pgdata` остался в `docker volume ls`. После `up -d`: `container id 70eafbfeb869 → 626b3dca14f3` (контейнер новый), при этом `SELECT count(*) FROM phase1_probe` = 1 и `title` = `phase1-marker-2026-11-27`. |
| Явное удаление хранилища | `docker compose down -v` вывел `Volume pkb_pgdata Removing` / `Removed`; проверка `(docker volume ls) -contains 'pkb_pgdata'` = False. После `up -d` том создан заново, запрос таблицы → `ERROR: relation "phase1_probe" does not exist`, `count(*) FROM pg_extension WHERE extname='vector'` = 0. |

## 3. Различимая готовность к приёму подключений

| Сценарий | Наблюдаемый результат |
|---|---|
| Окно инициализации | Сразу после `up -d`: `pkb-db-1 Up Less than a second (health: starting)`, затем `Up About a minute (healthy)`. В окне `starting` на freshly созданном томе `psql` возвращал `connection to server on socket "/var/run/postgresql/.s.PGSQL.5432" failed: No such file or directory`, после перехода в `healthy` — тот же запрос выполняется. Без вмешательства оператора статус сменился сам (интервал проб 5s, `start_period` 60s). |

Ограничение записи: Docker хранит в `.State.Health.Log` только последние 5 проб, поэтому
**точная** секунда перехода `starting → healthy` из состояния контейнера не восстанавливается
(видны пробы 17:30:28…17:30:50 UTC). Наблюдение «starting, затем healthy» от этого не зависит.

## 4. Локальная доступность базы данных

| Сценарий | Наблюдаемый результат |
|---|---|
| Подключение с той же машины | `Get-NetTCPConnection -LocalPort 5432 -State Listen` → `LocalAddress 127.0.0.1` (не `0.0.0.0`). `Test-NetConnection 127.0.0.1 -Port 5432` → TcpTestSucceeded=True. Авторизованное подключение через опубликованный порт из другого контейнера (`psql -h host.docker.internal -p $POSTGRES_PORT -U $POSTGRES_USER`, пароль из `--env-file`) вернул список баз с владельцем `pkb`. На хосте отдельного `psql` не установлено — путь проверки через сокет-клиент в контейнере. |
| Подключение из внешней сети | `Test-NetConnection -Port 5432` по всем неприватным IPv4 интерфейсам: `192.168.0.174` (реальная сеть), `172.30.192.1` (vEthernet WSL), `172.22.0.1` (Default Switch) → TcpTestSucceeded=False на каждом. |

## 5. Векторное расширение доступно без ручной сборки

| Сценарий | Наблюдаемый результат |
|---|---|
| Включение расширения в чистой базе | `CREATE EXTENSION IF NOT EXISTS vector;` → `CREATE EXTENSION`; `SELECT extversion FROM pg_extension WHERE extname='vector'` → `0.8.7`. `CREATE TABLE phase1_probe (id serial PRIMARY KEY, title text, embedding vector(3))` → `CREATE TABLE`; вставка `'[0.1,0.2,0.3]'` → `INSERT 0 1`; `SELECT 1 - (embedding <=> '[0.1,0.2,0.3]')` → `1.0000`. Ни `apt-get`, ни сборки не выполнялось. |
| Расширение после пересоздания контейнера | После `down` + `up -d` (без повторного `CREATE EXTENSION`) запрос вернул `vector\|0.8.7`. |

## 6. Единый источник конфигурации подключения

| Сценарий | Наблюдаемый результат |
|---|---|
| Смена порта | Правка единственного значения `POSTGRES_PORT=5432` → `5433` в `backend/.env` (compose-файл не тронут) → `docker compose up -d` вывел `Recreate/Recreated`, `docker compose ps` показал `127.0.0.1:5433->5432/tcp`, подключение на 5433 успешно, данные целы (count=1). Значение возвращено на 5432, публикация снова `127.0.0.1:5432->5432/tcp`. |
| Подключение изнутри контейнерной сети | Адрес хоста нигде не зашит: в `docker-compose.yml` есть только `127.0.0.1:<хост-порт>:5432` (публикация) и `$$POSTGRES_USER`/`$$POSTGRES_DB` в healthcheck; `POSTGRES_HOST` существует отдельным ключом `.env` и читается только приложением. Проверка разворачивания `$$` внутри контейнера: `docker inspect pkb-db-1 --format '{{json .Config.Healthcheck.Test}}'` → `["CMD-SHELL","pg_isready -U $POSTGRES_USER -d $POSTGRES_DB"]`, то есть значение берётся из `environment:` контейнера, а не из разбора Compose. Фактический запуск приложения в этой сети — фаза 2. |

## 7. Восстановление из логической резервной копии

| Сценарий | Наблюдаемый результат |
|---|---|
| Полный цикл дамп → восстановление | `pg_dump -U pkb -d pkb -Fc --no-owner` → exit=0; `docker compose cp` → `backups/pkb-2026-11-27-1742.dump`, 3321 байт; `down -v` → том уничтожен; `up -d` → база чистая (`relation does not exist`); `docker compose cp` + `pg_restore -U pkb -d pkb --no-owner` → exit=0; сверка: `count(*)` = 1, `id\|title\|embedding` = `1\|phase1-marker-2026-11-27\|[0.1,0.2,0.3]`, косинус = 1.0000, `vector\|0.8.7`, `PostgreSQL 17.12`. Повторный прогон тех же команд из `backend/README.md` (4.4) — восстановление в отдельную базу `pkb_verify`: count=1, `extversion` 0.8.7, затем `dropdb`. |
| Проверка копии без подключения к базе | `pg_restore -l` по файлу копии вывел `Archive created at 2026-11-27 17:34:09 UTC`, `dbname: pkb`, `Dumped from database version: 17.12 (Debian 17.12-1.pgdg12+1)`, `Dumped by pg_dump version: 17.12` и 9 объектов TOC (`EXTENSION vector`, `TABLE public phase1_probe`, `SEQUENCE`, `TABLE DATA`, `CONSTRAINT phase1_probe_pkey` и др.) — без обращения к серверу. |

## Что осталось непроверенным

- Подключение с хоста нативным клиентом (DBeaver/psql): на машине своего `psql` нет, путь
  опубликованного порта проверен TCP-подключением и клиентом из контейнера. Полноценная проверка —
  фаза 2, где клиентом станет само приложение.
- Работа `depends_on: condition: service_healthy` — требует второго сервиса в compose-файле, в фазе 1
  сервис один (`design.md`, D4).
- Долгое восстановление из большой копии: данных для проверки на объём пока нет.
