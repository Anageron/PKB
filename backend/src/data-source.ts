// Standalone DataSource для TypeORM CLI (design.md D9/D11, change
// phase3-migrations-entities). Приложение этот файл НЕ использует: Nest берёт
// опции из database.config.ts через ConfigService (app.module.ts), а CLI
// (`typeorm -d dist/data-source.js`) исполняется вне Nest-контекста, поэтому
// ConfigService здесь недоступен и env читается напрямую.
//
// Исполнение — compile-to-JS: npm-скрипты сначала собирают dist/, потом CLI
// грузит ЭТОТ файл уже скомпилированным (dist/data-source.js). Для .js при
// "type":"module" typeorm делает нативный import() (ImportUtils.js:32–43),
// ts-loader'ы не нужны — на Node 26 их обходной путь (--loader ts-node/esm)
// устарел, а tsx/esbuild не эмитит emitDecoratorMetadata (дизайн D9).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';

// Env — dotenv или plain? (открытый вопрос design.md) решено в пользу plain +
// нативного process.loadEnvFile (Node ≥ 20.12): dotenv есть в node_modules
// только как транзитивная зависимость @nestjs/config — прямая привязка к нему
// была бы незадокументированной зависимостью. Проверено живьём (12.12):
// loadEnvFile НЕ перезаписывает уже заданные переменные (значения из окружения
// CI выигрывают), при отсутствии файла кидает ENOENT — поэтому existsSync.
const distRoot = import.meta.dirname;
// Нормализованный вид того же пути — с прямыми слешами (см. комментарий к globs).
const distRootNorm = distRoot.replace(/\\/g, '/');
const envFile = join(distRoot, '..', '.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `data-source: переменная окружения ${name} не задана (backend/.env или окружение процесса)`,
    );
  }
  return value;
}

const port = Number(requiredEnv('POSTGRES_PORT'));
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`data-source: POSTGRES_PORT должен быть числом 1..65535`);
}

// Экспорт ровно одного DataSource: CommandUtils.loadDataSource сканирует все
// экспорты модуля и падает, если инстансов 0 или больше одного
// (CommandUtils.js:24–49).
export const AppDataSource = new DataSource({
  type: 'postgres',
  host: requiredEnv('POSTGRES_HOST'),
  port,
  username: requiredEnv('POSTGRES_USER'),
  password: requiredEnv('POSTGRES_PASSWORD'),
  database: requiredEnv('POSTGRES_DB'),
  // D1: id uuid с default gen_random_uuid() (встроен в PG с 13, расширение не
  // нужен). Без этой опции @PrimaryGeneratedColumn('uuid') эмитит
  // uuid_generate_v4() (требует uuid-ossp) — сверено живым прогоном спайка
  // 12.12 по PostgresDriver.js:1311–1315: uuidExtension:"pgcrypto" меняет
  // генератор на gen_random_uuid().
  uuidExtension: 'pgcrypto',
  // Схема только миграциями (спека backend-foundation «Неизменность схемы»).
  synchronize: false,
  // Globs — на скомпилированный JS относительно ЭТОГО файла в dist/, а не от
  // cwd: классы сущностей и миграций загружаются tinyglobby+importOrRequireFile
  // (DirectoryExportedClassesLoader.js:38–55). Шаблоны tinyglobby понимает
  // только прямые слеши, а import.meta.dirname на Windows отдаёт обратные —
  // отсюда замена (иначе glob тихо не находит файлы). Структура dist повторяет
  // src (rootDir=./src): src/migrations/X.ts → dist/migrations/X.js.
  entities: [`${distRootNorm}/**/*.entity.js`],
  migrations: [`${distRootNorm}/migrations/*.js`],
});
