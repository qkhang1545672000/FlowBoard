import { MigrationInterface, QueryRunner } from "typeorm";

export class UpdateSubTask1796266113895 implements MigrationInterface {
    name = 'UpdateSubTask1796266113895'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "completed"`);
        await queryRunner.query(`CREATE TYPE "public"."sub_tasks_status_enum" AS ENUM('PENDING', 'PASSED', 'FAILED', 'REVIEW_REQUESTED')`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "status" "public"."sub_tasks_status_enum" NOT NULL DEFAULT 'PENDING'`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "feedback" text`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "reviewed_by_id" uuid`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "reviewed_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`CREATE INDEX "IDX_4e3931b4978ce8d60bd4e4feb9" ON "sub_tasks"  ("reviewed_by_id") `);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD CONSTRAINT "FK_4e3931b4978ce8d60bd4e4feb90" FOREIGN KEY ("reviewed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP CONSTRAINT "FK_4e3931b4978ce8d60bd4e4feb90"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4e3931b4978ce8d60bd4e4feb9"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "reviewed_at"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "reviewed_by_id"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "feedback"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "status"`);
        await queryRunner.query(`DROP TYPE "public"."sub_tasks_status_enum"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "completed" boolean NOT NULL DEFAULT false`);
    }

}
