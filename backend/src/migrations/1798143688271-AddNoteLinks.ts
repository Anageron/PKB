import { MigrationInterface, QueryRunner } from "typeorm";

export class AddNoteLinks1798143688271 implements MigrationInterface {

// Ручная миграция (design.md D10): SQL сверен с эталоном `migration:generate
// --dryrun` (24.12) — имена PK/FK/IDX/CHECK детерминированы SHA-1
// DefaultNamingStrategy (от «note_links_source_note_id_target_note_id»,
// «note_links_source_note_id», «note_links_target_note_id»,
// «note_links_source_note_id <> target_note_id»).
// D7: составной PK (source_note_id, target_note_id) без суррогатного linkId,
// created_at timestamptz DEFAULT now(), CHECK(source_note_id <> target_note_id)
// против самоссылки.
// D8: PK покрывает исходящие связи (forward links, левый префикс source_note_id)
// и каскадный lookup source; дополнительный (target_note_id, source_note_id) —
// backlinks и каскадный lookup цели.
// D13: своей user_id у связи нет — ownership через родителей (notes).
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "note_links" (
                "source_note_id" uuid NOT NULL,
                "target_note_id" uuid NOT NULL,
                "created_at" timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "CHK_814a61533a7024c876d3b2de31"
                    CHECK (source_note_id <> target_note_id),
                CONSTRAINT "PK_40074e4a99af2679338414a6296"
                    PRIMARY KEY ("source_note_id", "target_note_id")
            )
        `);
        await queryRunner.query(`
            CREATE INDEX "IDX_40074e4a99af2679338414a629"
                ON "note_links" ("target_note_id", "source_note_id")
        `);
        // D6: обе FK — ON DELETE CASCADE: удаление заметки чистит связи, где она
        // источник ИЛИ цель, другие заметки остаются (спека «Каскадная очистка
        // связей между заметками»).
        await queryRunner.query(`
            ALTER TABLE "note_links"
            ADD CONSTRAINT "FK_9ba3b3c6a5897f860f13353f106"
            FOREIGN KEY ("source_note_id") REFERENCES "notes"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
        await queryRunner.query(`
            ALTER TABLE "note_links"
            ADD CONSTRAINT "FK_a2588279e410b9b1dcee4eba678"
            FOREIGN KEY ("target_note_id") REFERENCES "notes"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    // Обратимость (спека «Управляемые обратимые миграции»): снятие зависимостей
    // и таблицы в порядке, обратном созданию; users/notes/tags/note_tags не трогаем.
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "note_links" DROP CONSTRAINT "FK_a2588279e410b9b1dcee4eba678"
        `);
        await queryRunner.query(`
            ALTER TABLE "note_links" DROP CONSTRAINT "FK_9ba3b3c6a5897f860f13353f106"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_40074e4a99af2679338414a629"
        `);
        await queryRunner.query(`DROP TABLE "note_links"`);
    }

}
