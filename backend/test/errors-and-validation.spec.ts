import {
  Body,
  Controller,
  Get,
  INestApplication,
  Module,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';
import { registerRootNotFound } from '../src/common/root-not-found.js';
import { configureApp } from '../src/configure-app.js';

// Тестовый модуль (задача 8.3) вне src/: бизнес-эндпоинтов в фазе 2 нет,
// а фильтрам и пайпу нужен реальный HTTP-стек — сюда кладём и контроллер-заглушку.
// Схема строгая (спека «Валидация входных данных»): неизвестные поля
// отклоняет z.strictObject, пайп только исполняет схему из metadata.schema.

const createPostSchema = z.strictObject({
  title: z.string().min(3),
  body: z.string().optional(),
});

@Controller('test-posts')
class TestPostsController {
  @Post()
  create(
    @Body({ schema: createPostSchema }) dto: z.infer<typeof createPostSchema>,
  ) {
    return { created: dto.title };
  }

  @Get('boom')
  boom(): never {
    throw new Error(
      'boom: SELECT * FROM users WHERE token="leaked-secret-detail"',
    );
  }
}

// Заглушка auth-зоны для проверки no-store (задача 2.1): настоящие
// auth-контроллеры появятся в пайплайне 6, а middleware configureApp уже
// обязан ставить Cache-Control: no-store на успех и ошибки /api/auth/*.
@Controller('auth')
class TestAuthController {
  @Get('ok')
  ok() {
    return { ok: true };
  }

  @Get('fail')
  fail(): never {
    throw new UnauthorizedException('Неверный email или пароль');
  }
}

@Module({ controllers: [TestPostsController, TestAuthController] })
class ErrorsTestModule {}

/** Проверка «единого формата» (спека «Единый формат ошибок»): ровно 4 поля. */
function expectUnifiedError(
  res: request.Response,
  statusCode: number,
  path: string,
): void {
  expect(res.status).toBe(statusCode);
  expect(Object.keys(res.body).sort()).toEqual([
    'message',
    'path',
    'statusCode',
    'timestamp',
  ]);
  expect(res.body.statusCode).toBe(statusCode);
  expect(typeof res.body.message).toBe('string');
  expect(res.body.path).toBe(path);
  // timestamp — ISO-строка: round-trip через Date ничего не меняет
  expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
}

describe('Ошибки и валидация (спеки «Единый формат ошибок», «Валидация входных данных»)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ErrorsTestModule],
    }).compile();
    app = moduleRef.createNestApplication();
    // Та же обвязка, что в main.ts (design.md D9): configureApp даёт префикс
    // /api (с exclude health), фильтр, пайп, cookie-parser, trust proxy и
    // no-store для /api/auth/*. Префикс обязателен для правдивости: без него
    // не воспроизводится обрезание req.path точкой монтирования (живая
    // ловушка 03.12 — path терял «/api»). env — фикстура, как в тестах фазы 4.
    configureApp(app, { TRUST_PROXY: 'false' });
    await app.init();
    // 8.4: та же последовательность, что в main.ts — «последняя дверь» после init.
    registerRootNotFound(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('валидное тело проходит пайп и возвращается контроллером', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/test-posts')
      .send({ title: 'Node.js', body: 'ESM' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: 'Node.js' });
  });

  it('невалидное тело → 400 в едином формате, бизнес-логика не вызвана', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/test-posts')
      .send({ title: 'ab' });
    expectUnifiedError(res, 400, '/api/test-posts');
    // сообщение пайпа (массив issues от StandardSchemaValidationPipe) собран
    // фильтром в строку и указывает на проблемное поле
    expect(res.body.message).toContain('title');
  });

  it('неизвестное поле схемы → 400 (строгая z.strictObject)', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/test-posts')
      .send({ title: 'Node.js', extra: 'x' });
    expectUnifiedError(res, 400, '/api/test-posts');
  });

  it('необработанное исключение → 500 без стек-трейса и подробностей', async () => {
    const res = await request(app.getHttpServer()).get('/api/test-posts/boom');
    expectUnifiedError(res, 500, '/api/test-posts/boom');
    expect(res.body.message).toBe('Internal server error');
    // внутренние подробности (текст и стек ошибки) не уходят клиенту
    expect(res.text).not.toContain('leaked-secret-detail');
    expect(res.text).not.toContain('boom:');
    expect(res.text).not.toContain('at TestPostsController');
  });

  it('несуществующий маршрут внутри /api → 404 в едином формате (проверка 8.1)', async () => {
    const res = await request(app.getHttpServer()).get('/api/nope');
    expectUnifiedError(res, 404, '/api/nope');
    expect(res.body.message).toContain('Cannot GET /api/nope');
  });
  // Рамка зоны: notFound-слой Nest при префиксе смонтирован только внутри /api
  // и на исключённых маршрутах (express-adapter.js:194-210). Вне его — не
  // finalhandler, а наш корневой catch-all (8.4, тест ниже): паспорт + warn в лог.

  // Регрессия на живую ловушку 03.12: под глобальным префиксом req.path — путь
  // относительно точки монтирования ('/' вместо '/api/…'), поэтому фильтр берёт
  // originalUrl; query-строка при этом отрезается (секретов в path нет).
  it('path содержит глобальный префикс и не содержит query', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/test-posts/boom?token=leak-me',
    );
    expectUnifiedError(res, 500, '/api/test-posts/boom');
    expect(res.text).not.toContain('leak-me');
  });

  // 8.4: вне префикса раньше отвечал finalhandler Express (HTML, мимо паспорта).
  // registerRootNotFound после init ставит корневой 404 в едином формате.
  it('маршрут вне /api тоже даёт единый формат (корневой catch-all, 8.4)', async () => {
    const res = await request(app.getHttpServer()).get('/nope');
    expectUnifiedError(res, 404, '/nope');
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.body.message).toContain('Cannot GET /nope');
  });

  // Query-redaction в ответе 404 (задача 2.2, спеки «Единый формат ошибок» и
  // «Редактирование чувствительных данных в логах»): секрет из query не
  // попадает ни в path, ни в message — ни у корневого catch-all, ни у
  // notFound-слоя Nest внутри /api и исключённого /health.
  it('404 вне /api с query: message и path без query (задача 2.2)', async () => {
    const res = await request(app.getHttpServer()).get(
      '/nope?token=secret-value',
    );
    expectUnifiedError(res, 404, '/nope');
    expect(res.body.message).toBe('Cannot GET /nope');
    expect(res.text).not.toContain('secret-value');
  });

  it('404 внутри /api с query: message и path без query (задача 2.2)', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/nope?token=secret-value',
    );
    expectUnifiedError(res, 404, '/api/nope');
    expect(res.body.message).toBe('Cannot GET /api/nope');
    expect(res.text).not.toContain('secret-value');
  });

  it('404 внутри /api/auth с query: message и path без query + no-store (задачи 2.1, 2.2)', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/auth/nope?token=secret-value',
    );
    expectUnifiedError(res, 404, '/api/auth/nope');
    expect(res.body.message).toBe('Cannot GET /api/auth/nope');
    expect(res.text).not.toContain('secret-value');
    // middleware no-store в configureApp срабатывает и на 404 этой зоны
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('неверный метод /health с query: 404 без query в message и path (задача 2.2)', async () => {
    const res = await request(app.getHttpServer()).post(
      '/health?token=secret-value',
    );
    expectUnifiedError(res, 404, '/health');
    expect(res.body.message).toBe('Cannot POST /health');
    expect(res.text).not.toContain('secret-value');
  });

  // Cache-Control: no-store для всех /api/auth/* включая ошибки (задача 2.1;
  // спека auth «Запрет кэширования ответов аутентификации»).
  it('no-store на успешном ответе /api/auth/*', async () => {
    const res = await request(app.getHttpServer()).get('/api/auth/ok');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('no-store на ответе с ошибкой /api/auth/* (401)', async () => {
    const res = await request(app.getHttpServer()).get('/api/auth/fail');
    expectUnifiedError(res, 401, '/api/auth/fail');
    expect(res.body.message).toBe('Неверный email или пароль');
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
