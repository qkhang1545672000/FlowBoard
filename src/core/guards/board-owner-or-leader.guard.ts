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
import { BoardMemberRole } from 'src/shared/types/BoardMemberRole.enum';
import {
  BoardIdSource,
  BOARD_ID_SOURCE_KEY,
} from '../../shared/decorators/require-board-owner-or-leader.decorator';

@Injectable()
export class BoardOwnerOrLeaderGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(BoardMember)
    private readonly boardMemberRepository: Repository<BoardMember>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const contextType = context.getType();
    const source = this.reflector.getAllAndOverride<Required<BoardIdSource>>(
      BOARD_ID_SOURCE_KEY,
      [context.getHandler(), context.getClass()],
    ) ?? { from: 'params', field: 'boardId' };

    let userId: string | undefined;
    let boardId: string | undefined;

    // 1. Trường hợp HTTP Controller (giữ nguyên logic cũ)
    if (contextType === 'http') {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const request = context.switchToHttp().getRequest();
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      userId = request.user?.id;

      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      const container = request[source.from] ?? {};
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      boardId = container[source.field];

      if (!userId) {
        throw new ForbiddenException('Không xác định được người dùng.');
      }
      if (!boardId) {
        throw new ForbiddenException(
          `Thiếu ${source.field} trong ${source.from} để kiểm tra quyền board.`,
        );
      }
    }

    // 2. Trường hợp WebSocket Gateway (BoardGateway)
    else if (contextType === 'ws') {
      const client = context.switchToWs().getClient<Socket>();
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const data = context.switchToWs().getData(); // chính là @MessageBody()

      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      userId = client.data?.user?.id;
      // Hỗ trợ cả khi client gửi chuỗi boardId trực tiếp lẫn object { boardId, ... }
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      boardId = typeof data === 'string' ? data : data?.[source.field];

      if (!userId) {
        throw new WsException('Không xác định được người dùng.');
      }
      if (!boardId) {
        throw new WsException(
          `Thiếu ${source.field} trong payload để kiểm tra quyền board.`,
        );
      }
    } else {
      return false;
    }

    // 3. Kiểm tra quyền trong DB (dùng chung cho cả HTTP và WS)
    const member = await this.boardMemberRepository.findOne({
      where: {
        boardId,
        userId,
        role: In([BoardMemberRole.OWNER, BoardMemberRole.BOARD_LEADER]),
      },
    });

    if (!member) {
      const message =
        'Bạn không có quyền OWNER hoặc BOARD_LEADER trong board này.';
      if (contextType === 'ws') {
        throw new WsException(message);
      }
      throw new ForbiddenException(message);
    }

    return true;
  }
}
