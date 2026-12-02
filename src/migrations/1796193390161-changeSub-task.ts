import { MigrationInterface, QueryRunner } from "typeorm";

export class ChangeSubTask1796193390161 implements MigrationInterface {
    name = 'ChangeSubTask1796193390161'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "is_required" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`CREATE TYPE "public"."sub_tasks_source_enum" AS ENUM('TASK_LEADER', 'BOARD_REQUIRED')`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "source" "public"."sub_tasks_source_enum" NOT NULL DEFAULT 'TASK_LEADER'`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "assigned_by_id" uuid`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "assigned_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "updated_by_id" uuid`);
        await queryRunner.query(`CREATE INDEX "IDX_3f34e98bad2138b7acd033e169" ON "sub_tasks"  ("assigned_by_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_0ddf6d5ae8968e1b42b315c66f" ON "sub_tasks"  ("updated_by_id") `);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD CONSTRAINT "FK_3f34e98bad2138b7acd033e1691" FOREIGN KEY ("assigned_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD CONSTRAINT "FK_0ddf6d5ae8968e1b42b315c66f6" FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP CONSTRAINT "FK_0ddf6d5ae8968e1b42b315c66f6"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP CONSTRAINT "FK_3f34e98bad2138b7acd033e1691"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0ddf6d5ae8968e1b42b315c66f"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3f34e98bad2138b7acd033e169"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "updated_by_id"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "assigned_at"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "assigned_by_id"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "source"`);
        await queryRunner.query(`DROP TYPE "public"."sub_tasks_source_enum"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "is_required"`);
    }

}
