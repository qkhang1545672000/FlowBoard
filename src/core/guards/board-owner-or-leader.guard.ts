import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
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
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const request = context.switchToHttp().getRequest();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const userId: string | undefined = request.user?.id;

    if (!userId) {
      throw new ForbiddenException('Không xác định được người dùng.');
    }

    const source = this.reflector.getAllAndOverride<Required<BoardIdSource>>(
      BOARD_ID_SOURCE_KEY,
      [context.getHandler(), context.getClass()],
    ) ?? { from: 'params', field: 'boardId' };

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const container = request[source.from] ?? {};
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const boardId: string | undefined = container[source.field];

    if (!boardId) {
      throw new ForbiddenException(
        `Thiếu ${source.field} trong ${source.from} để kiểm tra quyền board.`,
      );
    }

    const member = await this.boardMemberRepository.findOne({
      where: {
        boardId,
        userId,
        role: In([BoardMemberRole.OWNER, BoardMemberRole.BOARD_LEADER]),
      },
    });

    if (!member) {
      throw new ForbiddenException(
        'Bạn không có quyền OWNER hoặc BOARD_LEADER trong board này.',
      );
    }

    return true;
  }
}
