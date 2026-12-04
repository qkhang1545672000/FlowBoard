import { MigrationInterface, QueryRunner } from "typeorm";

export class UpdateSubTasRemoveIsREQuEST1796350015851 implements MigrationInterface {
    name = 'UpdateSubTasRemoveIsREQuEST1796350015851'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" DROP COLUMN "is_required"`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_tasks" ADD "is_required" boolean NOT NULL DEFAULT false`);
    }

}
