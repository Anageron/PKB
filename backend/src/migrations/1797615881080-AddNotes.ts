import { MigrationInterface, QueryRunner } from "typeorm";

export class AddNotes1797615881080 implements MigrationInterface {

// Ручная миграция (design.md D10): SQL сверен с эталоном `migration:generate
// --dryrun` (18.12) — имена PK/FK/IDX детерминированы SHA-1 DefaultNamingStrategy
// (от «notes_id», «notes_user_id», «notes_created_at_id_user_id»), типы в нотации
// TypeORM. Единственное осознанное расхождение с dryrun: в CREATE INDEX добавлены
// DESC — метаданные TypeORM 1.1.3 направление колонок не выражают (createIndexSql
// печатает просто список; лоадер схемы не читает pg_index.indoption), поэтому
// D8-порядок живёт только здесь и drift-стражем не считается (проверено
// migration:check, урок 3.3).
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "notes" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "user_id" uuid NOT NULL,
                "title" character varying(300) NOT NULL,
                "content" text,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_af6206538ea96c4e77e9f400c3d" PRIMARY KEY ("id")
            )
        `);
        // D8: скоуп-список (user_id = ?) + сортировка created_at DESC, id DESC —
        // offset/keyset без сортировки в плане; отдельный индекс на user_id избыточен
        // (левый префикс).
        await queryRunner.query(`
            CREATE INDEX "IDX_14a4c30bd76d5512db531f3b78" ON "notes" ("user_id", "created_at" DESC, "id" DESC)
        `);
        // D6: каскад — удаление пользователя сносит его заметки (спека «Каскадное
        // удаление заметок владельца»). ON UPDATE NO ACTION — id не меняем.
        await queryRunner.query(`
            ALTER TABLE "notes"
            ADD CONSTRAINT "FK_7708dcb62ff332f0eaf9f0743a7"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    }

    // Обратимость (спека «Управляемые обратимые миграции»): снятие зависимостей в
    // порядке, обратном созданию; у `notes` пока нет зависимых таблиц (join-таблицы
    // появятся в 3.5/3.6 со своими down).
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "notes" DROP CONSTRAINT "FK_7708dcb62ff332f0eaf9f0743a7"
        `);
        await queryRunner.query(`
            DROP INDEX "public"."IDX_14a4c30bd76d5512db531f3b78"
        `);
        await queryRunner.query(`DROP TABLE "notes"`);
    }

}
