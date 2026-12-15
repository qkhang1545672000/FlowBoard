import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { BoardOwnerOrLeaderGuard } from '../../core/guards/board-owner-or-leader.guard';

export const BOARD_ID_SOURCE_KEY = 'boardIdSource';

export interface BoardIdSource {
  /** Vị trí lấy boardId: 'params' | 'query' | 'body' (mặc định 'params') */
  from?: 'params' | 'query' | 'body';
  /** Tên field chứa boardId (mặc định 'boardId') */
  field?: string;
}

export function RequireBoardOwnerOrLeader(source: BoardIdSource = {}) {
  return applyDecorators(
    SetMetadata(BOARD_ID_SOURCE_KEY, {
      from: source.from ?? 'params',
      field: source.field ?? 'boardId',
    }),
    UseGuards(BoardOwnerOrLeaderGuard),
  );
}

// Mặc định lấy boardId từ @Param('boardId')
// @Post(':boardId/columns')
// @RequireBoardOwnerOrLeader()
// createColumn(@Param('boardId', ParseUUIDPipe) boardId: string) { ... }

// // Nếu route đặt param tên là :id thay vì :boardId
// @Patch(':id')
// @RequireBoardOwnerOrLeader({ from: 'params', field: 'id' })
// updateBoard(@Param('id', ParseUUIDPipe) id: string) { ... }

// // Nếu boardId nằm trong body
// @Post()
// @RequireBoardOwnerOrLeader({ from: 'body', field: 'boardId' })
// createSomething(@Body() dto: SomeDto) { ... }
