import { MigrationInterface, QueryRunner } from "typeorm";

export class AddStarAndDueForBoard1795827433490 implements MigrationInterface {
    name = 'AddStarAndDueForBoard1795827433490'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "boards" ADD "start_date" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "boards" ADD "due_date" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "boards" ADD "is_completed" boolean NOT NULL DEFAULT false`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "boards" DROP COLUMN "is_completed"`);
        await queryRunner.query(`ALTER TABLE "boards" DROP COLUMN "due_date"`);
        await queryRunner.query(`ALTER TABLE "boards" DROP COLUMN "start_date"`);
    }

}
