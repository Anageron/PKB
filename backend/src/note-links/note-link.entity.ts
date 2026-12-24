import {
  Check,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Note } from '../notes/note.entity.js';

// Таблица `note_links` — design.md D6–D8/D13, change phase3-migrations-entities,
// пайплайн 3.6. Требования спеки: «Уникальная направленная связь между
// заметками» (пара (источник, цель) не дублируется, A→B и B→A сосуществуют),
// «Запрет самоссылки заметки» (source <> target), «Каскадная очистка связей
// между заметками» (удаление заметки чистит связи, где она source или target,
// другие заметки остаются).
//
// Механизм TypeORM: ЯВНАЯ entity (как note_tags в 3.5), не @JoinTable — нужно
// ровно контролировать составной PK, created_at, CHECK и обратный индекс.
//
// ⚠️ Метаданные entity обязаны совпадать с SQL ручной миграции (как в 3.2–3.5):
// `migration:check` сравнивает метаданные (из dist/) с живой схемой — PK/FK/IDX/
// CHECK видны ему по ИМЕНИ, брать их только из `generate --dryrun`.
//
// D7: составной PK(source_note_id, target_note_id) без суррогатного linkId;
// created_at timestamptz DEFAULT now() (D2). Направленность: A→B и B→A — две
// разные строки, обратные связи (backlinks) вычисляются запросом по target.
//
// D8: PK(source_note_id, target_note_id) покрывает исходящие связи (forward
// links, левый префикс source_note_id) и каскадный lookup при удалении source;
// дополнительный индекс (target_note_id, source_note_id) — backlinks и каскад
// при удалении target. Postgres FK сам не индексирует, join читается с обеих
// сторон.
//
// D13 (ownership через родителей): своей колонки user_id у связи нет — владелец
// определяется через обе заметки; scoped-lookup обеих сторон (source→target) —
// забота сервисов фазы 7, здесь только схема.
//
// CHECK(source_note_id <> target_note_id): самоссылка запрещена (спека «Запрет
// самоссылки заметки»). Имя CHECK детерминировано SHA-1 DefaultNamingStrategy
// от «note_links_<expression>» — сверить dryrun; в ручной миграции повторить.
@Check('source_note_id <> target_note_id')
@Index(['targetNoteId', 'sourceNoteId']) // имя — авто: IDX_ + sha1(«note_links_source_note_id_target_note_id»), сверить dryrun
@Entity('note_links')
export class NoteLink {
  // D7/D6: часть составного PK; FK→notes ON DELETE CASCADE — удаление source
  // сносит его исходящие связи. Скаляр + relation на одной колонке (приём 3.3):
  // TypeORM сливает их в одну колонку, если имена совпадают; @PrimaryColumn
  // добавляет колонку в PK.
  @PrimaryColumn({ type: 'uuid', name: 'source_note_id' })
  sourceNoteId: string;

  @ManyToOne(() => Note, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'source_note_id' })
  sourceNote: Note;

  // D7/D6: вторая часть PK; FK→notes ON DELETE CASCADE — удаление target
  // сносит входящие связи (backlinks).
  @PrimaryColumn({ type: 'uuid', name: 'target_note_id' })
  targetNoteId: string;

  @ManyToOne(() => Note, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'target_note_id' })
  targetNote: Note;

  // D2/D7: момент создания связи; timestamptz DEFAULT now().
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
