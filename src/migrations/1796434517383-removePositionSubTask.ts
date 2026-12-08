import { MigrationInterface, QueryRunner } from "typeorm";

export class RemovePositionSubTask1796434517383 implements MigrationInterface {
    name = 'RemovePositionSubTask1796434517383'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_792ee7ce1185d58b0f8b424d20"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "position"`);
        await queryRunner.query(`CREATE INDEX "IDX_e14422bcbed56cd079d4d5f82d" ON "sub_tasks"  ("task_id", "updated_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."IDX_e14422bcbed56cd079d4d5f82d"`);
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "position" double precision NOT NULL DEFAULT '1000'`);
        await queryRunner.query(`CREATE INDEX "IDX_792ee7ce1185d58b0f8b424d20" ON "sub_tasks" USING btree ("task_id", "position") `);
    }

}
