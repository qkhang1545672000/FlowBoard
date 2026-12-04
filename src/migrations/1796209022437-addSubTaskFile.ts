import { MigrationInterface, QueryRunner } from "typeorm";

export class AddSubTaskFile1796209022437 implements MigrationInterface {
    name = 'AddSubTaskFile1796209022437'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "sub_task_files" ("id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "sub_task_id" uuid NOT NULL, "file_name" text NOT NULL, "file_url" text NOT NULL, "public_id" text, "file_size" integer, "mime_type" text, "uploaded_by_id" uuid, CONSTRAINT "PK_f3317408e725dd692a07557d5d5" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_350aed8d47071bdf22f4806830" ON "sub_task_files"  ("uploaded_by_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_31f98d3af016a3f3662708706a" ON "sub_task_files"  ("sub_task_id") `);
        await queryRunner.query(`ALTER TABLE "sub_task_files" ADD CONSTRAINT "FK_31f98d3af016a3f3662708706a1" FOREIGN KEY ("sub_task_id") REFERENCES "sub_tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sub_task_files" ADD CONSTRAINT "FK_350aed8d47071bdf22f4806830b" FOREIGN KEY ("uploaded_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sub_task_files" DROP CONSTRAINT "FK_350aed8d47071bdf22f4806830b"`);
        await queryRunner.query(`ALTER TABLE "sub_task_files" DROP CONSTRAINT "FK_31f98d3af016a3f3662708706a1"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_31f98d3af016a3f3662708706a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_350aed8d47071bdf22f4806830"`);
        await queryRunner.query(`DROP TABLE "sub_task_files"`);
    }

}
