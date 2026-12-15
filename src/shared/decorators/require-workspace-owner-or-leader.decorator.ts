import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { WorkspaceOwnerOrLeaderGuard } from 'src/core/guards/workspace-owner-or-leader.guard';

export const WORKSPACE_ID_SOURCE_KEY = 'workspaceIdSource';

export interface WorkspaceIdSource {
  /** Lấy từ 'params' | 'query' | 'body' (mặc định 'params') */
  from?: 'params' | 'query' | 'body';
  /** Tên key chứa workspaceId (mặc định 'workspaceId') */
  field?: string;
}

export function RequireWorkspaceOwnerOrLeader(source: WorkspaceIdSource = {}) {
  return applyDecorators(
    SetMetadata(WORKSPACE_ID_SOURCE_KEY, {
      from: source.from ?? 'params',
      field: source.field ?? 'workspaceId',
    }),
    UseGuards(WorkspaceOwnerOrLeaderGuard),
  );
}

// Trường hợp workspaceId nằm ở @Param('workspaceId')
// @Patch(':workspaceId/settings')
// @RequireWorkspaceOwnerOrLeader({ from: 'params', field: 'workspaceId' })
// updateSettings(@Param('workspaceId', ParseUUIDPipe) workspaceId: string) { ... }

// // Trường hợp workspaceId nằm ở @Body() như UpdateBoardDto
// @Patch(':id')
// @RequireWorkspaceOwnerOrLeader({ from: 'body', field: 'workspaceId' })
// updateBoard(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBoardDto) { ... }
