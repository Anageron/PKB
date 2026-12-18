import { z } from 'zod';

// Zod-схема создания заметки (пайплайн 3.3, change phase3-migrations-entities).
// Спека: «Обязательные поля заметки» — владелец и заголовок обязательны,
// содержимое опционально.
//
// title: trim, затем min(1) и max(300) применяются к уже обрезанному значению —
// в zod 4 проверки строки идут по порядку цепочки (в отличие от 3.2 здесь нет
// отдельной format-схемы, pipe не нужен; порядок закреплен тестами — «   » не
// проходит min(1), 301 символ не проходит max). max(300) — зеркало varchar(300)
// (D3): лимит продуктовый, переполнение отсекается на границе, а не 22001 в БД.
//
// userId в схему НЕ входит: владелец ставится сервером из сессии (D13,
// ownership B2), и strictObject отклоняет любую попытку передать его извне.
// Дубликаты title разрешены (design Non-Goals) — UNIQUE нет, нормализация
// регистра не требуется (в отличие от email/тегов, D4).
export const createNoteSchema = z.strictObject({
  title: z.string().trim().min(1).max(300),
  // content — markdown без DB-лимита (D3, text): optional, но если передан —
  // только строка; NULL в БД получается из отсутствия поля.
  content: z.string().optional(),
});

export type CreateNoteInput = z.infer<typeof createNoteSchema>;
