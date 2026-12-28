import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { TaskOrBoardLeaderGuard } from 'src/core/guards/task-or-board-leader.guard';

export const TASK_OR_BOARD_LEADER_SOURCE_KEY = 'taskOrBoardLeaderSource';

export interface TaskOrBoardLeaderSource {
  /** Vị trí lấy id trong HTTP: 'params' | 'query' | 'body' (mặc định 'params') */
  from?: 'params' | 'query' | 'body';
  /** Tên field chứa boardId (mặc định 'boardId') */
  boardField?: string;
  /** Tên field chứa taskId (mặc định 'taskId') */
  taskField?: string;
}

export function RequireTaskOrBoardLeader(source: TaskOrBoardLeaderSource = {}) {
  return applyDecorators(
    SetMetadata(TASK_OR_BOARD_LEADER_SOURCE_KEY, {
      from: source.from ?? 'params',
      boardField: source.boardField ?? 'boardId',
      taskField: source.taskField ?? 'taskId',
    }),
    UseGuards(TaskOrBoardLeaderGuard),
  );
}
