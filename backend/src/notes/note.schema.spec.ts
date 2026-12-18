import { describe, expect, it } from 'vitest';
import { createNoteSchema } from './note.schema.js';

// Unit-верификация задачи 3.2: строгость (strictObject), title trim+min(1)+
// зеркало varchar(300), content опциональный. Поведение БД (23502 без владельца/
// заголовка, content NULL, каскад) — задача 3.4 на живой базе; здесь граница записи.

function valid(): { title: string; content: string } {
  return { title: 'Заголовок', content: 'markdown-текст' };
}

describe('createNoteSchema', () => {
  it('принимает валидную пару title+content и сохраняет поля как есть', () => {
    const parsed = createNoteSchema.parse(valid());
    expect(parsed).toEqual({ title: 'Заголовок', content: 'markdown-текст' });
  });

  it('обрезает краевые пробелы title, min/max применяются к обрезанному', () => {
    const parsed = createNoteSchema.parse({ ...valid(), title: '  Заметка  ' });
    expect(parsed.title).toBe('Заметка');
    // ровно 300 символов после trim — проходит (граница зеркала varchar(300))
    expect(createNoteSchema.parse({ title: '  ' + 'а'.repeat(300) + ' ' }).title).toBe('а'.repeat(300));
  });

  it('отклоняет пустой title и title из одних пробелов (trim -> min(1))', () => {
    expect(createNoteSchema.safeParse({ ...valid(), title: '' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ ...valid(), title: '   ' }).success).toBe(false);
  });

  it('отклоняет title длиннее лимита varchar(300) (D3)', () => {
    expect(createNoteSchema.safeParse({ title: 'б'.repeat(301) }).success).toBe(false);
  });

  it('content опционален: без него схема проходит', () => {
    const parsed = createNoteSchema.parse({ title: 'Только заголовок' });
    expect(parsed).toEqual({ title: 'Только заголовок' });
    expect('content' in parsed).toBe(false);
  });

  it('content принимает сколь длинный markdown без DB-лимита (D3, text)', () => {
    const long = '# Заголовок\n\n' + 'текст '.repeat(20_000);
    const parsed = createNoteSchema.parse({ title: 'Длинная', content: long });
    expect(parsed.content).toBe(long);
  });

  it('отклоняет неизвестные поля, включая userId: владелец — не вход клиента (D13)', () => {
    expect(createNoteSchema.safeParse({ ...valid(), userId: 'some-uuid' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ ...valid(), isPinned: true }).success).toBe(false);
  });

  it('требует title: отсутствие поля или не-строка — ошибка', () => {
    expect(createNoteSchema.safeParse({ content: 'без заголовка' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ title: 42 }).success).toBe(false);
  });

  it('content обязан быть строкой, если передан (optional != nullable)', () => {
    expect(createNoteSchema.safeParse({ ...valid(), content: null }).success).toBe(false);
    expect(createNoteSchema.safeParse({ ...valid(), content: 123 }).success).toBe(false);
  });
});
