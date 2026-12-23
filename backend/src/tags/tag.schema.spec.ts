import { describe, expect, it } from 'vitest';
import { createTagSchema } from './tag.schema.js';

// Unit-верификация задачи 4.2: строгость (strictObject), нормализация имени
// тега trim+lower (D4), зеркало varchar(50) (D3). Поведение БД (23505, 23502,
// каскад, EXPLAIN) — задача 4.4 на живой базе; здесь граница записи.

function valid(): { name: string } {
  return { name: 'работа' };
}

describe('createTagSchema', () => {
  it('принимает валидное имя и сохраняет поле как есть', () => {
    const parsed = createTagSchema.parse(valid());
    expect(parsed).toEqual({ name: 'работа' });
  });

  it('нормализует имя: срезает краевые пробелы и приводит к нижнему регистру (D4)', () => {
    const parsed = createTagSchema.parse({ name: '  РаБоТа  ' });
    expect(parsed.name).toBe('работа');
  });

  it('варианты регистра и пробелов после нормализации дают одно имя (коллизия для UNIQUE)', () => {
    const a = createTagSchema.parse({ name: 'Работа' });
    const b = createTagSchema.parse({ name: ' работа ' });
    const c = createTagSchema.parse({ name: 'РАБОТА' });
    expect(a.name).toBe(b.name);
    expect(c.name).toBe(b.name);
  });

  it('отклоняет пустое имя и имя из одних пробелов (trim -> min(1))', () => {
    expect(createTagSchema.safeParse({ name: '' }).success).toBe(false);
    expect(createTagSchema.safeParse({ name: '   ' }).success).toBe(false);
  });

  it('отклоняет имя длиннее лимита varchar(50) (D3)', () => {
    expect(createTagSchema.safeParse({ name: 'т'.repeat(51) }).success).toBe(false);
  });

  it('пропускает ровно 50 символов даже с краевыми пробелами (trim до max)', () => {
    const parsed = createTagSchema.parse({ name: '  ' + 'т'.repeat(50) + '  ' });
    expect(parsed.name).toBe('т'.repeat(50));
  });

  it('отклоняет неизвестные поля, включая userId: владелец — не вход клиента (D13)', () => {
    expect(createTagSchema.safeParse({ ...valid(), userId: 'some-uuid' }).success).toBe(false);
    expect(createTagSchema.safeParse({ ...valid(), color: '#fff' }).success).toBe(false);
  });

  it('требует name: отсутствие поля или не-строка — ошибка', () => {
    expect(createTagSchema.safeParse({}).success).toBe(false);
    expect(createTagSchema.safeParse({ name: 42 }).success).toBe(false);
    expect(createTagSchema.safeParse({ name: null }).success).toBe(false);
  });
});
