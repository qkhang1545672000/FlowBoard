import { BaseUuidEntity } from 'src/config/database/base-uuid.entity';
import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { SubTask } from './sub-task.entity';
import { User } from 'src/app/user/entities/user.entity';

@Entity('sub_task_files')
@Index(['subTaskId'])
export class SubTaskFile extends BaseUuidEntity {
  @Column({ name: 'sub_task_id', type: 'uuid' })
  subTaskId: string;

  @ManyToOne(() => SubTask, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'sub_task_id' })
  subTask: SubTask;

  @Column({ name: 'file_name', type: 'text' })
  fileName: string;

  @Column({ name: 'file_url', type: 'text' })
  fileUrl: string;

  @Column({ name: 'public_id', type: 'text', nullable: true })
  publicId: string | null;

  @Column({ name: 'file_size', type: 'int', nullable: true })
  fileSize: number | null;

  @Column({ name: 'mime_type', type: 'text', nullable: true })
  mimeType: string | null;

  @Index()
  @Column({ name: 'uploaded_by_id', type: 'uuid', nullable: true })
  uploadedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'uploaded_by_id' })
  uploadedBy: User | null;
}
