import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { WsException } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { In, Repository } from 'typeorm';
import { BoardMember } from 'src/app/board/entities/board-member.entity';
import { TaskMember } from 'src/app/task/entities/task-member.entity';
import { BoardMemberRole } from 'src/shared/types/BoardMemberRole.enum';
import { TaskMemberRole } from 'src/shared/types/TaskMemberRole.enum';
import {
  TASK_OR_BOARD_LEADER_SOURCE_KEY,
  TaskOrBoardLeaderSource,
} from 'src/shared/decorators/require-task-or-board-leader.decorator';

@Injectable()
export class TaskOrBoardLeaderGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(BoardMember)
    private readonly boardMemberRepository: Repository<BoardMember>,
    @InjectRepository(TaskMember)
    private readonly taskMemberRepository: Repository<TaskMember>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const contextType = context.getType();
    const isWs = contextType === 'ws';

    const throwForbidden = (message: string): never => {
      if (isWs) {
        throw new WsException(message);
      }
      throw new ForbiddenException(message);
    };

    const source = this.reflector.getAllAndOverride<
      Required<TaskOrBoardLeaderSource>
    >(TASK_OR_BOARD_LEADER_SOURCE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? { from: 'params', boardField: 'boardId', taskField: 'taskId' };

    let userId: string | undefined;
    let boardId: string | undefined;
    let taskId: string | undefined;

    if (contextType === 'http') {
      const request = context.switchToHttp().getRequest();
      userId = request.user?.id;
      const container = request[source.from] ?? {};
      boardId = container[source.boardField];
      taskId = container[source.taskField];
    } else if (isWs) {
      const client = context.switchToWs().getClient<Socket>();
      const data = context.switchToWs().getData() ?? {};
      userId = client.data?.user?.id;
      boardId = data[source.boardField];
      taskId = data[source.taskField];
    } else {
      return false;
    }

    if (!userId) {
      throwForbidden('Không xác định được người dùng.');
    }

    if (!boardId && !taskId) {
      throwForbidden(
        `Thiếu ${source.boardField} hoặc ${source.taskField} để kiểm tra quyền.`,
      );
    }

    // 1. Kiểm tra quyền cấp Board trước (OWNER hoặc BOARD_LEADER)
    if (boardId) {
      const boardMember = await this.boardMemberRepository.findOne({
        where: {
          boardId,
          userId,
          role: In([BoardMemberRole.OWNER, BoardMemberRole.BOARD_LEADER]),
        },
      });
      if (boardMember) {
        return true;
      }
    }

    // 2. Nếu không phải Board Owner/Leader, kiểm tra tiếp quyền TASK_LEADER
    if (taskId) {
      const taskMember = await this.taskMemberRepository.findOne({
        where: {
          taskId,
          userId,
          role: TaskMemberRole.TASK_LEADER,
        },
      });
      if (taskMember) {
        return true;
      }
    }

    throwForbidden(
      'Bạn phải là OWNER/BOARD_LEADER của board hoặc TASK_LEADER của task này.',
    );
  }
}
