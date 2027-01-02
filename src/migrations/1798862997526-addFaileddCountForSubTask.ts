import { MigrationInterface, QueryRunner } from "typeorm";

export class AddFaileddCountForSubTask1798862997526 implements MigrationInterface {
    name = 'AddFaileddCountForSubTask1798862997526'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "failed_count" integer NOT NULL DEFAULT '0'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "failed_count"`);
    }

}
