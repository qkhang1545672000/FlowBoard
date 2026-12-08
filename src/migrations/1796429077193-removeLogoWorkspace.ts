import { MigrationInterface, QueryRunner } from "typeorm";

export class RemoveLogoWorkspace1796429077193 implements MigrationInterface {
    name = 'RemoveLogoWorkspace1796429077193'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "logo"`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "workspaces" ADD "logo" text`);
    }

}
