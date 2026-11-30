import { MigrationInterface, QueryRunner } from "typeorm";

export class AddStarAndDueForWorkspace1795851192697 implements MigrationInterface {
    name = 'AddStarAndDueForWorkspace1795851192697'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "workspaces" ADD "start_date" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "workspaces" ADD "due_date" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "due_date"`);
        await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "start_date"`);
    }

}
