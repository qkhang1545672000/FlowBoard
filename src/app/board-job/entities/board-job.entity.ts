import { BaseUuidEntity } from 'src/config/database/base-uuid.entity';
import { BoardJobStatus } from 'src/shared/types/BoardJobStatus.enum';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import { Board } from 'src/app/board/entities/board.entity';
import { BoardJobFile } from './board-job-file.entity';

@Entity('board_jobs')
@Index(['boardId', 'status'])
export class BoardJob extends BaseUuidEntity {
  @Column({ type: 'uuid' })
  boardId: string;

  @ManyToOne(() => Board, (board) => board.jobs, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'board_id' })
  board: Board;

  @OneToMany(() => BoardJobFile, (file) => file.boardJob, { cascade: true })
  files: BoardJobFile[];

  @Column({ type: 'text' })
  content: string;

  @Column({
    type: 'enum',
    enum: BoardJobStatus,
    default: BoardJobStatus.PENDING,
  })
  status: BoardJobStatus;

  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  startDate: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  dueDate: Date | null;

  @Column({ type: 'uuid', nullable: true })
  assignedById: string | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;
}
