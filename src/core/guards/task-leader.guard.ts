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
import { Repository } from 'typeorm';
import { TaskMember } from 'src/app/task/entities/task-member.entity';
import { TaskMemberRole } from 'src/shared/types/TaskMemberRole.enum';
import {
  TASK_ID_SOURCE_KEY,
  TaskIdSource,
} from 'src/shared/decorators/require-task-leader.decorator';

@Injectable()
export class TaskLeaderGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(TaskMember)
    private readonly taskMemberRepository: Repository<TaskMember>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const contextType = context.getType();
    const source = this.reflector.getAllAndOverride<Required<TaskIdSource>>(
      TASK_ID_SOURCE_KEY,
      [context.getHandler(), context.getClass()],
    ) ?? { from: 'params', field: 'taskId' };

    let userId: string | undefined;
    let taskId: string | undefined;

    // 1. Trường hợp HTTP Controller
    if (contextType === 'http') {
      const request = context.switchToHttp().getRequest();
      userId = request.user?.id;
      const container = request[source.from] ?? {};
      taskId = container[source.field];

      if (!userId) {
        throw new ForbiddenException('Không xác định được người dùng.');
      }
      if (!taskId) {
        throw new ForbiddenException(
          `Thiếu ${source.field} trong ${source.from} để kiểm tra quyền task.`,
        );
      }
    }
    // 2. Trường hợp WebSocket Gateway
    else if (contextType === 'ws') {
      const client = context.switchToWs().getClient<Socket>();
      const data = context.switchToWs().getData();

      userId = client.data?.user?.id;
      taskId = typeof data === 'string' ? data : data?.[source.field];

      if (!userId) {
        throw new WsException('Không xác định được người dùng.');
      }
      if (!taskId) {
        throw new WsException(
          `Thiếu ${source.field} trong payload để kiểm tra quyền task.`,
        );
      }
    } else {
      return false;
    }

    // 3. Kiểm tra quyền TASK_LEADER trong DB (dùng chung cho HTTP và WS)
    const member = await this.taskMemberRepository.findOne({
      where: {
        taskId,
        userId,
        role: TaskMemberRole.TASK_LEADER,
      },
    });

    if (!member) {
      const message = 'Bạn không phải là Leader của task này.';
      if (contextType === 'ws') {
        throw new WsException(message);
      }
      throw new ForbiddenException(message);
    }

    return true;
  }
}
