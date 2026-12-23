import { z } from 'zod';

// Zod-схема создания тега (пайплайн 3.4, change phase3-migrations-entities).
// Спека: «Уникальное нормализованное имя тега в рамках пользователя».
//
// D4 (вариант A): нормализация имени — trim + lowercase на границе записи в
// приложении (как email в 3.2); UNIQUE-констрейнт в БД ловит коллизии после
// нормализации (D5), а сырой UNIQUE к регистру чувствителен.
//
// Порядок цепочки: trim и toLowerCase — transform'ы строки, min(1)/max(50) —
// проверки; в zod 4 они исполняются по порядку объявления, поэтому проверки
// видят уже нормализованное значение (пустая строка/пробелы отсекаются min(1),
// 51 символ — max(50)). max(50) — зеркало varchar(50) (D3): переполнение
// отсекается на границе, а не ошибкой 22001 в БД.
//
// userId в схему НЕ входит: владелец ставится сервером из сессии (D13,
// ownership B2), и strictObject отклоняет любую попытку передать его извне.
export const createTagSchema = z.strictObject({
  name: z.string().trim().toLowerCase().min(1).max(50),
});

export type CreateTagInput = z.infer<typeof createTagSchema>;
