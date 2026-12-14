import { z } from 'zod';

// Zod-схема создания пользователя (пайплайн 3.2, change phase3-migrations-entities).
// Спека: «Уникальный нормализованный email», «Обязательные учётные данные».
//
// D4 (вариант A): нормализация email — trim + lowercase на границе записи в
// приложении. Это единственный путь записи на MVP; страховка регистра в БД
// (expression index lower(email) / citext) — записанный апгрейд-путь при
// появлении seed/импорта. После нормализации коллизию идентичных email
// отклоняет UNIQUE-констрейнт (D5), не SELECT-перед-INSERT.
//
// pipe() фиксирует порядок: сначала transform'ы trim+toLowerCase, потом
// format-проверка email и зеркало varchar(254) (D3) применяются к уже
// нормализованному значению — без pipe порядок проверок и transform'ов
// зависел бы от внутренних конвейеров zod (api сверено с schemas.d.ts zod 4.6.7:
// trim/toLowerCase — методы _ZodString, z.email() — самостоятельный формат).
export const createUserSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // passwordHash — вход сервисного слоя: фаза 4 кладёт сюда результат
  // хэширования (argon2/bcrypt). Схема требует лишь непустоты (спека: запись
  // без хэша отклоняется); сырой пароль в схему и в БД не попадает.
  passwordHash: z.string().min(1),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
