import { MigrationInterface, QueryRunner } from "typeorm";

export class AddNoteTags1798054970210 implements MigrationInterface {

// Ручная миграция (design.md D10): SQL сверен с эталоном `migration:generate
// --dryrun` (23.12) — имена PK/FK/IDX детерминированы SHA-1 DefaultNamingStrategy
// (от «note_tags_note_id_tag_id», «note_tags_note_id», «note_tags_tag_id»).
// D7: составной PK (note_id, tag_id) без суррогатного id и без created_at.
// D8: PK покрывает «теги заметки» (левый префикс note_id) и является индексом;
// дополнительный (tag_id, note_id) — «заметки с тегом» и каскадный lookup тега.
// D13: своей user_id у связи нет — ownership через родителей (notes/tags).
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "note_tags" (
                "note_id" uuid NOT NULL,
                "tag_id" uuid NOT NULL,
                CONSTRAINT "PK_fdb07cb0571e1ecfaeffc703281" PRIMARY KEY ("note_id", "tag_id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_fdb07cb0571e1ecfaeffc70328" ON "note_tags" ("tag_id", "note_id")
        `);
        // D6: обе FK — ON DELETE CASCADE: удаление заметки/тега чистит связи,
        // сами заметки и теги остаются (спека «Каскадная очистка связей заметка-тег»).
        await queryRunner.query(`
            ALTER TABLE "note_tags"
            ADD CONSTRAINT "FK_6fa35b8ead30ef28cc1ac377b21"
            FOREIGN KEY ("note_id") REFERENCES "notes"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "note_tags"
            ADD CONSTRAINT "FK_898115de9eadba996d4323ff0b6"
            FOREIGN KEY ("tag_id") REFERENCES "tags"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    // Обратимость (спека «Управляемые обратимые миграции»): снятие зависимостей
    // и таблицы в порядке, обратном созданию; users/notes/tags не трогаем.
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "note_tags" DROP CONSTRAINT "FK_898115de9eadba996d4323ff0b6"
        `);
        await queryRunner.query(`
            ALTER TABLE "note_tags" DROP CONSTRAINT "FK_6fa35b8ead30ef28cc1ac377b21"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_fdb07cb0571e1ecfaeffc70328"
        `);
        await queryRunner.query(`DROP TABLE "note_tags"`);
    }

}
