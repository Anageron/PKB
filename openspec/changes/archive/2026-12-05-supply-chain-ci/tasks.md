# Tasks

Вне плана 16 фаз, решение A3. Применение по пайплайнам ниже; спека —
`specs/delivery-pipeline/spec.md` (8 требований — первоначальные 9 минус снятое при CI.6
об автообновлениях), решения — `design.md` (D1–D12). Команды CI — из
`backend/` (working-directory). Push и любые действия «наружу» — только по явному слову
пользователя.

## Пайплайны apply (согласованы)

Каждый пункт — отдельный запуск в новой сессии со своим ревью и локальным коммитом (conventional,
`chore(ci): …`/`docs: …`). Проверки групп 1–7 выполняются локально; фактический прогон CI —
группа 8 (требует первого push).

- **Пайплайн CI.1 — группы 1–3** (каркас CI: `.gitattributes`, workflow, quality, e2e локально). Коммит.
- **Пайплайн CI.2 — группа 4** (supply-chain шаги). Коммит.
- **Пайплайн CI.3 — группа 5** (зачистка `@nestjs/mau`, политика install-скриптов). Коммит.
- **Пайплайн CI.4 — группа 6** (pre-push-хук, замена ручного ритуала). Коммит.
- **Пайплайн CI.5 — группа 7** (Renovate, README, перенос ритуала из HANDOFF). Коммит.
- **Пайплайн CI.6 — группа 8** (первый прогон CI по слову «пушь», ручные шаги GitHub, финал).

## 1. Каркас репозитория для CI (D9, D1–D3)

- [x] 1.1 Создать корневой `.gitattributes` с правилом `backend/.githooks/* text eol=lf` (защита
  хуков от `core.autocrlf=true`, проверено фактом на машине 04.12) и убедиться, что
  `git check-attr text eol -- backend/.githooks/commit-msg` отвечает `text: set`, `eol: lf`.
  (Apply 04.12: фактический ответ — `text: auto`, `eol: lf`: design ожидал отсутствия
  .gitattributes, но `backend/.gitattributes` (`* text=auto eol=lf`) существует со
  скаффолда и перебивает корневое правило как более глубокий файл. LF для хуков
  гарантирован им; явный дубликат в `backend/.gitattributes` решено не вносить —
  выбор пользователя.)
- [x] 1.2 Завести `.github/workflows/ci.yml`: триггеры push в `main` + `pull_request`,
  `permissions: contents: read`, `concurrency` с отменой устаревших прогонов PR; job `quality`:
  checkout, setup-node (`node-version-file: backend/.nvmrc`, npm-кэш по
  `backend/package-lock.json`), `npm ci --frozen-lockfile`. Проверить: YAML валиден
  (парсер/actionlint при apply), файл синтаксически полный — следующий пуш подхватит его (ожидание
  фиксируется в 8.1).

## 2. Job `quality` (D2, D4)

- [x] 2.1 Добавить шаги `npm run build` и `npm run lint` в порядке, при котором type-aware oxlint
  находит собранные типы (порядок сверить живым прогоном локально, D2); проверить: обе команды
  зелёные локально в последовательности из workflow.
- [x] 2.2 Добавить шаг `npm run test` (vitest unit, БД не нужны); проверить: локально 40/40 зелёные,
  шаг в workflow назван так, чтобы по имени падающего шага было видно тип проверки (требование
  «падающий тест красит конвейер»).

## 3. Job `e2e` на живой базе (D6, D12)

- [x] 3.1 Описать service-контейнер `pgvector/pgvector:pg17` с фиктивными `POSTGRES_*`
  константами прямо в workflow (секретов нет) и health-probe (`pg_isready` в options сервиса);
  проверить: имена/значения env совпадают с контрактом `backend/src/config/env.schema.ts`.
- [x] 3.2 Добавить шаги `npm ci --frozen-lockfile` + `npm run test:e2e`; проверить: локально
  при поднятом compose-`pkb-db-1` прогон 4/4 зелёный (тот же набор, что в группе 9 фазы 2).

## 4. Job `supply-chain` (D5, D7, D8)

- [x] 4.1 Шаг контроля лок-файла: `npm ci --frozen-lockfile` + `git diff --exit-code
  backend/package-lock.json` (дерево = лок-файл, установка ничего не правит); проверить: зелёный
  локально, при намеренном рассогласовании манифеста (локальная проба) — падает.
  (Apply 04.12: npm 11.20 не знает флаг `--frozen-lockfile` для `npm ci` — warning + игнор;
  заморозка встроена в `npm ci` (проверено: `zod ^3.25.0` вне lockfile → EUSAGE, exit 1).
  В `ci.yml` — `npm ci` без флага, комментарии обновлены, в т.ч. в jobs CI.1.)
