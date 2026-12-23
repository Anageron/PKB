import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { User } from '../users/user.entity.js';

// Таблица `tags` — design.md D1–D6/D8/D13, change phase3-migrations-entities,
// пайплайн 3.4. Требования спеки: «Уникальное нормализованное имя тега в
// рамках пользователя» (имя и владелец обязательны, имя уникально в скоупе
// владельца, одноимённые теги разных владельцев сосуществуют),
// «Каскадное удаление тегов владельца».
//
// ⚠️ Метаданные entity обязаны совпадать с SQL ручной миграции (как в 3.2/3.3):
// `migration:check` сравнивает метаданные (из dist/) с живой схемой — PK/UQ/FK
// видны ему по ИМЕНИ, брать их только из `generate --dryrun`.
//
// D8: UNIQUE(user_id, name) сам является индексом — отдельный индекс на
// user_id не заводим. Левый префикс (user_id) закрывает ownership-фильтр и
// каскадный lookup при удалении пользователя, а пара (user_id, name) — ещё и
// алфавитный список тегов владельца без отдельного индекса.
//
// @Unique (а не @Index(unique: true)) выбран сознательно: D5 требует именно
// UNIQUE-constraint как турникет БД; dryrun показывает для него имя UQ_… и
// тело CREATE TABLE, а @Index(unique: true) дал бы отдельный IDX_…-индекс.
@Unique(['userId', 'name'])
@Entity('tags')
export class Tag {
  // D1: uuid v4, default gen_random_uuid() (через uuidExtension:'pgcrypto', находка 3.1).
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // D13 (ownership B2): владелец обязателен (NOT NULL — спека), ставит сервер;
  // скаляр нужен CRUD-сервисам фазы 6, чтобы писать/читать FK без загрузки
  // связи. Явный `name` — snake_case (naming strategy не настроена).
  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  // D6: FK→users ON DELETE CASCADE — связь обязана быть в метаданных, иначе
  // ручной FK в БД будет для drift-стража «лишним объектом». @JoinColumn
  // указывает то же поле, что @Column выше, — TypeORM объединяет их в одну
  // колонку user_id (проверено dryrun, урок 3.3). onDelete совпадает с DDL.
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  // D3: varchar(50) — продуктовый лимит, зеркало в Zod; NOT NULL (спека).
  // D4 (вариант A): нормализация trim+lower живёт в Zod на границе записи;
  // UNIQUE из @Unique выше — турникет БД против гонки и дубликатов.
  @Column({ type: 'varchar', length: 50 })
  name: string;

  // D2 (исключение для tags): только created_at timestamptz DEFAULT now().
  // updated_at не заводим: rename в MVP нет, появится — добавится миграцией.
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
