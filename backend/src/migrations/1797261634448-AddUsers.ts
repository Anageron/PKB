import { MigrationInterface, QueryRunner } from "typeorm";

export class AddUsers1797261634448 implements MigrationInterface {

// Ручная миграция (design.md D10): SQL написан по конвенции, PK/UQ-имена —
// детерминированный SHA-1 от «users_id» / «users_email» по DefaultNamingStrategy
// (DefaultNamingStrategy.js:28–44, StringUtils.hash = sha1). Совпадение имён и
// дефолтов с метаданными entity обязано быть точным: `migration:check` сравнивает
// entity с живой схемой и краснеет на любом дрейфе.
// Типы — в нотации, которую эмитит сам TypeORM для PG («character varying»,
// «TIMESTAMP WITH TIME ZONE» — сынонимы varchar/timestamptz, но dryrun-сверка
// спокойнее проходит против эталонного текста).
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "users" (
                "id" uuid NOT NULL DEFAULT gen_random_uuid(),
                "email" character varying(254) NOT NULL,
                "password_hash" text NOT NULL,
                "refresh_token_hash" text,
                "refresh_token_prev_hash" text,
                "refresh_expires_at" TIMESTAMP WITH TIME ZONE,
                "refresh_family_started_at" TIMESTAMP WITH TIME ZONE,
                "refresh_rotated_at" TIMESTAMP WITH TIME ZONE,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"),
                CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email")
            )
        `);
    }

    // Обратимость (спека «Управляемые обратимые миграции»): откат одним DROP TABLE
    // возвращает схему к состоянию до up — зависимых таблиц у users пока нет
    // (notes/tags появятся в 3.3/3.4, их каскады — в их собственных down).
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "users"`);
    }

}