- [x] 4.2 Шаги аудита по D5: блокирующий `npm audit --omit=dev --audit-level=high` и
  информационный полный `npm audit --audit-level=high` с `continue-on-error` и комментарием-политикой
  dev-секции; проверить: оба прогона локально, prod — exit 0, dev-находки выводятся, job не падает.
- [x] 4.3 Шаг `lockfile-lint` (пиннинг версии через npx; точные флаги сверить с README пакета при
  apply): только официальный npm-реестр, https, без прямых URL в lockfile; проверить: зелёный на
  текущем `backend/package-lock.json`, краснеет на подделанной записи (проба в копии файла).
- [x] 4.4 Шаг trufflehog (action vs бинарник и флаги — сверить с официальной документацией при
  apply; `--fail` на verified-находки); проверить: зелёный на текущей истории (чистая по пре-пуш
  grep 04.12); способность ловить — на одноразовом ЛОКАЛЬНОМ репозитории с фиктивным секретом,
  без коммитов в основной.
  (Apply 04.12: способ — пинанный релиз-бинарник v3.100.1 со сверкой sha256; официальный action
  отклонён (floating docker-тег latest по умолчанию, apt install jq внутри). help v3.100.1:
  `--fail` = exit 183 на ЛЮБЫЕ results, политика verified = `--fail --results=verified`.
  История чистая (0/0 на 262 chunks); ловит — доказано на временном репо (exit 183,
  Detector AWS, File creds.txt); AWS-примерные ключи из доков — в списке подавления trufflehog;
  npm-пакет trufflehog — сквоттер, не использовать.)
- [x] 4.5 Шаг-страж поля `allowScripts` (D8): на PR-событиях проверять, что дифф не трогает поле
  без явной метки человека в описании; проверить: зелёный на обычном PR-диффе, краснеет на
  тестовом диффе с правкой `allowScripts` (локальная проба паттерна grep).

## 5. Зачистка шаблона и политика install-скриптов (D8, D11)

- [x] 5.1 Удалить `@nestjs/mau` из devDependencies и скрипт `deploy` из `backend/package.json`
  (команда того же пакета), пересоздать lockfile; проверить: build/lint/unit 40/e2e 4 зелёные,
  `npm ls` без конфликтов, `npm audit` (полный) — 0 advisories (было 5, все из mau-цепочки).
- [x] 5.2 Разрешить противоречие доков npm 11.20 живым прогоном (D8): чистая установка в backend/
  и наблюдение, выполняются ли неутверждённые install-скрипты (прецедент `@scarf/scarf`);
  зафиксировать политику: комментарий-правило у поля `allowScripts` в `backend/package.json`
  (поле создать пустое/с явно одобренным набором по итогам прогона); проверить: вывод
  `npm install-scripts ls` (или эквивалент 11.20) отражает состояние.
  (Apply 04.12: противоречие разрешено фактом — npm 11.20 НЕ исполняет install-скрипты,
  не покрытые `allowScripts` (кейс scarf: warning «not yet covered», постинсталла нет на
  диске), и поле принимает явные запреты. Политика зафиксирована самим npm:
  `npm install-scripts deny @scarf/scarf` → `"allowScripts": {"@scarf/scarf": false}` +
  ключ-комментарий `//allowScripts` с правилом D8; после этого чистый `npm ci` — без warning,
  `install-scripts ls`: «No packages with unreviewed install scripts».)

## 6. Локальный контур pre-push (D9, D7)

