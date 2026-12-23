import {
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Note } from '../notes/note.entity.js';
import { Tag } from '../tags/tag.entity.js';

// Таблица `note_tags` — design.md D6–D8/D13, change phase3-migrations-entities,
// пайплайн 3.5. Требования спеки: «Уникальная связь заметки и тега» (пара
// (заметка, тег) не дублируется), «Каскадная очистка связей заметка-тег»
// (удаление заметки или тега чистит связи, сами заметки/теги остаются).
//
// Механизм TypeORM: ЯВНАЯ entity, а не @JoinTable/@ManyToMany — нужно ровно
// контролировать составной PK, отсутствие суррогатного id/created_at (D7) и
// обратный индекс (tag_id, note_id) (D8); @ManyToMany в TypeORM прячет
// join-таблицу и не выражает всё это явно.
//
// ⚠️ Метаданные entity обязаны совпадать с SQL ручной миграции (как в 3.2–3.4):
// `migration:check` сравнивает метаданные (из dist/) с живой схемой — PK/FK/IDX
// видны ему по ИМЕНИ, брать их только из `generate --dryrun`.
//
// D13 (ownership через родителей): своей колонки user_id у связи нет —
// владелец определяется через заметку и тег; scoped-lookup обеих сторон
// (тег→заметка) — забота сервисов фаз 5–7, здесь только схема.
//
// D8: PK(note_id, tag_id) покрывает «теги заметки» (левый префикс note_id) и
// сам является индексом; добавлен обратный (tag_id, note_id) — «заметки с
// тегом» и каскадный lookup при удалении тега. Postgres FK сам не индексирует,
// а join читается с обеих сторон.
@Index(['tagId', 'noteId']) // имя — авто: IDX_ + sha1(«note_tags_note_id_tag_id»), сверить dryrun
@Entity('note_tags')
export class NoteTag {
  // D7: составной PK без суррогатного id и без created_at.
  // D6: FK→notes ON DELETE CASCADE — удаление заметки сносит её связи с тегами.
  // Скаляр + relation на одной колонке note_id (приём 3.3): TypeORM сливает их
  // в одну колонку, если имена совпадают; @PrimaryColumn добавляет колонку в PK.
  @PrimaryColumn({ type: 'uuid', name: 'note_id' })
  noteId: string;

  @ManyToOne(() => Note, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'note_id' })
  note: Note;

  // D6: FK→tags ON DELETE CASCADE — удаление тега сносит его связи с заметками.
  @PrimaryColumn({ type: 'uuid', name: 'tag_id' })
  tagId: string;

  @ManyToOne(() => Tag, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tag_id' })
  tag: Tag;
}
