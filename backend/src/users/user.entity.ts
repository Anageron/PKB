import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

// Таблица `users` — design.md D1–D3 + D12 (refresh-хранилище, вариант A),
// change phase3-migrations-entities, пайплайн 3.2. Требования спеки:
// «Уникальный нормализованный email», «Обязательные учётные данные»,
// «Хранилище одной refresh-сессии».
//
// ⚠️ Метаданные entity обязаны совпадать с SQL ручной миграции (up/down):
// drift-страж `migration:check` сравнивает метаданные отсюда (из dist/) с
// живой схемой и даёт exit 1 при расхождении — включая имена PK/UQ-констрейнтов.
// Частный случай: `@PrimaryGeneratedColumn('uuid')` эмитит gen_random_uuid()
// только благодаря `uuidExtension: 'pgcrypto'` в data-source.ts (находка 3.1).
//
// Имена колонок заданы явным `name`: snake_case — конвенция фазы (план 3.x),
// а naming strategy в проектах DataSource не настроена, иначе TypeORM взял бы
// имя свойства как имя колонки.
@Entity('users')
export class User {
  // D1: uuid v4, default gen_random_uuid() на стороне БД (не перечислим, merge-safe).
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // D3: varchar(254) — лимит RFC 5321, зеркало в Zod; D5: UNIQUE — constraint
  // БД есть единственный турникет против гонки двух вставок (23505 ловит сервис, фаза 4).
  // Нормализация trim+lower — на границе записи в Zod (D4, вариант A), не в БД.
  @Column({ type: 'varchar', length: 254, unique: true })
  email: string;

  // D3: text — длина хэша не должна упираться в DB-лимит; алгоритм (argon2/bcrypt) —
  // фаза 4, колонка от него не зависит. Сырой пароль в БД не попадает (спека).
  @Column({ type: 'text', name: 'password_hash' })
  passwordHash: string;

  // D12 (вариант A): состояние ОДНОЙ активной refresh-сессии в колонках users.
  // Храним только хэш токена, не сырой токен (спека «Хранилище одной
  // refresh-сессии»). Все колонки nullable: отсутствие сессии = NULL,
  // отзыв = обнуление. Sliding TTL, grace-окно, абсолютный потолок и момент
  // ротации считает логика фазы 4; здесь только хранение.
  @Column({ type: 'text', name: 'refresh_token_hash', nullable: true })
  refreshTokenHash: string | null;

  // Хэш предыдущего токена — grace-окно на потерянный ответ клиента при ротации.
  @Column({ type: 'text', name: 'refresh_token_prev_hash', nullable: true })
  refreshTokenPrevHash: string | null;

  // Скользящий срок жизни сессии (обновляется при ротации).
  @Column({ type: 'timestamptz', name: 'refresh_expires_at', nullable: true })
  refreshExpiresAt: Date | null;

  // Старт семьи токенов — абсолютный потолок жизни сессии от логина.
  @Column({
    type: 'timestamptz',
    name: 'refresh_family_started_at',
    nullable: true,
  })
  refreshFamilyStartedAt: Date | null;

  // Момент последней ротации (для диагностики и reuse-детекции в фазе 4).
  @Column({ type: 'timestamptz', name: 'refresh_rotated_at', nullable: true })
  refreshRotatedAt: Date | null;

  // D2: timestamptz — момент с зоной (deployment-ready); DEFAULT now() на стороне БД.
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  // Авто-обновление `updated_at` делает TypeORM на save() (@UpdateDateColumn) —
  // механизм из D2; в DDL это только NOT NULL DEFAULT now().
  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