- [x] 6.1 Написать `backend/.githooks/pre-push` (POSIX sh, LF): grep паттернов секретов
  (`POSTGRES_PASSWORD=…`, личные ключи) по диффу `origin/main..HEAD` с корректным предупреждением
  при отсутствии ref + `npm run test`; ненулевой выход блокирует push. Проверить: прямой запуск
  скрипта зелёный; фиктивный коммит с секретом (локально, не пушится) — ненулевой выход;
  временный отказ от `origin/main`-ref — не падение, а warning.
  (Apply 05.12: паттерны — `POSTGRES_PASSWORD=[A-Za-z0-9]{8,}` + `BEGIN [A-Z ]*PRIVATE KEY`
  (PEM-заголовки, D7); «дифф» реализован как `git log -p origin/main..HEAD`, а не `git diff`:
  нетто-дифф не видит секрет, добавленный в одном исходящем коммите и убранный в следующем, —
  а наружу едет вся история диапазона (пробa 2b подтвердила: снятый «следом» пароль ловится).
  Состояния grep различаются: 0 — блокировка с выводом находок, 1 — чисто, ≥2 — проверка
  не состоялась, тоже блокировка («не проверено» ≠ «проверено»). Проверки: прямой запуск в
  реальном репо — зелёный (unit 40/40, exit 0); секрет/ключ — на одноразовом репозитории в
  Temp (не в основном, коммитов в истории нет) — exit 1; отсутствие `origin/main` — warning +
  продолжение + exit 0 (и на scratch, и на реальном репо с временным удалением ref, ref
  восстановлен на 10e6441). `POSTGRES_PASSWORD: ` в YAML (`ci.yml`) и пустое значение в
  `.env.example` паттерн не задевают. Ложных срабатываний нет; бинарные файлы log -p
  не показывает — это зона trufflehog в CI.)

## 7. Renovate и документация (D10)

- [x] 7.1 Завести `renovate.json` (extends + недельное расписание + lockfileMaintenance; имя
  пресета сверить с docs.renovatebot.com при apply); проверить: JSON валиден,
  `renovate-config-validator` (npx, пиннинг) без ошибок.
  (Apply 05.12: имена сверены с официальной документацией (renovate-schema/docs для
  45.15.1, npm dist-tags: latest): `config:recommended` — актуальный full-config пресет
  (его же предлагает онбординг), `schedule:weekly` = рано утром в понедельник
  (`* 0-3 * * 1`), `lockFileMaintenance: { "enabled": true }` — текущая форма объекта;
  отдельный maintenance-PR сам по себе еженедельный («before 4am on monday»). Итог:
  `$schema` + extends этих двух + включённый lockFileMaintenance. Валидация:
  `npx -y --ignore-scripts -p renovate@45.15.1 renovate-config-validator renovate.json`
  → «Config validated successfully», exit 0 (бинарник в `bin` пакета renovate;
  `--ignore-scripts` — чтобы временная установка npx не собирала нативный re2, валидатор
  сам предупредил «RE2 not usable, falling back to RegExp» — на результат не влияет).
  Нюанс: validator проверяет имена/значения опций, но НЕ существование пресетов в extends
  (они резолвятся рантаймом) — потому имена и сверялись доками. Мажоры/миноры отдельными
  PR — дефолт `separateMajorMinor: true`, в конфиге не повторяем.)
  (Снято 05.12, CI.6: фича отклонена владельцем — `renovate.json` удалён финальным
  коммитом CI.6, контекст в аддендуме D10 design.md.)
- [x] 7.2 Раздел README «Конвейер поставки»: что проверяет CI (таблица job'ов), как работает хук,
  как читать статус, ручные шаги владельца (branch protection, установка Renovate-приложения с
  минимальными правами); проверить: все команды из раздела прогнаны как написано, ссылки живые.
  (Apply 05.12: секция между «Практики» и «Стек»; команды раздела прогнаны дословно:
  `git config core.hooksPath backend/.githooks` (идемпотентно, значение не изменилось) и
  validator из 7.1; ссылки живые — docs.github.com/about-protected-branches,
  github.com/apps/renovate, docs.renovatebot.com/config-presets (все открывались при apply).
  Ручные шаги сформулированы как «выполнить один раз после первого зелёного прогона» —
  фактически это 8.3, в README их нет как сделанные.)
- [x] 7.3 Перенести ручной пре-пуш-ритуал из HANDOFF в хук: обновить Git-секцию HANDOFF (что
  grep/тесты теперь автоматизированы, ручные проверки — fallback); проверить: текст HANDOFF
  соответствует поведению `pre-push`.
  (Apply 05.12: Git-секция переписана: ритуал помечен fallback (машина без hooksPath,
  `--no-verify`, двойной контроль перед первым push); описано покрытие хука — скан шире
  ручной команды (log -p по всей исходящей истории + PEM-паттерн) и `npm run test`.
  `git ls-files`-проверка личных файлов в хук НЕ перенесена намеренно (scope D9: секреты +
  тесты) — в HANDOFF это отмечено явно.)

## 8. Интеграция: первый прогон и ручные шаги (только по явному слову «пушь»)

- [x] 8.1 Push ветки → дождаться прогона всех трёх job'ов (ожидания: зелёные quality/e2e,
  supply-chain зелёный + информационный dev-аудит); при недоступности Node 26.13.1 у раннеров —
  fallback D3 (правка version-file). Проверить: страница Actions показывает зелёные статусы за
  конкретный коммит (требование «результат за коммитом»).
  (Apply 05.12: push `10e6441..f598c90` — первое живое срабатывание pre-push (секреты+unit,
  exit 0). Первый прогон (47439442972): quality ✓, e2e ✓, supply-chain ✗ — шаг trufflehog упал
  на установке (`-o th.tar.gz` против имени из checksums.txt → sha256sum «No such file or
  directory», exit 1, не 183 — секретов не находили); фик ff35774, прогон 47440415279 —
  три job зелёные за коммитом ✓. Node 26.13.1 у раннеров есть, fallback D3 не понадобился;
  dev-аудит зелёный (0 находок после CI.3); страж allowScripts корректно пропущен (не PR).
  Побочное: первый push потребовал scope `workflow` для gh-токена (workflow-файлы) — расширен
  через device-flow; аннотации раннера про Node-20-deprecation у actions/checkout@v4,
  setup-node@v4 — информационные.)
