import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateBoardFile1796348999519 implements MigrationInterface {
  name = 'UpdateBoardFile1796348999519';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "board_job_files" ADD "public_id" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "board_job_files" DROP COLUMN "public_id"`,
    );
  }
}
