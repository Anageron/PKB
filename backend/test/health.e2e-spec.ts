import { INestApplication, Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { registerRootNotFound } from '../src/common/root-not-found.js';
import { configureApp } from '../src/configure-app.js';
import { HealthModule } from '../src/health/health.module.js';

// E2E health check (задача 9.3, спека «Health check»).
//
// Две ветки спеки закрываются двумя приложениями:
//  - «База доступна» — реальный AppModule: живое подключение к pkb-db-1,
//    реальные TypeORM/логи/обвязка, т.е. тест идёт по настоящему коду
//    (запуск предполагает docker compose up -d — как ручные 9.1/9.2);
//  - «База недоступна» — мок DataSource (query отвергается): ронять
//    контейнер ради автотеста нельзя, это ручной сценарий 9.2, а контроллер
//    из подключения использует только query(), поэтому подмена токена safe.
//
// Токен подмены — класс DataSource: getDataSourceToken() без имени возвращает
// именно его (typeorm.utils.js), и @InjectDataSource() ищет тот же токен.
//
// Запуск: npm run test:e2e (vitest.config.e2e.ts матчит *.e2e-spec.ts;
// обычные *.spec.ts этим конфигом не запускаются).

/** Обвязка как в main.ts (design.md D9): configureApp (префикс с exclude,
 * фильтр, пайп, cookie-parser, trust proxy, no-store, swagger), init →
 * «последняя дверь» (8.4). Возвращает готовое к запросам приложение. */
async function createWiredApp(
  moduleRef: TestingModule,
): Promise<INestApplication> {
  const app = moduleRef.createNestApplication();
  // env — фикстура (в AppModule реальный env уже провалидирован ConfigModule);
  // TRUST_PROXY=false — дефолт схемы, для health-проверок значения не имеет.
  configureApp(app, { TRUST_PROXY: 'false' });
  await app.init();
  registerRootNotFound(app);
  return app;
}

describe('GET /health (e2e, спека «Health check»)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = await createWiredApp(moduleRef);
  });

  afterAll(async () => {
    await app?.close();
  });

  // Сценарий «База доступна»: 200 и тело {status: "ok", timestamp} — ровно
  // два поля (контракт пробника, D8), timestamp — ISO-строка.
  it('живая база → 200 { status: "ok", timestamp }', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['status', 'timestamp']);
    expect(res.body.status).toBe('ok');
    expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
  });

  // Маршрут вне /api (D6): под префиксом его нет — попадает в notFound-слой
  // и отвечает паспортом unified-ошибки (регрессия на exclude в main.ts).
  it('/api/health отсутствует — 404 в едином формате', async () => {
    const res = await request(app.getHttpServer()).get('/api/health');
    expect(res.status).toBe(404);
    expect(Object.keys(res.body).sort()).toEqual([
      'message',
      'path',
      'statusCode',
      'timestamp',
    ]);
    expect(res.body.path).toBe('/api/health');
  });

  // Query-redaction для 404 на исключённом маршруте (задача 2.2): метод
  // POST у /health не зарегистрирован, Nest notFound-слой (маршрут вне /api)
  // получает originalUrl с query, а фильтр обязан собрать message/path без неё.
  it('неверный метод /health?token=… — 404 без query в message и path', async () => {
    const res = await request(app.getHttpServer()).post(
      '/health?token=secret-value',
    );
    expect(res.status).toBe(404);
    expect(res.body.path).toBe('/health');
    expect(res.body.message).toBe('Cannot POST /health');
    expect(res.text).not.toContain('secret-value');
  });

  // Проверка, перенесённая из 6.1 в 9.1: первый реальный контроллер должен
  // появиться в машине-читаемой спеке — и именно без префикса /api.
  it('спека /api-json содержит путь /health вне /api', async () => {
    const res = await request(app.getHttpServer()).get('/api-json');
    expect(res.status).toBe(200);
    expect(res.body.paths).toHaveProperty('/health');
    expect(res.body.paths).not.toHaveProperty('/api/health');
    expect(res.body.paths['/health']).toHaveProperty('get');
  });
});

describe('GET /health при недоступной базе (e2e, сценарий «База недоступна»)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const deadDataSource = {
      // Так выглядит отказ пула после падения БД (живой прогон 9.2 дал
      // аналогичную ошибку pg); контроллер ловит ЛЮБУЮ ошибку query().
      query: () =>
        Promise.reject(new Error('Connection terminated unexpectedly')),
    } as unknown as DataSource;

    // Provider-ы корневой тестовой модули НЕ видны контроллерам из импортированных
    // модулей (DI скоупится модулем-объявителем — ошибка «can't resolve
    // dependencies of HealthController» первой попытки). В проде DataSource
    // проходит сквозь границы модулей, потому что TypeOrmCoreModule — @Global()
    // (typeorm-core.module.js:199). Значит и мок отдаём через @Global-модуль:
    // так проверяется реальный HealthModule, а подменён только источник данных.
    @Global()
    @Module({
      providers: [{ provide: DataSource, useValue: deadDataSource }],
      exports: [DataSource],
    })
    class DeadDataSourceModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [DeadDataSourceModule, HealthModule],
    }).compile();
    // Без AppModule: там retry-цикл реально бы подключался к живой базе,
    // а ветка как раз про мёртвую. Обвязка HTTP — та же (createWiredApp).
    app = await createWiredApp(moduleRef);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('база не отвечает → 503 и статус, отличный от ok', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(503);
    expect(Object.keys(res.body).sort()).toEqual(['status', 'timestamp']);
    expect(res.body.status).not.toBe('ok');
    expect(res.body.status).toBe('unavailable');
    expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
  });
});
