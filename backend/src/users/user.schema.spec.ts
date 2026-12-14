import { describe, expect, it } from 'vitest';
import { createUserSchema } from './user.schema.js';

// Unit-верификация задачи 2.2: строгость (неизвестные поля отклоняются)
// и нормализация email (trim+lower, D4). Поведение БД (23505, NOT NULL)
// проверяется на живой базе в задаче 2.4 — здесь только граница записи.

function valid(): { email: string; passwordHash: string } {
  return { email: 'user@example.com', passwordHash: '$argon2id$fake-hash' };
}

describe('createUserSchema', () => {
  it('принимает валидную пару и сохраняет поля как есть', () => {
    const parsed = createUserSchema.parse(valid());
    expect(parsed).toEqual({ email: 'user@example.com', passwordHash: '$argon2id$fake-hash' });
  });

  it('нормализует email: срезает краевые пробелы и приводит к нижнему регистру (D4)', () => {
    const parsed = createUserSchema.parse({
      ...valid(),
      email: '  User@Example.COM  ',
    });
    expect(parsed.email).toBe('user@example.com');
  });

  it('вариант регистра/пробел после нормализации даёт тот же email (коллизия для UNIQUE)', () => {
    const a = createUserSchema.parse({ ...valid(), email: 'User@Example.com' });
    const b = createUserSchema.parse({ ...valid(), email: ' user@example.com ' });
    const c = createUserSchema.parse({ ...valid(), email: 'USER@EXAMPLE.COM' });
    expect(a.email).toBe(b.email);
    expect(c.email).toBe(b.email);
  });

  it('отклоняет неизвестные поля (strictObject — «строгая» схема)', () => {
    expect(createUserSchema.safeParse({ ...valid(), role: 'admin' }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...valid(), isAdmin: true }).success).toBe(false);
  });

  it.each([
    'not-an-email',
    '@example.com',
    'user@',
    'user@domain',
    'user name@example.com',
    '',
  ])('отклоняет невалидный синтаксис email: %j', (email) => {
    expect(createUserSchema.safeParse({ ...valid(), email }).success).toBe(false);
  });

  it('отклоняет email длиннее лимита varchar(254) (D3)', () => {
    const long = 'a'.repeat(64) + '@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' + 'd'.repeat(62) + '.com';
    expect(long.length).toBeGreaterThan(254);
    expect(createUserSchema.safeParse({ ...valid(), email: long }).success).toBe(false);
  });

  it('требует email и passwordHash: отсутствие любого поля — ошибка', () => {
    const { email: _email, ...withoutEmail } = valid();
    const { passwordHash: _hash, ...withoutHash } = valid();
    expect(createUserSchema.safeParse(withoutEmail).success).toBe(false);
    expect(createUserSchema.safeParse(withoutHash).success).toBe(false);
  });

  it('отклоняет пустой passwordHash (сырой или нулевой длины хэш — не запись)', () => {
    expect(createUserSchema.safeParse({ ...valid(), passwordHash: '' }).success).toBe(false);
  });
});
