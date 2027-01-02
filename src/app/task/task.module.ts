import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Task } from './entities/task.entity';
import { TaskController } from './task.controller';
import { TaskService } from './task.service';
import { Label } from './entities/label.entity';

import { ColumnEntity } from '../column/entities/column.entity';

import { BoardModule } from '../board/board.module';
import { TaskMember } from './entities/task-member.entity';
import { ActivityLogModule } from '../activity-log/activity-log.module';
import { SubTask } from '../sub-task/entities/sub-task.entity';
import { Board } from '../board/entities/board.entity';
import { BoardMember } from '../board/entities/board-member.entity';
import { AuthModule } from '../auth/auth.module';
import { User } from '../user/entities/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Task,
      Label,
      ColumnEntity,
      TaskMember,
      SubTask,
      Board,
      BoardMember,
      User,
    ]),
    BoardModule,
    ActivityLogModule,
    AuthModule,
  ],
  controllers: [TaskController],
  providers: [TaskService],
  exports: [TaskService],
})
export class TaskModule {}
