import { BaseUuidEntity } from 'src/config/database/base-uuid.entity';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import { Task } from 'src/app/task/entities/task.entity';
import { User } from 'src/app/user/entities/user.entity';
import { SubTaskFile } from './sub-task-file.entity';
import { SubTaskStatus } from 'src/shared/types/sub-task-status.enum';

export enum SubTaskSource {
  TASK_LEADER = 'TASK_LEADER',
  BOARD_REQUIRED = 'BOARD_REQUIRED',
}

@Entity('sub_tasks')
@Index(['taskId', 'position'])
export class SubTask extends BaseUuidEntity {
  @Column({ name: 'task_id', type: 'uuid' })
  taskId: string;

  @ManyToOne(() => Task, (task) => task.subTasks, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'task_id' })
  task: Task;

  @Column({ name: 'title', type: 'text' })
  title: string;

  @Column({
    type: 'enum',
    enum: SubTaskStatus,
    default: SubTaskStatus.PENDING,
  })
  status: SubTaskStatus;

  @Column({
    name: 'source',
    type: 'enum',
    enum: SubTaskSource,
    default: SubTaskSource.TASK_LEADER,
  })
  source: SubTaskSource;

  @Index()
  @Column({ name: 'assigned_by_id', type: 'uuid', nullable: true })
  assignedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assigned_by_id' })
  assignedBy: User | null;

  @Column({ name: 'assigned_at', type: 'timestamptz', nullable: true })
  assignedAt: Date | null;

  @Index()
  @Column({ name: 'updated_by_id', type: 'uuid', nullable: true })
  updatedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by_id' })
  updatedBy: User | null;

  // --- Phần lời nhận xét ---
  @Column({ name: 'feedback', type: 'text', nullable: true })
  feedback: string | null;

  @Index()
  @Column({ name: 'reviewed_by_id', type: 'uuid', nullable: true })
  reviewedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'reviewed_by_id' })
  reviewedBy: User | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'position', type: 'float', default: 1000 })
  position: number;

  @Index()
  @Column({ name: 'assignee_id', type: 'uuid', nullable: true })
  assigneeId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'assignee_id' })
  assignee: User | null;

  @Column({ name: 'start_date', type: 'timestamptz', nullable: true })
  startDate: Date | null;

  @Column({ name: 'due_date', type: 'timestamptz', nullable: true })
  dueDate: Date | null;

  @OneToMany(() => SubTaskFile, (file) => file.subTask)
  files: SubTaskFile[];
}
