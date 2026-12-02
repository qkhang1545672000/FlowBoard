import { MigrationInterface, QueryRunner } from "typeorm";

export class AddBoardJobAndBoardJobFile1796105228061 implements MigrationInterface {
    name = 'AddBoardJobAndBoardJobFile1796105228061'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "board_job_files" ("id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "board_job_id" uuid NOT NULL, "file_name" text NOT NULL, "file_url" text NOT NULL, "file_size" integer, "mime_type" text, "uploaded_by_id" uuid, CONSTRAINT "PK_44e03e44f2c1764a6a5abc9d9d8" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_afaa502e181c0d07475ec53c9b" ON "board_job_files"  ("board_job_id") `);
        await queryRunner.query(`CREATE TYPE "public"."board_jobs_status_enum" AS ENUM('PENDING', 'PASSED', 'FAILED', 'REVIEW_REQUESTED')`);
        await queryRunner.query(`CREATE TABLE "board_jobs" ("id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "board_id" uuid NOT NULL, "content" text NOT NULL, "status" "public"."board_jobs_status_enum" NOT NULL DEFAULT 'PENDING', "feedback" text, "start_date" TIMESTAMP WITH TIME ZONE, "due_date" TIMESTAMP WITH TIME ZONE, "assigned_by_id" uuid, "reviewed_by_id" uuid, "reviewed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_b990138d1cdf5830f07f645debe" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_1511216026c4ee08cacbc03dc4" ON "board_jobs"  ("board_id", "status") `);
        await queryRunner.query(`ALTER TABLE "board_job_files" ADD CONSTRAINT "FK_afaa502e181c0d07475ec53c9b0" FOREIGN KEY ("board_job_id") REFERENCES "board_jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "board_jobs" ADD CONSTRAINT "FK_b4ec6c05d29eed2a5d4b4984c64" FOREIGN KEY ("board_id") REFERENCES "boards"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "board_jobs" DROP CONSTRAINT "FK_b4ec6c05d29eed2a5d4b4984c64"`);
        await queryRunner.query(`ALTER TABLE "board_job_files" DROP CONSTRAINT "FK_afaa502e181c0d07475ec53c9b0"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_1511216026c4ee08cacbc03dc4"`);
        await queryRunner.query(`DROP TABLE "board_jobs"`);
        await queryRunner.query(`DROP TYPE "public"."board_jobs_status_enum"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_afaa502e181c0d07475ec53c9b"`);
        await queryRunner.query(`DROP TABLE "board_job_files"`);
    }

}
