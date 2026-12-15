import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { WorkspaceMember } from 'src/app/workspace/entities/workspace-member.entity';
import { WorkspaceRole } from 'src/shared/types/workspace-role.enum';
import {
  WorkspaceIdSource,
  WORKSPACE_ID_SOURCE_KEY,
} from 'src/shared/decorators/require-workspace-owner-or-leader.decorator';

@Injectable()
export class WorkspaceOwnerOrLeaderGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    const request = context.switchToHttp().getRequest();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const userId: string | undefined = request.user?.id;

    if (!userId) {
      throw new ForbiddenException('Không xác định được người dùng.');
    }

    const source = this.reflector.getAllAndOverride<
      Required<WorkspaceIdSource>
    >(WORKSPACE_ID_SOURCE_KEY, [context.getHandler(), context.getClass()]) ?? {
      from: 'params',
      field: 'workspaceId',
    };

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const container = request[source.from] ?? {};
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const workspaceId: string | undefined = container[source.field];

    if (!workspaceId) {
      throw new ForbiddenException(
        `Thiếu ${source.field} trong ${source.from} để kiểm tra quyền workspace.`,
      );
    }

    const member = await this.memberRepository.findOne({
      where: {
        workspaceId,
        userId,
        role: In([WorkspaceRole.OWNER, WorkspaceRole.LEADER_WORKSPACE]),
      },
    });

    if (!member) {
      throw new ForbiddenException(
        'Bạn không có quyền OWNER hoặc LEADER_WORKSPACE trong workspace này.',
      );
    }

    return true;
  }
}
