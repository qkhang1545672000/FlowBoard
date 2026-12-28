import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { TaskLeaderGuard } from 'src/core/guards/task-leader.guard';

export const TASK_ID_SOURCE_KEY = 'taskIdSource';

export interface TaskIdSource {
  /** Vị trí lấy taskId trong HTTP: 'params' | 'query' | 'body' (mặc định 'params') */
  from?: 'params' | 'query' | 'body';
  /** Tên field chứa taskId (mặc định 'taskId') */
  field?: string;
}

export function RequireTaskLeader(source: TaskIdSource = {}) {
  return applyDecorators(
    SetMetadata(TASK_ID_SOURCE_KEY, {
      from: source.from ?? 'params',
      field: source.field ?? 'taskId',
    }),
    UseGuards(TaskLeaderGuard),
  );
}