- [x] 8.2 Живая проверка связки: коммит с умышленно падающим unit-тестом в тестовой ветке → CI
  красный на шаге с именем шага, main не затронут; затем revert. Проверить: запись прогона
  подтверждает «по названию шага видно, какая проверка упала».
  (Apply 05.12: ветка ci-fail-check + PR #1 (закрыт без мержа, ветка удалена, main не
  затронут). Живьём подтверждены оба сценария спеки: хук заблокировал первый push
  (`pre-push: ERROR — unit-тесты не прошли`, push exit 1); push c --no-verify прошёл —
  CI выполнился в силу самого факта попадания и окрасил только quality
  (шаг «Юнит-тесты (npm run test)», аннотация на строку `test/ci-fail-check.spec.ts:9`,
  AssertionError 4≠5), e2e ✓ supply-chain ✓. Прогон 47441245736.)
- [x] 8.3 Ручные шаги GitHub (владелец, после зелёного 8.1): branch protection `main` (required
  checks quality/e2e/supply-chain), установка Renovate-приложения. Проверить: страница Settings
  показывает protection; первый авто-PR от бота получен (или принудительный запуск из
  dashboard).
  (Apply 05.12: выполнена и проверена API-подтверждением защита main:
  required_status_checks.contexts=[quality,e2e,supply-chain], strict=false,
  enforce_admins=false (прямой push владельца сохранён). UI «Settings→Branches» у новых репо
  ведёт в rulesets; классическая защита создана PUT /branches/main/protection, проверена GET.
  Установка Renovate отменена решением владельца (billing-верификация Marketplace послужила
  поводом, не причиной): приложение, self-run workflow и `renovate.json` из change убраны,
  требование снято из дельты — D10 аддендум. Ревью-находка: gh-токен 403 на
  `user/installations` — OAuth-токен не видит установки приложений, это ограничение API.)
- [x] 8.4 Финализация: `openspec validate supply-chain-ci --strict` — passed; финальный коммит
  групп, не закрытых ранее (по ревью); обновить HANDOFF (текущий шаг — follow-up ниже).
  (Apply 05.12: финальный коммит CI.6 — удаление renovate.json/renovate.yml, снятие
  требования из дельты, аддендумы D10/proposal/README, закрытие 8.1–8.3; validate --strict
  после правок — passed; HANDOFF обновлён после коммита. Архивация — отдельным финалом
  по секции follow-up.)

## Workflow follow-up

- Пользовательское ревью всех четырёх артефактов до apply (правило проекта).
- Архивация change после закрытия всех задач (процедура openspec-archive-change: синк
  `delivery-pipeline` в главную спеку, `openspec validate --specs --strict`).
  (Выполнено 05.12: архивация сделана **без синка** — решение владельца при выборе в
  процедуре archive; главная спека `openspec/specs/delivery-pipeline/` не создана,
  дельта (8 требований) лежит в архиве. Если capability захочется в актуальном описании
  системы позже — синк выполняется из архивной копии по той же процедуре.)
  (Пересмотрено тем же днём, 05.12: владелец распорядился синк выполнить —
  `openspec/specs/delivery-pipeline/spec.md` создан из ADDED-требований архивной
  дельты отдельным коммитом; абзац выше оставлен как история решения на момент
  архивации.)
- Фаза 17 (CD) расширит эту же capability требованиями развёртывания — отдельный change.
- A2 (security-плагины oxlint) и A4 (заголовки) — соседние change поверх готового CI.
