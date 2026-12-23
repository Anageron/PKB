import { MigrationInterface, QueryRunner } from "typeorm";

export class AddTags1798054503251 implements MigrationInterface {

// Ручная миграция (design.md D10): SQL сверен с эталоном `migration:generate
// --dryrun` (23.12) — имена PK/UQ/FK детерминированы SHA-1 DefaultNamingStrategy.
// Уникальность (user_id, name) представлена CONSTRAINT-ом UQ_… (декоратор
// @Unique), а не отдельным IDX_…: D5 требует UNIQUE-constraint как турникет БД;
// dryrun также показал, что @Index(unique:true) дал бы CREATE UNIQUE INDEX
// "IDX_1d8718578ce96a09d1aa2237a1" — другое представление и другое имя.
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "tags" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "user_id" uuid NOT NULL,
                "name" character varying(50) NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "UQ_1d8718578ce96a09d1aa2237a14" UNIQUE ("user_id", "name"),
                CONSTRAINT "PK_e7dc17249a1148a1970748eda99" PRIMARY KEY ("id")
            )
        `);
        // D6: каскад — удаление пользователя сносит его теги (спека «Каскадное
        // удаление тегов владельца»). ON UPDATE NO ACTION — id не меняем.
        await queryRunner.query(`
            ALTER TABLE "tags"
            ADD CONSTRAINT "FK_74603743868d1e4f4fc2c0225b6"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    // Обратимость (спека «Управляемые обратимые миграции»): снятие зависимости
    // и таблицы в порядке, обратном созданию; UNIQUE-constraint и его индекс
    // уходят вместе с таблицей. Зависимых таблиц (note_tags) пока нет — появятся
    // в 3.5 со своим down.
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "tags" DROP CONSTRAINT "FK_74603743868d1e4f4fc2c0225b6"
        `);
        await queryRunner.query(`DROP TABLE "tags"`);
    }

}
