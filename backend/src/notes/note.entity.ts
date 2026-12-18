import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

// Таблица `notes` — design.md D1–D3/D6/D8/D13, change phase3-migrations-entities,
// пайплайн 3.3. Требования спеки: «Обязательные поля заметки» (владелец + заголовок
// обязательны, содержимое опционально), «Каскадное удаление заметок владельца».
//
// ⚠️ Метаданные entity обязаны совпадать с SQL ручной миграции (как в 3.2):
// `migration:check` сравнивает метаданные (из dist/) с живой схемой — FK и индекс
// видны ему по ИМЕНИ и набору колонок; имена PK/FK/IDX детерминированы SHA-1
// DefaultNamingStrategy, брать их только из `generate --dryrun`.
//
// D8 и DESC: метаданные TypeORM 1.1.3 НЕ выражают направление колонок индекса —
// @Index пишет колонки без DESC (Index.js не хранит порядок, columnNamesWithOrderingMap
// нужен только Mongo-билдеру, PostgresQueryRunner.createIndexSql печатает «("a", "b")»),
// и лоадер схемы не читает pg_index.indoption. Значит DESC живёт только в DDL
// ручной миграции, страж его не «увидит» и не посчитает дрейфом. Сверено исходником
// + проверено прогоном migration:check (урок 3.3).
@Index(['userId', 'createdAt', 'id']) // имя — авто: IDX_ + sha1(«notes_created_at_id_user_id»)
@Entity('notes')
export class Note {
  // D1: uuid v4, default gen_random_uuid() (через uuidExtension:'pgcrypto', находка 3.1).
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // D13 (ownership B2): владелец обязателен (NOT NULL — спека «без владельца отклоняется»),
  // ставит сервер; скаляр нужен CRUD-сервисам фазы 5, чтобы писать/читать FK без
  // загрузки связи. Явный `name` — snake_case (naming strategy не настроена).
  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  // D6: FK→users ON DELETE CASCADE — связь ОБЯЗАНА быть в метаданных (relation),
  // иначе ручной FK в БД будет для drift-стража «лишним объектом». @JoinColumn
  // указывает то же поле, что @Column выше, — TypeORM объединяет их в одну
  // колонку user_id (проверено dryrun, урок 3.3).onDelete совпадает с DDL.
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: User;

  // D3: varchar(300) — продуктовый лимит, зеркало в Zod; NOT NULL (спека).
  // Дубликаты title разрешены (design Non-Goals: идентификатор — id), UNIQUE нет.
  @Column({ type: 'varchar', length: 300 })
  title: string;

  // D3: text — markdown, без DB-лимита; NULL допустим (спека: «без содержимого проходит»).
  @Column({ type: 'text', nullable: true })
  content: string | null;

  // D2: timestamptz DEFAULT now(); авто-обновление updated_at — TypeORM на save().
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
