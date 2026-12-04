import { BaseUuidEntity } from 'src/config/database/base-uuid.entity';
import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BoardJob } from './board-job.entity';

@Entity('board_job_files')
@Index(['boardJobId'])
export class BoardJobFile extends BaseUuidEntity {
  @Column({ type: 'uuid' })
  boardJobId: string;

  @ManyToOne(() => BoardJob, (job) => job.files, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'board_job_id' })
  boardJob: BoardJob;

  @Column({ type: 'text' })
  fileName: string;

  @Column({ name: 'public_id', type: 'text', nullable: true })
  publicId: string | null;

  @Column({ type: 'text' })
  fileUrl: string;

  @Column({ type: 'int', nullable: true })
  fileSize: number | null;

  @Column({ type: 'text', nullable: true })
  mimeType: string | null;

  @Column({ type: 'uuid', nullable: true })
  uploadedById: string | null;
}
